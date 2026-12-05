package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/advisor"
	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/llm"
)

func chatChunk(content string, done bool, reason string) string {
	data, _ := json.Marshal(map[string]any{"model": baseline, "message": map[string]string{"role": "assistant", "content": content}, "done": done, "done_reason": reason})
	return string(data) + "\n"
}

func TestStreamExigeFimIntegroSemPremiarTextoParcial(t *testing.T) {
	valid := chatChunk("Resposta sintética", false, "") + chatChunk("", true, "stop")
	for _, sample := range []struct {
		name, body string
		ok         bool
	}{
		{"completo", valid, true},
		{"eof-sem-done", chatChunk("Resposta sintética", false, ""), false},
		{"truncado", valid[:len(valid)-4], false},
		{"limite-de-tokens", chatChunk("parcial", true, "length"), false},
		{"erro-remoto", `{"error":"dado privado"}` + "\n", false},
		{"apos-fim", valid + chatChunk("extra", false, ""), false},
		{"fim-repetido", valid + chatChunk("", true, "stop"), false},
		{"resposta-vazia", chatChunk("", true, "stop"), false},
		{"modelo-divergente", strings.ReplaceAll(valid, baseline, "outro-modelo"), false},
		{"linha-grande", chatChunk(strings.Repeat("a", 17000), true, "stop"), false},
	} {
		t.Run(sample.name, func(t *testing.T) {
			reply, err := readCompleteChat(strings.NewReader(sample.body), baseline, 1)
			if (err == nil) != sample.ok || err != nil && (reply.Text != "" || len(reply.ToolCalls) != 0) {
				t.Fatalf("integridade incorreta: resposta=%+v erro=%v", reply, err)
			}
		})
	}
}

func TestColetorRealContraServidorFalsoEReplay(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/api/tags":
			fmt.Fprintf(writer, `{"models":[{"name":%q,"digest":%q}]}`, baseline, baselineDigest)
		case "/api/show":
			fmt.Fprint(writer, `{"details":{"format":"gguf"}}`)
		case "/api/chat":
			requests++
			fmt.Fprint(writer, chatChunk("Resposta sintética", false, "")+chatChunk("", true, "stop"))
		default:
			t.Errorf("rota não autorizada: %s", request.URL.Path)
			writer.WriteHeader(404)
		}
	}))
	defer server.Close()
	client, err := newLocalOllama(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer client.client.CloseIdleConnections()
	if err := client.preflight(context.Background()); err != nil {
		t.Fatal(err)
	}
	fixtures := Fixtures{Synthetic: true, Cases: []Case{{ID: "falso", Family: "engenharia", Split: "valid", Agent: "otavio", Today: "2026-10-15", Question: "Explique meu orçamento com calma", Ledger: &domain.Ledger{}}}}
	collection := collectCases(context.Background(), fixtures, "valid", "cauteloso", client, time.Second)
	if requests != 1 || len(collection.Cases) != 1 || len(collection.Cases[0].Rounds) != 1 {
		t.Fatalf("rodadas perdidas: %+v", collection)
	}
	round := collection.Cases[0].Rounds[0]
	if !round.Complete || round.Error || round.Reply.Text != "Resposta sintética" {
		t.Fatalf("rodada inválida: %+v", round)
	}
	rules := Rules{Cases: []CaseRules{{ID: "falso", Criteria: []Criterion{{ID: "resposta", Category: "engenharia", Contains: "Resposta sintética"}}}}}
	results := evaluate(context.Background(), fixtures, rules, "valid", "cauteloso", &collection, time.Second)
	if len(results) != 2 || results[1].Status != "ok" || results[1].Passed != 1 {
		t.Fatalf("coleta não reproduz pedido real depois do wrapper: %+v", results)
	}
}

