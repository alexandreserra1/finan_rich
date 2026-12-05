package finance

import (
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

func paydayLedger(initial int64) domain.Ledger {
	return domain.Ledger{
		Categories: []domain.Category{{Meta: meta("pay"), Name: domain.DebtPaymentCategory}},
		Accounts: []domain.Account{
			{Meta: meta("bank"), Name: "Banco", Kind: domain.AccountCorrente, InitialCents: initial},
			{Meta: meta("card"), Name: "Roxo", Kind: domain.AccountCartao, ClosingDay: 3, DueDay: 10},
		},
		Transactions: []domain.Transaction{{Meta: meta("buy"), Kind: domain.KindSaida, AccountID: "card", Date: "2026-11-20", AmountCents: 30000}},
		Recurring: []domain.Recurring{
			{Meta: meta("salary"), Kind: domain.KindEntrada, Description: "Salário", AmountCents: 500000, Day: 20, Start: "2026-12", AccountID: "bank"},
			{Meta: meta("rent"), Kind: domain.KindSaida, Description: "Aluguel", AmountCents: 80000, Day: 12, Start: "2026-12", AccountID: "bank"},
			{Meta: meta("extra"), Kind: domain.KindEntrada, Description: "Freela", AmountCents: 10000, Day: 15, Start: "2026-12", AccountID: "bank"},
		},
		Debts: []domain.Debt{{Meta: meta("shop"), Name: "Loja", BalanceCents: 100000, MinPaymentCents: 20000, DueDay: 18}},
	}
}

func forecastSteps(v PaydayView) []string {
	var out []string
	for _, e := range v.Events {
		out = append(out, e.Date[8:]+" "+e.Name+" "+strconv.FormatInt(e.Cents, 10)+" "+strconv.FormatInt(e.BalanceCents, 10))
	}
	return out
}

func TestPrevisaoAteOSalarioDiaADia(t *testing.T) {
	got := PaydayForecast(paydayLedger(100000), day("2026-12-05"))
	want := []string{"10 Fatura Roxo -30000 70000", "12 Aluguel -80000 -10000", "15 Freela 10000 0", "18 Parcela Loja -20000 -20000"}
	if !got.Available || got.Payday != "2026-12-20" || !slices.Equal(forecastSteps(got), want) {
		t.Fatalf("previsão: %+v\n%v", got, forecastSteps(got))
	}
	if got.ShortDate != "2026-12-12" || got.LowestCents != -20000 || got.PerDayCents != 0 || !strings.Contains(got.Headline, "12/12") || !strings.Contains(got.Headline, "R$ 200,00") {
		t.Fatalf("falta de dinheiro: %+v", got)
	}
	ok := PaydayForecast(paydayLedger(300000), day("2026-12-05"))
	if ok.ShortDate != "" || ok.LowestCents != 180000 || ok.Days != 15 || ok.PerDayCents != 12000 || !strings.Contains(ok.Headline, "R$ 1.800,00") {
		t.Fatalf("dá até o salário: %+v", ok)
	}
}

func TestPrevisaoNaoContaDuasVezes(t *testing.T) {
	l := paydayLedger(300000)
	// Parcela já paga no mês e aluguel já lançado não voltam; o salário de hoje fica para o mês que vem.
	l.Transactions = append(l.Transactions,
		domain.Transaction{Meta: meta("paid"), Kind: domain.KindSaida, CategoryID: "pay", AccountID: "bank", Date: "2026-12-04", AmountCents: 20000},
		domain.Transaction{Meta: meta(domain.RecurringTxID("rent", domain.NewMonth(2026, 12))), Kind: domain.KindSaida, AccountID: "bank", Date: "2026-12-12", AmountCents: 80000})
	got := PaydayForecast(l, day("2026-12-05"))
	want := []string{"10 Fatura Roxo -30000 250000", "12 Lançamento -80000 170000", "15 Freela 10000 180000"}
	if !slices.Equal(forecastSteps(got), want) {
		t.Fatalf("sem repetir: %v", forecastSteps(got))
	}
	l.Transactions = append(l.Transactions, domain.Transaction{Meta: meta(domain.RecurringTxID("salary", domain.NewMonth(2026, 12))), Kind: domain.KindEntrada, AccountID: "bank", Date: "2026-12-20", AmountCents: 500000})
	if next := PaydayForecast(l, day("2026-12-20")); next.Payday != "2027-01-20" {
		t.Fatalf("no dia do salário, olha o próximo: %s", next.Payday)
	}
}

func TestPrevisaoAtrasosCartaoRecorrenteEAvisos(t *testing.T) {
	l := paydayLedger(300000)
	l.Recurring = append(l.Recurring, domain.Recurring{Meta: meta("stream"), Kind: domain.KindSaida, Description: "Streaming", AmountCents: 4000, Day: 2, Start: "2027-01", AccountID: "card"})
	l.Transactions = append(l.Transactions, domain.Transaction{Meta: meta("loose"), Kind: domain.KindSaida, Date: "2026-12-02", AmountCents: 5000})
	l.Debts = append(l.Debts, domain.Debt{Meta: meta("nodate"), Name: "Amigo", BalanceCents: 1000, MinPaymentCents: 100},
		domain.Debt{Meta: meta("early"), Name: "Banco X", BalanceCents: 50000, MinPaymentCents: 7000, DueDay: 1})
	got := PaydayForecast(l, day("2026-12-12"))
	// A fatura de 10/12 venceu sem pagamento: entra hoje.
	if len(got.Events) == 0 || got.Events[0].Date != "2026-12-12" || !slices.ContainsFunc(got.Events, func(e PaydayEvent) bool { return e.Name == "Fatura Roxo em atraso" && e.Cents == -30000 }) {
		t.Fatalf("fatura atrasada: %v", forecastSteps(got))
	}
	warnings := strings.Join(got.Warnings, " | ")
	for _, want := range []string{"Há 1 lançamento deste mês sem conta", "Banco X", "Amigo"} {
		if !strings.Contains(warnings, want) {
			t.Errorf("aviso sem %q: %s", want, warnings)
		}
	}
}

func TestPrevisaoSemDadosDizOQueFalta(t *testing.T) {
	l := paydayLedger(1000)
	l.Accounts = nil
	if got := PaydayForecast(l, day("2026-12-05")); got.Available || got.Link != "/contas" || got.Reason == "" {
		t.Fatalf("sem conta: %+v", got)
	}
	l = paydayLedger(1000)
	l.Recurring = l.Recurring[1:2]
	if got := PaydayForecast(l, day("2026-12-05")); got.Available || got.Link != "/lancamentos?novo=entrada" {
		t.Fatalf("sem salário: %+v", got)
	}
}
