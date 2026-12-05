// Package wasmapi é a ponte entre o navegador e as regras em Go.
//
// Cada função recebe e devolve texto (JSON), o formato mais simples de passar
// pela fronteira entre JavaScript e WebAssembly. O cmd/finanwasm só registra
// estas funções no navegador; a lógica fica aqui, testável sem navegador.
package wasmapi

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/drivesync"
	"github.com/alexandreserra1/finan_rich/internal/finance"
	"github.com/alexandreserra1/finan_rich/internal/importer"
	"github.com/alexandreserra1/finan_rich/internal/money"
	"github.com/alexandreserra1/finan_rich/internal/report"
)

// result é a resposta de toda função: um valor ou um erro.
type result struct {
	OK    any    `json:"ok,omitempty"`
	Error string `json:"error,omitempty"`
}

func reply(v any, err error) string {
	r := result{OK: v}
	if err != nil {
		r = result{Error: err.Error()}
	}
	b, _ := json.Marshal(r)
	return string(b)
}

// Dashboard monta o painel do mês ("2026-10") a partir do livro-caixa em JSON.
func Dashboard(ledgerJSON, month string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	return reply(finance.Dashboard(l, domain.ParseMonth(month)), nil)
}

// Debts monta a tela de dívidas.
func Debts(ledgerJSON string, extraCents int64) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	return reply(finance.Debts(l, max(extraCents, 0)), nil)
}

// Validate confere um registro antes de salvar no aparelho; devolve o registro
// normalizado.
func Validate(typ, recordJSON string) string {
	_, data, err := domain.DecodeRecord(typ, []byte(recordJSON))
	if err != nil {
		return reply(nil, err)
	}
	return reply(json.RawMessage(data), nil)
}

// ParseMoney lê "1.234,56" e devolve centavos.
func ParseMoney(s string) string {
	cents, err := money.Parse(s)
	return reply(cents, err)
}

// FormatMoney devolve "R$ 1.234,56".
func FormatMoney(cents int64) string { return money.Format(cents) }

// MonthLabel devolve "outubro de 2026" para "2026-10".
func MonthLabel(month string) string { return domain.ParseMonth(month).Label() }

// Export gera um arquivo para baixar (planilha, CSV, PDF, backup ou nota).
// options é o report.Options em JSON; nowMs é a hora do aparelho. O arquivo
// volta em JSON, com o conteúdo em base64.
func Export(ledgerJSON, optionsJSON string, nowMs int64) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	var o report.Options
	if err := json.Unmarshal([]byte(optionsJSON), &o); err != nil {
		return reply(nil, err)
	}
	f, err := report.Export(l, o, time.UnixMilli(nowMs))
	return reply(f, err)
}

// ReadBackup confere um arquivo de backup e devolve os registros validados.
func ReadBackup(content string) string {
	return reply(report.ReadBackup([]byte(content)))
}

// ImportPreview lê um extrato (OFX ou CSV, em base64) e devolve as linhas
// prontas para revisar: categoria sugerida, duplicados e o que ignorar.
func ImportPreview(ledgerJSON, fileBase64, optionsJSON string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	data, err := base64.StdEncoding.DecodeString(fileBase64)
	if err != nil {
		return reply(nil, err)
	}
	var o importer.Options
	if optionsJSON != "" {
		if err := json.Unmarshal([]byte(optionsJSON), &o); err != nil {
			return reply(nil, err)
		}
	}
	st, err := importer.Parse(data)
	if err != nil {
		return reply(nil, err)
	}
	return reply(importer.Build(l, st, o), nil)
}

// NotificationStatement transforma as notificações de banco guardadas pelo
// app ([{id, date, text}]) num extrato: só as que parecem lançamento entram.
func NotificationStatement(itemsJSON string) string {
	var items []struct{ ID, Date, Text string }
	if err := json.Unmarshal([]byte(itemsJSON), &items); err != nil {
		return reply(nil, err)
	}
	st := importer.Statement{Format: "notificacao", Rows: []importer.Row{}} // sem Account: vêm de vários bancos
	for _, it := range items {
		if r, ok := importer.ParseNotification(it.Text); ok && len(it.Date) == 10 {
			r.Date, r.FITID = it.Date, it.ID
			st.Rows = append(st.Rows, r)
		}
	}
	return reply(st, nil)
}