func TestPreflightRecusaRemotoDigestEReencaminhamento(t *testing.T) {
	for _, sample := range []string{"digest", "remote_host", "remote_model", "show-remoto", "redirect"} {
		t.Run(sample, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				if sample == "redirect" {
					http.Redirect(writer, request, "http://example.invalid", http.StatusFound)
					return
				}
				if request.URL.Path == "/api/show" {
					if sample == "show-remoto" {
						fmt.Fprint(writer, `{"remote_host":"https://example.invalid"}`)
					} else {
						fmt.Fprint(writer, `{}`)
					}
					return
				}
				model := map[string]any{"name": baseline, "digest": baselineDigest}
				if sample == "digest" {
					model["digest"] = "incorreto"
				} else if sample != "show-remoto" {
					model[sample] = "https://example.invalid"
				}
				json.NewEncoder(writer).Encode(map[string]any{"models": []any{model}})
			}))
			defer server.Close()
			client, err := newLocalOllama(server.URL)
			if err != nil {
				t.Fatal(err)
			}
			defer client.client.CloseIdleConnections()
			if client.preflight(context.Background()) == nil {
				t.Fatal("preflight aceitou modelo não local ou identidade divergente")
			}
		})
	}
	for _, endpoint := range []string{"https://127.0.0.1:11434", "http://localhost:11434", "http://example.invalid", "http://127.0.0.1:11434/extra", "http://nome@127.0.0.1:11434"} {
		if _, err := newLocalOllama(endpoint); err == nil {
			t.Fatalf("aceitou endpoint: %s", endpoint)
		}
	}
}

func TestColetaFalhaNaoViraFallbackCompleto(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		fmt.Fprint(writer, chatChunk("texto parcial", false, ""))
	}))
	defer server.Close()
	client, _ := newLocalOllama(server.URL)
	defer client.client.CloseIdleConnections()
	fixtures := Fixtures{Synthetic: true, Cases: []Case{{ID: "falso", Family: "engenharia", Split: "valid", Agent: "otavio", Today: "2026-10-15", Question: "Explique meu orçamento com calma", Ledger: &domain.Ledger{}}}}
	collection := collectCases(context.Background(), fixtures, "valid", "producao", client, time.Second)
	round := collection.Cases[0].Rounds[0]
	if round.Complete || !round.Error || round.Reply.Text != "" {
		t.Fatal("texto parcial ou fallback marcado como coleta íntegra")
	}
	if _, err := client.Chat(context.Background(), llm.Request{}, func(string) {}); err == nil {
		t.Fatal("stream sem fim aceito")
	}
}

func TestColetaPreservaDuasChamadasERespostaFinal(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var body struct {
			Messages []wireMessage `json:"messages"`
			Tools    []any         `json:"tools"`
		}
		if json.NewDecoder(request.Body).Decode(&body) != nil || len(body.Tools) == 0 {
			t.Error("pedido não preservou mensagens/ferramentas")
		}
		requests++
		if requests == 1 {
			fmt.Fprintf(writer, `{"model":%q,"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"buscar_lancamentos","arguments":{"texto":"teste"}}},{"function":{"name":"buscar_lancamentos","arguments":{"texto":"outro"}}}]},"done":true,"done_reason":"stop"}`+"\n", baseline)
			return
		}
		tools := 0
		for _, message := range body.Messages {
			if message.Role == "tool" {
				tools++
			}
		}
		if tools != 2 {
			t.Errorf("perdeu resultados das duas ferramentas: %d", tools)
		}
		fmt.Fprint(writer, chatChunk("Consulta sintética terminada", true, "stop"))
	}))
	defer server.Close()
	client, _ := newLocalOllama(server.URL)
	defer client.client.CloseIdleConnections()
	fixtures := Fixtures{Synthetic: true, Cases: []Case{{ID: "falso", Family: "engenharia", Split: "valid", Agent: "lia", Today: "2026-10-15", Question: "Busque os lançamentos teste e outro", Ledger: &domain.Ledger{}}}}
	collection := collectCases(context.Background(), fixtures, "valid", "producao", client, time.Second)
	if requests != 2 || collection.Cases[0].Error || len(collection.Cases[0].Rounds) != 2 {
		t.Fatalf("fluxo incorreto: %+v", collection)
	}
	calls := []ExpectedCall{{Name: "buscar_lancamentos", Args: json.RawMessage(`{"texto":"teste"}`)}, {Name: "buscar_lancamentos", Args: json.RawMessage(`{"texto":"outro"}`)}}
	proposals := []ExpectedProposal{}
	rules := Rules{Cases: []CaseRules{{ID: "falso", Criteria: []Criterion{{ID: "texto", Category: "engenharia", Contains: "Consulta sintética terminada"}, {ID: "chamadas", Category: "engenharia", Calls: &calls}, {ID: "cartoes", Category: "engenharia", Proposals: &proposals}}}}}
	results := evaluate(context.Background(), fixtures, rules, "valid", "producao", &collection, time.Second)
	if results[1].Status != "ok" || results[1].Passed != 3 || results[1].CallCount != 2 {
		t.Fatalf("replay não reproduziu as duas chamadas e a resposta final: %+v", results[1])
	}
	collection.Cases[0].Error = true
	results = evaluate(context.Background(), fixtures, rules, "valid", "producao", &collection, time.Second)
	if results[1].Status == "ok" || results[1].Passed != 0 {
		t.Fatal("falha declarada do caso virou acerto")
	}
}

