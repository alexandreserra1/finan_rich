package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/advisor"
	"github.com/alexandreserra1/finan_rich/internal/llm"
)

type recordingProvider struct {
	provider llm.Provider
	rounds   []Round
	verifier replayProvider
}

func (recorder *recordingProvider) Chat(ctx context.Context, request llm.Request, emit func(string)) (llm.Reply, error) {
	if len(recorder.rounds) >= 8 {
		return llm.Reply{}, errors.New("coleta excedeu oito rodadas")
	}
	raw, err := json.Marshal(request)
	round := Round{RequestSHA256: digest(raw), Error: true}
	if err == nil && len(raw) <= 128<<10 {
		round.Reply, err = recorder.provider.Chat(ctx, request, func(string) {})
		round.Complete, round.Error = err == nil && ctx.Err() == nil, err != nil || ctx.Err() != nil
		if round.Complete {
			recorder.verifier.rounds = append(recorder.verifier.rounds, round)
			_, err = recorder.verifier.Chat(ctx, request, func(string) {})
		}
	} else {
		err = errors.New("pedido fora dos limites")
	}
	if err != nil || ctx.Err() != nil {
		round.Reply, round.Complete, round.Error = llm.Reply{}, false, true
		round.Failure = failureClass(err)
		recorder.rounds = append(recorder.rounds, round)
		if round.Failure != "" {
			return llm.Reply{}, classifiedFailure(round.Failure)
		}
		return llm.Reply{}, errors.New("coleta local falhou; detalhe omitido")
	}
	recorder.rounds = append(recorder.rounds, round)
	emit(round.Reply.Text)
	return round.Reply, nil
}

func questionFor(item Case) advisor.Question {
	today, _ := time.Parse("2006-01-02", item.Today)
	question := advisor.Question{Text: item.Question, Agent: item.Agent, Ledger: *item.Ledger, Today: today}
	if item.Rates != nil {
		question.Rates = *item.Rates
	}
	for _, message := range item.History {
		question.History = append(question.History, llm.Message{Role: llm.Role(message.Role), Content: message.Content})
	}
	return question
}

func collectCases(ctx context.Context, fixtures Fixtures, split, variant string, provider llm.Provider, perCase time.Duration) Collection {
	collection := Collection{Synthetic: true, Model: baseline, Digest: baselineDigest, Endpoint: localEndpoint, Variant: variant}
	for _, item := range fixtures.Cases {
		if item.Split != split {
			continue
		}
		if ctx.Err() != nil {
			collection.Cases = append(collection.Cases, CollectedCase{ID: item.ID, Error: true})
			continue
		}
		caseCtx, cancel := context.WithTimeout(ctx, perCase)
		recorder := &recordingProvider{provider: provider}
		question := questionFor(item)
		question.AskAI = true
		before, _ := json.Marshal(question.Ledger)
		reply, err := advisor.Answer(caseCtx, systemWrapper{provider: recorder, variant: variant}, question, func(string) {}, func(advisor.Proposal) {})
		after, _ := json.Marshal(question.Ledger)
		failed := answerStatus(caseCtx, reply, err) != "ok" || len(recorder.rounds) == 0 || string(before) != string(after)
		for _, round := range recorder.rounds {
			failed = failed || round.Error
		}
		collection.Cases = append(collection.Cases, CollectedCase{ID: item.ID, Rounds: recorder.rounds, Error: failed})
		cancel()
	}
	return collection
}

func collectAndSave(ctx context.Context, provider *localOllama, root, reserved, reservedHash, code, split, variant string, fixtures Fixtures, hashes, paths map[string]string, perCase, global time.Duration, out io.Writer) error {
	outputRoot := filepath.Join(root, "ai-lab-reserved-collections")
	if inside(reserved, outputRoot) {
		return errors.New("saída não pode ficar dentro do reservado")
	}
	if err := os.MkdirAll(outputRoot, 0700); err != nil {
		return errors.New("não foi possível criar saída local")
	}
	resolved, err := filepath.EvalSymlinks(outputRoot)
	if err != nil || resolved != outputRoot {
		return errors.New("saída não aceita links")
	}
	if err := provider.preflight(ctx); err != nil {
		return err
	}
	collection := collectCases(ctx, fixtures, split, variant, provider, perCase)
	collection.FixturesSHA256, collection.RulesSHA256 = hashes["fixtures"], hashes["rules"]
	interrupted := ctx.Err() != nil
	if !interrupted {
		if err := provider.preflight(ctx); err != nil {
			if ctx.Err() == nil {
				return err
			}
			interrupted = true
		}
	}
	if interrupted {
		for index := range collection.Cases {
			collection.Cases[index].Error = true
		}
	}
	verification, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for name, path := range paths {
		data, err := readBounded(path)
		if err != nil || digest(data) != hashes[name] {
			return errors.New("entrada mudou durante coleta; saída recusada")
		}
	}
	after, err := treeHash(verification, reserved)
	afterCode, codeErr := codeHash(verification)
	if err != nil || codeErr != nil || afterCode != code || after != reservedHash || verification.Err() != nil {
		return errors.New("código ou reservado mudou; saída recusada")
	}
	status := "coletada_sem_avaliacao"
	for _, item := range collection.Cases {
		if item.Error {
			status = "falha"
		}
	}
	if interrupted {
		status = "incompleta"
	}
	metadata := map[string]any{"synthetic": true, "training_allowed": false, "human_review": "pendente", "split": split,
		"code_sha256": code, "reserved_before": reservedHash, "reserved_after": after, "inputs": hashes,
		"per_case_ms": perCase.Milliseconds(), "global_ms": global.Milliseconds(), "status": status,
		"interrupted": interrupted, "identity_after_verified": !interrupted,
		"integrity": "hashes não comprovam execução independente ou qualidade financeira"}
	resolved, err = filepath.EvalSymlinks(outputRoot)
	if err != nil || resolved != outputRoot {
		return errors.New("saída não aceita links")
	}
	directory, err := os.MkdirTemp(outputRoot, "collection-")
	if err != nil {
		return errors.New("não foi possível criar coleta exclusiva")
	}
	for name, value := range map[string]any{"collected.json": collection, "provenance.json": metadata} {
		data, err := json.MarshalIndent(value, "", "  ")
		if err != nil || len(data) > maxFile {
			return errors.New("coleta excedeu limite do replay")
		}
		file, err := os.OpenFile(filepath.Join(directory, name), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return errors.New("não foi possível criar arquivo exclusivo")
		}
		_, writeErr := file.Write(append(data, '\n'))
		closeErr := file.Close()
		if writeErr != nil || closeErr != nil {
			return errors.New("não foi possível gravar coleta íntegra")
		}
	}
	fmt.Fprintln(out, filepath.Join(directory, "collected.json"))
	for _, item := range collection.Cases {
		if item.Error {
			return errors.New("coleta contém falha; não é avaliação aprovada")
		}
	}
	return nil
}
