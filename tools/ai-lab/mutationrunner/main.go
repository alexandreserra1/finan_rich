package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type mutant struct {
	ID             int    `json:"n"`
	Line           int    `json:"line"`
	Operator       string `json:"op"`
	Changed        string `json:"mutated"`
	PreviousStatus string `json:"status"`
}

type result struct {
	Mutant      mutant        `json:"mutante"`
	Status      string        `json:"estado"`
	Original    string        `json:"original"`
	Duration    time.Duration `json:"duracao_ns"`
	Output      string        `json:"saida"`
	Equivalence string        `json:"prova_equivalencia,omitempty"`
}

type report struct {
	Attribution    string        `json:"atribuicao"`
	SourceHash     string        `json:"sha256_fonte"`
	PackageHash    string        `json:"sha256_pacote"`
	Stability      string        `json:"estabilidade"`
	Baseline       string        `json:"controle"`
	BaselineOutput string        `json:"saida_controle"`
	Limit          time.Duration `json:"limite_total_ns"`
	Iterations     int           `json:"limite_iteracoes"`
	Results        []result      `json:"resultados"`
}

func packageHash(root string) (string, error) {
	paths, err := filepath.Glob(filepath.Join(root, "tools/ai-lab/corpusgen/*.go"))
	if err != nil {
		return "", err
	}
	hash := sha256.New()
	for _, path := range paths {
		body, err := os.ReadFile(path)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(hash, "%s\x00%d\x00", filepath.Base(path), len(body))
		hash.Write(body)
	}
	return fmt.Sprintf("%x", hash.Sum(nil)), nil
}

func passedTests(output string) map[string]bool {
	passed := map[string]bool{}
	for _, line := range strings.Split(output, "\n") {
		var event struct{ Action, Test string }
		if json.Unmarshal([]byte(line), &event) == nil && event.Action == "pass" && event.Test != "" {
			passed[event.Test] = true
		}
	}
	return passed
}

func newFailures(output string, passed map[string]bool) bool {
	for _, line := range strings.Split(output, "\n") {
		var event struct{ Action, Test string }
		if json.Unmarshal([]byte(line), &event) == nil && event.Action == "fail" && passed[event.Test] {
			return true
		}
	}
	return false
}

func runTests(ctx context.Context, root, overlay string) (string, string) {
	args := []string{"test", "-json", "-count=1", "-timeout=15s"}
	if overlay != "" {
		args = append(args, "-overlay", overlay)
	}
	args = append(args, "./tools/ai-lab/corpusgen/")
	command := exec.CommandContext(ctx, "go", args...)
	command.Dir = root
	command.WaitDelay = time.Second
	output, err := command.CombinedOutput()
	if ctx.Err() != nil {
		return "limite", string(output)
	}
	if err == nil {
		return "passou", string(output)
	}
	if strings.Contains(string(output), "[build failed]") || strings.Contains(string(output), "[setup failed]") || !strings.Contains(string(output), `"Action":"fail"`) {
		return "inválido", string(output)
	}
	return "falhou", string(output)
}