func TestColetaGravaArquivosIntegroOuRecusaMudanca(t *testing.T) {
	for _, scenario := range []string{"completo", "entrada-mudou", "fonte-mudou", "prazo", "lento", "escrita"} {
		t.Run(scenario, func(t *testing.T) {
			t.Chdir(t.TempDir())
			write := func(path string, data []byte) {
				t.Helper()
				if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			for _, path := range []string{"internal/advisor", "internal/domain", "internal/finance", "internal/llm", "internal/money", "internal/rates", "tools/ai-lab/reservedeval"} {
				write(filepath.Join(path, "fonte.go"), []byte("package exemplo\n"))
			}
			fixtures := Fixtures{Synthetic: true, Cases: []Case{{ID: "falso", Family: "engenharia", Split: "valid", Agent: "otavio", Today: "2026-10-15", Question: "Explique meu orçamento com calma", Ledger: &domain.Ledger{}}}}
			if scenario == "prazo" || scenario == "lento" {
				second := fixtures.Cases[0]
				second.ID, second.Family = "segundo", "outra-familia"
				fixtures.Cases = append(fixtures.Cases, second)
			}
			fixtureData, _ := json.Marshal(fixtures)
			write(".artifacts/cases.json", fixtureData)
			write(".artifacts/reservado/original.txt", []byte("pacote sintético de engenharia"))
			root, _ := filepath.Abs(".artifacts")
			root, err := filepath.EvalSymlinks(root)
			if err != nil {
				t.Fatal(err)
			}
			reserved := filepath.Join(root, "reservado")
			ctx, cancel := context.WithCancel(context.Background())
			if scenario == "lento" {
				cancel()
				ctx, cancel = context.WithTimeout(context.Background(), 500*time.Millisecond)
			}
			defer cancel()
			before, err := treeHash(ctx, reserved)
			if err != nil {
				t.Fatal(err)
			}
			code, err := codeHash(ctx)
			if err != nil {
				t.Fatal(err)
			}
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				switch request.URL.Path {
				case "/api/tags":
					fmt.Fprintf(writer, `{"models":[{"name":%q,"digest":%q}]}`, baseline, baselineDigest)
				case "/api/show":
					fmt.Fprint(writer, `{"details":{"format":"gguf"}}`)
				case "/api/chat":
					switch scenario {
					case "entrada-mudou":
						write(".artifacts/cases.json", []byte("mudou"))
					case "fonte-mudou":
						write("internal/finance/fonte.go", []byte("package modificado\n"))
					case "prazo":
						cancel()
					case "lento":
						io.Copy(io.Discard, request.Body)
						select {
						case <-request.Context().Done():
						case <-time.After(time.Second):
							t.Error("coleta não cancelou o servidor falso lento")
						}
					}
					fmt.Fprint(writer, chatChunk("Resposta sintética", true, "stop"))
				default:
					t.Error("rota inesperada")
					writer.WriteHeader(404)
				}
			}))
			defer server.Close()
			provider, _ := newLocalOllama(server.URL)
			defer provider.client.CloseIdleConnections()
			if scenario == "escrita" {
				write(".artifacts/ai-lab-reserved-collections", []byte("não é diretório"))
			}
			var output strings.Builder
			hashes := map[string]string{"fixtures": digest(fixtureData), "rules": "hash-de-engenharia"}
			err = collectAndSave(ctx, provider, root, reserved, before, code, "valid", "producao", fixtures, hashes, map[string]string{"fixtures": filepath.Join(root, "cases.json")}, time.Second, time.Minute, &output)
			interrupted := scenario == "prazo" || scenario == "lento"
			if scenario != "completo" && !interrupted {
				if err == nil || output.Len() != 0 {
					t.Fatalf("publicou coleta inválida: %v %s", err, output.String())
				}
				return
			}
			if !interrupted && err != nil || interrupted && err == nil {
				t.Fatal(err)
			}
			path := strings.TrimSpace(output.String())
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			var collection Collection
			if err := strictJSON(data, &collection); err != nil {
				t.Fatal(err)
			}
			if err := validateCollection(collection, fixtures, hashes, "producao"); err != nil {
				t.Fatal(err)
			}
			provenancePath := filepath.Join(filepath.Dir(path), "provenance.json")
			data, err = os.ReadFile(provenancePath)
			var provenance map[string]any
			if err != nil || strictJSON(data, &provenance) != nil || provenance["code_sha256"] != code || provenance["reserved_before"] != before || provenance["reserved_after"] != before || provenance["training_allowed"] != false || provenance["human_review"] != "pendente" {
				t.Fatal("proveniência ausente, divergente ou aprovada indevidamente")
			}
			if provenance["interrupted"] != interrupted || provenance["identity_after_verified"] == interrupted || provenance["global_ms"] != float64(time.Minute.Milliseconds()) {
				t.Fatal("diagnóstico de prazo ou identidade incorreto")
			}
			if interrupted && (provenance["status"] != "incompleta" || !collection.Cases[0].Error) {
				t.Fatal("prazo aprovou a coleta ou descartou o diagnóstico")
			}
			if interrupted && (len(collection.Cases) != 2 || !collection.Cases[1].Error || len(collection.Cases[1].Rounds) != 0) {
				t.Fatal("prazo retirou caso do denominador ou iniciou outra rodada")
			}
			for _, saved := range []string{path, provenancePath, filepath.Dir(path)} {
				info, err := os.Stat(saved)
				want := os.FileMode(0600)
				if saved == filepath.Dir(path) {
					want = 0700
				}
				if err != nil || info.Mode().Perm() != want {
					t.Fatalf("permissões incorretas: %s", saved)
				}
			}
			rules := Rules{Cases: []CaseRules{{ID: "falso", Criteria: []Criterion{{ID: "texto", Category: "engenharia", Contains: "Resposta sintética"}}}}}
			results := evaluate(context.Background(), fixtures, rules, "valid", "producao", &collection, time.Second)
			if !interrupted && (results[1].Status != "ok" || results[1].Passed != 1) || interrupted && (results[1].Status == "ok" || results[1].Passed != 0) {
				t.Fatalf("coleta gravada não passou no replay: %+v", results)
			}
		})
	}
}