// ImportPreviewStatement faz a revisão de um extrato que já veio pronto (Open
// Finance pela Pluggy: internal/pluggy), em vez de um arquivo.
func ImportPreviewStatement(ledgerJSON, statementJSON, optionsJSON string) string {
	var l domain.Ledger
	var st importer.Statement
	var o importer.Options
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	if err := json.Unmarshal([]byte(statementJSON), &st); err != nil {
		return reply(nil, err)
	}
	if optionsJSON != "" {
		if err := json.Unmarshal([]byte(optionsJSON), &o); err != nil {
			return reply(nil, err)
		}
	}
	return reply(importer.Build(l, st, o), nil)
}

// planInput lê o livro-caixa e a data de hoje do aparelho ("2026-10-15").
func planInput(ledgerJSON, today string) (domain.Ledger, time.Time, error) {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return l, time.Time{}, err
	}
	day, err := time.Parse(domain.DateLayout, today)
	return l, day, err
}

// Goals devolve as metas com o progresso.
func Goals(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Goals(l, day), nil)
}

// GoalsPage devolve a tela Metas: as metas e as somas do topo.
func GoalsPage(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.GoalsPage(l, day), nil)
}

// GoalPlan é a prévia da janela de meta: meses até o prazo e quanto guardar por mês.
func GoalPlan(remainingCents int64, deadline, today string) string {
	day, err := time.Parse(domain.DateLayout, today)
	if err != nil {
		return reply(nil, err)
	}
	months, per, late := finance.GoalPlan(remainingCents, deadline, day)
	return reply(map[string]any{"months": months, "perMonthCents": per, "late": late}, nil)
}

// Contribution diz o que gravar ao guardar dinheiro numa meta: {type, record}.
func Contribution(goalJSON string, cents int64, date string) string {
	var g domain.Goal
	if err := json.Unmarshal([]byte(goalJSON), &g); err != nil {
		return reply(nil, err)
	}
	if cents <= 0 {
		return reply(nil, errors.New("informe quanto guardou"))
	}
	typ, rec := finance.Contribution(g, cents, date)
	return reply(map[string]any{"type": typ, "record": rec}, nil)
}

// DebtPayment diz o que gravar ao pagar parte de uma dívida: [{type, record}],
// a dívida com o saldo novo e, se houver a categoria, o gasto lançado nela.
func DebtPayment(ledgerJSON, debtID string, cents int64, date string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	if cents <= 0 {
		return reply(nil, errors.New("informe quanto pagou"))
	}
	for _, d := range l.ActiveDebts() {
		if d.ID == debtID {
			paid, tx := finance.DebtPayment(l, d, cents, date)
			out := []map[string]any{{"type": domain.TypeDebt, "record": paid}}
			if tx != nil {
				out = append(out, map[string]any{"type": domain.TypeTransaction, "record": tx})
			}
			return reply(out, nil)
		}
	}
	return reply(nil, errors.New("dívida não encontrada"))
}

// RecurringDue devolve os lançamentos que as recorrências devem gerar.
func RecurringDue(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	due := finance.RecurringDue(l, day)
	if due == nil {
		due = []domain.Transaction{}
	}
	return reply(due, nil)
}

// Alerts devolve os avisos do sininho: os que a pessoa ainda não limpou.
// bankJSON: os IDs que a busca automática do Open Finance trouxe (vazio: nenhum).
func Alerts(ledgerJSON, today, bankJSON string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	var bank []string
	if bankJSON != "" {
		if err := json.Unmarshal([]byte(bankJSON), &bank); err != nil {
			return reply(nil, err)
		}
	}
	return reply(finance.PendingAlerts(l, day, bank...), nil)
}

// Briefings devolve o que Otávio, Tito e Lia têm a dizer hoje (Painel).
func Briefings(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Briefings(l, day), nil)
}

// Suggestions devolve as perguntas sugeridas do personagem na tela do Consultor.
func Suggestions(ledgerJSON, today, agent string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Suggestions(l, day, agent), nil)
}

// Insights devolve a análise de gastos do mês de hoje (tela Análise).
func Insights(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Insights(l, day), nil)
}

// Forecast diz se o dinheiro das contas dá até o próximo salário.
func Forecast(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.PaydayForecast(l, day), nil)
}