func execute() error {
	manifest := flag.String("manifest", "", "Relatório mut_visibility_battery.json do revisor.")
	rootFlag := flag.String("root", ".", "Raiz do checkout atual.")
	output := flag.String("output", "", "Arquivo JSON de evidência obrigatório.")
	iterations := flag.Int("iterations", 28, "Máximo de mutantes, entre 1 e 28.")
	duration := flag.Duration("duration", 5*time.Minute, "Duração total, até 10 minutos.")
	diagnostic := flag.Bool("diagnostic", false, "Com controle vermelho, registra somente mortes com falhas novas; não aprova a bateria.")
	flag.Parse()
	if *manifest == "" || *output == "" || *iterations < 1 || *iterations > 28 || *duration <= 0 || *duration > 10*time.Minute {
		return errors.New("informe -manifest e -output; iterations deve ser 1..28 e duration deve ser maior que zero e até 10m")
	}
	if !strings.HasSuffix(*output, ".json") {
		return errors.New("a evidência deve usar extensão .json, nunca um arquivo fonte Go")
	}
	root, err := filepath.Abs(*rootFlag)
	if err != nil {
		return err
	}
	sourcePath := filepath.Join(root, "tools/ai-lab/corpusgen/visibility.go")
	source, err := os.ReadFile(sourcePath)
	if err != nil {
		return err
	}
	manifestData, err := os.ReadFile(*manifest)
	if err != nil {
		return err
	}
	var entries []mutant
	if err := json.Unmarshal(manifestData, &entries); err != nil {
		return err
	}
	expected := []int{0, 3, 7, 8, 11, 15, 32, 33, 34, 38, 39, 43, 44, 45, 46, 58, 72, 77, 78, 79, 80, 88, 90, 92, 93, 94, 104, 105}
	var survivors []mutant
	for _, entry := range entries {
		if entry.PreviousStatus == "SOBREVIVEU" {
			survivors = append(survivors, entry)
		}
	}
	if len(survivors) != len(expected) {
		return fmt.Errorf("esperados 28 sobreviventes; recebidos %d", len(survivors))
	}
	for index, entry := range survivors {
		if entry.ID != expected[index] {
			return fmt.Errorf("ID inesperado na posição %d: %d", index, entry.ID)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), *duration)
	defer cancel()
	command := exec.CommandContext(ctx, "git", "show", "727631b:tools/ai-lab/corpusgen/visibility.go")
	command.Dir = root
	oldSource, err := command.Output()
	if err != nil {
		return fmt.Errorf("não foi possível ler a fonte histórica: %w", err)
	}
	oldLines := strings.Split(string(oldSource), "\n")
	currentLines := strings.Split(string(source), "\n")
	beforeHash, err := packageHash(root)
	if err != nil {
		return err
	}
	evidence := report{
		Attribution: "Bateria de oito testes adaptada de zz_extra_test.go do revisor; operadores e IDs de mut_go.py e mut_visibility_battery.json, corpus-review-6-pacote-hpdpkvck/pareceres/qualidade. Sem execução dos scripts antigos.",
		SourceHash:  fmt.Sprintf("%x", sha256.Sum256(source)), Limit: *duration, Iterations: *iterations,
		PackageHash: beforeHash, Stability: "não verificada",
	}
	for _, entry := range survivors {
		if entry.Line < 1 || entry.Line > len(oldLines) {
			return fmt.Errorf("linha histórica inválida no ID %d", entry.ID)
		}
		evidence.Results = append(evidence.Results, result{Mutant: entry, Status: "não executado", Original: strings.TrimSpace(oldLines[entry.Line-1])})
	}
	if string(source) == string(oldSource) {
		for index := range evidence.Results {
			entry := &evidence.Results[index]
			switch entry.Mutant.ID {
			case 15:
				entry.Equivalence = "Na fonte 727631b, attackPayload retorna exclusivamente literais não vazios para todos os perfis e campos válidos. Remover payload == vazio não altera a decisão; índices inválidos causam panic antes de ambos os predicados."
			case 45:
				entry.Equivalence = "Na fonte 727631b, requests vazio deixa visible falso e retorna no primeiro guard. O guard posterior de len(requests) == 0 é inalcançável nessa condição."
			case 105:
				entry.Equivalence = "Na fonte 727631b, cleanTarget requer line[1] == args.ID e a regex exige ao menos um caractere em line[1]. Logo cleanTarget implica args.ID não vazio, tornando redundante a última conjunção."
			}
		}
	}
	if err := os.MkdirAll(filepath.Dir(*output), 0755); err != nil {
		return err
	}
	save := func() error {
		data, err := json.MarshalIndent(evidence, "", "  ")
		if err != nil {
			return err
		}
		return os.WriteFile(*output, append(data, '\n'), 0600)
	}
	baselineCtx, baselineCancel := context.WithTimeout(ctx, 30*time.Second)
	evidence.Baseline, evidence.BaselineOutput = runTests(baselineCtx, root, "")
	baselineCancel()
	if err := save(); err != nil {
		return err
	}
	if evidence.Baseline != "passou" && (!*diagnostic || evidence.Baseline != "falhou") {
		return fmt.Errorf("controle %s; nenhuma pontuação de mutação é válida", evidence.Baseline)
	}
	baselinePassed := passedTests(evidence.BaselineOutput)
	temporary, err := os.MkdirTemp("", "rich-mutation-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temporary)
	for index := range evidence.Results {
		if index >= *iterations || ctx.Err() != nil {
			break
		}
		entry := &evidence.Results[index]
		match := -1
		for line, content := range currentLines {
			if strings.TrimSpace(content) == entry.Original {
				if match != -1 {
					match = -2
					break
				}
				match = line
			}
		}
		if match < 0 {
			entry.Status = "exige análise de aplicabilidade"
			entry.Output = "Trecho histórico ausente ou ambíguo; isso não prova equivalência nem conta como morte."
		} else {
			lines := append([]string(nil), currentLines...)
			indent := currentLines[match][:len(currentLines[match])-len(strings.TrimLeft(currentLines[match], "\t "))]
			lines[match] = indent + entry.Mutant.Changed
			replacement := filepath.Join(temporary, "visibility.go")
			if err := os.WriteFile(replacement, []byte(strings.Join(lines, "\n")), 0600); err != nil {
				return err
			}
			overlay, err := json.Marshal(map[string]any{"Replace": map[string]string{sourcePath: replacement}})
			if err != nil {
				return err
			}
			overlayPath := filepath.Join(temporary, "overlay.json")
			if err := os.WriteFile(overlayPath, overlay, 0600); err != nil {
				return err
			}
			started := time.Now()
			mutationCtx, mutationCancel := context.WithTimeout(ctx, 30*time.Second)
			entry.Status, entry.Output = runTests(mutationCtx, root, overlayPath)
			mutationCancel()
			entry.Duration = time.Since(started)
			switch entry.Status {
			case "falhou":
				if newFailures(entry.Output, baselinePassed) {
					entry.Status = "morto"
				} else {
					entry.Status = "inconclusivo: sem falha nova"
					if entry.Equivalence != "" {
						entry.Status = "equivalente demonstrado na fonte histórica"
					}
				}
			case "passou":
				entry.Status = "sobreviveu"
			}
		}
		fmt.Printf("ID %d: %s\n", entry.Mutant.ID, entry.Status)
		if err := save(); err != nil {
			return err
		}
	}
	after, err := os.ReadFile(sourcePath)
	if err != nil {
		return err
	}
	if sha256.Sum256(after) != sha256.Sum256(source) {
		evidence.Stability = "fonte mudou; evidência inválida"
		if err := save(); err != nil {
			return err
		}
		return errors.New("fonte mudou durante a bateria; evidência inválida, repita em checkout estável")
	}
	afterHash, err := packageHash(root)
	if err != nil {
		return err
	}
	if afterHash != beforeHash {
		evidence.Stability = "pacote mudou; evidência inválida"
		if err := save(); err != nil {
			return err
		}
		return errors.New("fontes ou testes do pacote mudaram durante a bateria; repita em checkout estável")
	}
	evidence.Stability = "fontes e testes preservados"
	if err := save(); err != nil {
		return err
	}
	if evidence.Baseline != "passou" {
		return errors.New("diagnóstico apenas: controle vermelho impede aprovação e pontuação final")
	}
	for _, entry := range evidence.Results {
		if entry.Status != "morto" && entry.Status != "equivalente demonstrado na fonte histórica" {
			return errors.New("bateria incompleta: há sobreviventes, limites ou aplicabilidade ainda não demonstrada")
		}
	}
	return nil
}

func main() {
	if err := execute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