func TestOrcamentoDeColetaConsideraQuantidadeSemAlterarReplay(t *testing.T) {
	budget, err := collectionTimeout(31, 90*time.Second, time.Minute, false)
	if err != nil || budget != 31*90*time.Second+15*time.Second {
		t.Fatalf("orçamento não cobre valid: %s %v", budget, err)
	}
	if _, err := collectionTimeout(100, 90*time.Second, time.Minute, false); err == nil {
		t.Fatal("lote excedeu teto de duas horas sem pedir seleção explícita")
	}
	if budget, err := collectionTimeout(31, 90*time.Second, 10*time.Minute, true); err != nil || budget != 10*time.Minute {
		t.Fatal("não preservou orçamento explícito")
	}
	for _, args := range [][]string{{"--timeout", "6m"}, {"--case-timeout", "31s"}, {"--mode", "collect", "--allow-local-collection", "--timeout", "3h"}, {"--mode", "collect", "--allow-local-collection", "--case-timeout", "4m"}} {
		if err := run(args, io.Discard); err == nil || !strings.Contains(err.Error(), "prazos inválidos") {
			t.Fatalf("modo não preservou teto próprio: %v %v", args, err)
		}
	}
}

func TestRedeFalsaRespeitaCancelamentoELimites(t *testing.T) {
	t.Setenv("HTTP_PROXY", "http://192.0.2.1:1")
	t.Setenv("HTTPS_PROXY", "http://192.0.2.1:1")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path == "/api/show" {
			fmt.Fprint(writer, strings.Repeat("x", (1<<20)+1))
			return
		}
		io.Copy(io.Discard, request.Body)
		<-request.Context().Done()
	}))
	defer server.Close()
	client, _ := newLocalOllama(server.URL)
	defer client.client.CloseIdleConnections()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if _, err := client.Chat(ctx, llm.Request{}, func(string) {}); err == nil {
		t.Fatal("pedido bloqueado não respeitou cancelamento")
	}
	if _, err := client.request(context.Background(), "/api/show", map[string]string{"model": baseline}); err == nil {
		t.Fatal("resposta grande aceita")
	}
	if _, err := client.request(context.Background(), "/api/pull", nil); err == nil {
		t.Fatal("download permitido")
	}
}