func Home(ledgerJSON, today string) string {
	ledger, date, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Home(ledger, date), nil)
}

// PlanCard é o plano deste mês na tela de Dívidas (para onde vai a sobra).
func PlanCard(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.PlanCard(l, day), nil)
}

// Diagnose é o diagnóstico das dívidas (o que mais custa e onde guardar).
func Diagnose(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Diagnose(l, day), nil)
}

// ImportPreviewText é a ImportPreview de uma fatura em PDF: o aparelho extrai
// o texto (pdf.js) e manda as linhas; today ("2026-10-15") ajuda a achar o ano.
func ImportPreviewText(ledgerJSON, text, optionsJSON, today string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	var o importer.Options
	if optionsJSON != "" {
		if err := json.Unmarshal([]byte(optionsJSON), &o); err != nil {
			return reply(nil, err)
		}
	}
	day, err := time.Parse(domain.DateLayout, today)
	if err != nil {
		day = time.Now()
	}
	kind := o.DocumentKind
	if kind == "" {
		kind = "auto"
	}
	st, err := importer.ParseDocumentKind(text, day, kind)
	if err != nil {
		return reply(nil, err)
	}
	return reply(importer.Build(l, st, o), nil)
}

// DefaultCategories devolve as categorias padrão, para usar o app só no celular.
func DefaultCategories(now int64) string {
	return reply(domain.DefaultCategories(now), nil)
}

// CanDeleteCategory devolve {"ok": true} ou o erro que explica por que a
// categoria não pode ser apagada (ainda tem lançamentos, recorrentes ou metas).
func CanDeleteCategory(ledgerJSON, id string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	return reply(true, l.CanDeleteCategory(id))
}

// SearchTransactions filtra os lançamentos (texto, categoria, tipo, valor e
// mês) e devolve a lista e os totais do que foi achado. filter é o
// finance.TxFilter em JSON.
func SearchTransactions(ledgerJSON, filterJSON string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	var f finance.TxFilter
	if err := json.Unmarshal([]byte(filterJSON), &f); err != nil {
		return reply(nil, err)
	}
	return reply(finance.SearchTransactions(l, f), nil)
}

// Accounts devolve as contas com o saldo e, nos cartões, a fatura atual e a próxima.
func Accounts(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.Accounts(l, day), nil)
}

// NetWorth devolve o patrimônio mês a mês (últimos 12 meses).
func NetWorth(ledgerJSON, today string) string {
	l, day, err := planInput(ledgerJSON, today)
	if err != nil {
		return reply(nil, err)
	}
	return reply(finance.NetWorth(l, day), nil)
}

// Installments divide uma compra (lançamento em JSON, com id) em n parcelas mensais.
func Installments(txJSON string, n int) string {
	var t domain.Transaction
	if err := json.Unmarshal([]byte(txJSON), &t); err != nil {
		return reply(nil, err)
	}
	return reply(finance.Installments(t, n))
}

// DriveNeedsUpload diz se o aparelho tem registros que faltam no arquivo do
// Google Drive (ou mais novos que os de lá): então ele regrava o arquivo.
func DriveNeedsUpload(localJSON, remoteJSON string) string {
	var local, remote []drivesync.Item
	if err := json.Unmarshal([]byte(localJSON), &local); err != nil {
		return reply(nil, err)
	}
	if err := json.Unmarshal([]byte(remoteJSON), &remote); err != nil {
		return reply(nil, err)
	}
	return reply(map[string]bool{"upload": drivesync.NeedsUpload(local, remote)}, nil)
}

// Team é o time do finan_rich (nomes, papéis e imagens) para as telas.
func Team() string { return reply(finance.Team, nil) }

// SuggestCategory sugere a categoria pela descrição, com as regras da importação (o histórico
// da pessoa, depois as palavras-chave: "Uber" → Transporte); "" se não souber. O formulário de
// lançamento usa enquanto a pessoa não escolhe uma.
func SuggestCategory(ledgerJSON, desc, kind string) string {
	var l domain.Ledger
	if err := json.Unmarshal([]byte(ledgerJSON), &l); err != nil {
		return reply(nil, err)
	}
	return reply(importer.SuggestCategory(l, desc, kind), nil)
}

// Route diz quem do time cuida do assunto da pergunta ("" se ninguém em especial).
func Route(question string) string { return reply(finance.Route(question), nil) }