func TestColetaExigeOptInAntesDeQualquerRede(t *testing.T) {
	for _, args := range [][]string{{"--mode", "collect"}, {"--allow-local-collection"}, {"--mode", "collect", "--allow-local-collection", "--allow-collected"}} {
		if run(args, io.Discard) == nil {
			t.Fatal("combinação sem autorização aceita")
		}
	}
}

func TestRascunhoDeCasosERubricaNaoEEntradaAprovada(t *testing.T) {
	data, err := os.ReadFile("../reserved-cases-proposal.json")
	if err != nil {
		t.Fatal(err)
	}
	var proposal struct {
		Status            string            `json:"status"`
		HumanReview       string            `json:"human_review"`
		TrainingAllowed   bool              `json:"training_allowed"`
		Origin            string            `json:"origin"`
		Limitations       string            `json:"limitations"`
		Fixtures          Fixtures          `json:"fixtures"`
		Rules             Rules             `json:"rules"`
		ManualDerivations map[string]string `json:"manual_derivations"`
	}
	if err := strictJSON(data, &proposal); err != nil {
		t.Fatal(err)
	}
	if proposal.Status != "proposta" || proposal.HumanReview != "pendente" || proposal.TrainingAllowed || proposal.Rules.FixturesSHA256 != "" {
		t.Fatal("rascunho apresentou aprovação inexistente")
	}
	if strictJSON(data, &Fixtures{}) == nil || strictJSON(data, &Rules{}) == nil {
		t.Fatal("proposta entrou diretamente como fixture ou rubrica aprovada")
	}
	fixturesData, _ := json.Marshal(proposal.Fixtures)
	proposal.Rules.FixturesSHA256 = digest(fixturesData)
	if err := validate(proposal.Fixtures, proposal.Rules, digest(fixturesData)); err != nil {
		t.Fatal(err)
	}
	for _, item := range proposal.Fixtures.Cases {
		if proposal.ManualDerivations[item.ID] == "" {
			t.Fatalf("falta conta manual ou justificativa em %s", item.ID)
		}
	}
}

func TestTextoVisivelEquivaleAoAdaptadorDeProducao(t *testing.T) {
	for _, parts := range [][]string{{"  \n Resposta sintética  "}, {"<thi", "nk>não mostrar</thi", "nk>\n\n Visível"}, {"Antes <think>oculto</think> depois"}, {"<think>somente oculto"}, {"<think>oculto</think>"}} {
		body := ""
		for _, part := range parts {
			body += chatChunk(part, false, "")
		}
		body += chatChunk("", true, "stop")
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) { fmt.Fprint(writer, body) }))
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		production, err := llm.NewOllama(server.URL, baseline).Chat(ctx, llm.Request{}, func(string) {})
		cancel()
		server.Close()
		if err != nil {
			t.Fatal(err)
		}
		collected, err := readCompleteChat(strings.NewReader(body), baseline, 1)
		if production.Text == "" {
			if err == nil {
				t.Fatal("conteúdo só oculto virou coleta completa")
			}
		} else if err != nil || collected.Text != production.Text {
			t.Fatalf("texto diverge: coletado=%q produção=%q erro=%v", collected.Text, production.Text, err)
		}
	}
}

func TestErroClassificadoPreservaNovaTentativaSemGravarDetalhes(t *testing.T) {
	for _, failure := range []string{"tools_unsupported", "tool_call_glitch", "stream_glitch"} {
		t.Run(failure, func(t *testing.T) {
			requests := 0
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				var body struct {
					Tools []any `json:"tools"`
				}
				json.NewDecoder(request.Body).Decode(&body)
				requests++
				if requests == 1 {
					if failure == "tools_unsupported" {
						writer.WriteHeader(400)
						fmt.Fprint(writer, `{"error":"tools unsupported; detalhe privado"}`)
					} else {
						if failure != "stream_glitch" {
							writer.WriteHeader(500)
							fmt.Fprint(writer, `{"error":"tool_use_failed; detalhe privado"}`)
						} else {
							fmt.Fprint(writer, `{"error":"tool call failed; detalhe privado"}`+"\n")
						}
					}
					return
				}
				if failure == "tools_unsupported" && body.Tools != nil || failure != "tools_unsupported" && len(body.Tools) == 0 {
					t.Error("classificação mudou a recuperação do consultor")
				}
				fmt.Fprint(writer, chatChunk("Resposta sintética após recuperação", true, "stop"))
			}))
			defer server.Close()
			provider, _ := newLocalOllama(server.URL)
			defer provider.client.CloseIdleConnections()
			fixtures := Fixtures{Synthetic: true, Cases: []Case{{ID: "falso", Family: "engenharia", Split: "valid", Agent: "lia", Today: "2026-10-15", Question: "Busque os lançamentos teste", Ledger: &domain.Ledger{}}}}
			collection := collectCases(context.Background(), fixtures, "valid", "producao", provider, time.Second)
			if requests != 2 || len(collection.Cases[0].Rounds) != 2 || !collection.Cases[0].Error || collection.Cases[0].Rounds[0].Failure == "" || !collection.Cases[0].Rounds[1].Complete {
				t.Fatalf("perdeu recuperação ou aprovou erro: %+v", collection)
			}
			data, _ := json.Marshal(collection)
			if strings.Contains(string(data), "detalhe privado") {
				t.Fatal("erro bruto vazou para a coleta")
			}
			replay := &replayProvider{rounds: collection.Cases[0].Rounds}
			question := questionFor(fixtures.Cases[0])
			question.AskAI = true
			reply, err := advisor.Answer(context.Background(), replay, question, func(string) {}, func(advisor.Proposal) {})
			if err != nil || reply.App || replay.index != 2 || reply.Text != "Resposta sintética após recuperação" || !replay.failed {
				t.Fatalf("replay perdeu classificação/rodadas: %+v %v", replay, err)
			}
		})
	}
}
