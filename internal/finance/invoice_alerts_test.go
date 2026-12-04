package finance

import (
	"strings"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// invoiceLedger: cartão que fecha dia 3 e vence dia 10, com R$ 1.000,00 comprados em setembro
// (fatura de outubro), e uma conta com o saldo dado (nil: nenhuma conta cadastrada).
func invoiceLedger(balance *int64, paid int64) domain.Ledger {
	l := domain.Ledger{
		Accounts: []domain.Account{{Meta: meta("car"), Name: "Nubank", Kind: domain.AccountCartao, ClosingDay: 3, DueDay: 10}},
		Transactions: []domain.Transaction{
			{Meta: meta("compra"), Kind: domain.KindSaida, Description: "Compra", AmountCents: 100000, CategoryID: "x", AccountID: "car", Date: "2026-09-20"},
		},
	}
	if balance != nil {
		l.Accounts = append(l.Accounts, domain.Account{Meta: meta("cc"), Name: "Conta", Kind: "corrente", InitialCents: *balance + paid})
	}
	if paid > 0 {
		l.Transfers = []domain.Transfer{{Meta: meta("pg"), FromAccountID: "cc", ToAccountID: "car", AmountCents: paid, Date: "2026-10-05"}}
	}
	return l
}

func invoiceAlertsOn(l domain.Ledger, day int) []Alert {
	var out []Alert
	for _, a := range Alerts(l, time.Date(2026, 10, day, 15, 0, 0, 0, time.UTC)) {
		if strings.HasPrefix(a.Kind, "invoice-") {
			out = append(out, a)
		}
	}
	return out
}

func TestAvisoDaFaturaDizSeOSaldoDa(test *testing.T) {
	cents := func(v int64) *int64 { return &v }
	for _, c := range []struct {
		name             string
		balance          *int64
		paid             int64
		day              int
		id, level, title string
		text             []string
	}{
		{"saldo cobre", cents(150000), 0, 7, "invoice-due:car:2026-10-10", "warn", "Fatura Nubank vence em 3 dias (dia 10)",
			[]string{"Falta pagar R$ 1.000,00", "R$ 1.500,00", "cobre"}},
		{"saldo não cobre", cents(40000), 0, 7, "invoice-due:car:2026-10-10:danger", "danger", "Fatura Nubank vence em 3 dias (dia 10)",
			[]string{"Falta pagar R$ 1.000,00", "faltam R$ 600,00", "rotativo", "parcelamento"}},
		{"já pagou uma parte", cents(100000), 30000, 9, "invoice-due:car:2026-10-10", "warn", "Fatura Nubank vence em 1 dia (dia 10)",
			[]string{"Falta pagar R$ 700,00", "cobre"}},
		{"vence hoje", cents(150000), 0, 10, "invoice-due:car:2026-10-10:danger", "danger", "Fatura Nubank vence hoje", []string{"cobre"}},
		{"sem conta cadastrada", nil, 0, 7, "invoice-due:car:2026-10-10", "warn", "Fatura Nubank vence em 3 dias (dia 10)",
			[]string{"Falta pagar R$ 1.000,00", "Cadastre a conta"}},
		{"venceu sem pagamento", cents(150000), 0, 15, "invoice-late:car:2026-10-10", "warn", "Fatura Nubank de 10/10 sem pagamento completo",
			[]string{"R$ 1.000,00", "Se já pagou, registre"}},
	} {
		test.Run(c.name, func(test *testing.T) {
			got := invoiceAlertsOn(invoiceLedger(c.balance, c.paid), c.day)
			if len(got) != 1 {
				test.Fatalf("avisos = %+v", got)
			}
			a := got[0]
			if a.ID != c.id || a.Level != c.level || a.Title != c.title || a.Link != "/contas" || a.Agent.ID != "otavio" {
				test.Fatalf("aviso = %+v", a)
			}
			for _, want := range c.text {
				if !strings.Contains(a.Text, want) {
					test.Errorf("texto sem %q: %s", want, a.Text)
				}
			}
		})
	}
}

func TestAvisoDaFaturaCalaQuandoPagaOuLonge(test *testing.T) {
	balance := int64(0)
	if got := invoiceAlertsOn(invoiceLedger(&balance, 100000), 7); len(got) != 0 {
		test.Errorf("fatura paga: %+v", got)
	}
	if got := invoiceAlertsOn(invoiceLedger(&balance, 100000), 15); len(got) != 0 {
		test.Errorf("fatura paga, depois do vencimento: %+v", got)
	}
	if got := invoiceAlertsOn(invoiceLedger(&balance, 0), 4); len(got) != 0 {
		test.Errorf("faltam 6 dias: %+v", got)
	}
}

// O mesmo saldo não paga duas faturas: a segunda conta o que a primeira já vai levar.
func TestAvisoDaFaturaSomaOsCartoes(test *testing.T) {
	balance := int64(150000)
	l := invoiceLedger(&balance, 0)
	l.Accounts = append(l.Accounts, domain.Account{Meta: meta("car2"), Name: "Loja", Kind: domain.AccountCartao, ClosingDay: 3, DueDay: 11})
	l.Transactions = append(l.Transactions, domain.Transaction{Meta: meta("compra2"), Kind: domain.KindSaida, Description: "Compra", AmountCents: 80000, CategoryID: "x", AccountID: "car2", Date: "2026-09-21"})
	got := invoiceAlertsOn(l, 7)
	if len(got) != 2 {
		test.Fatalf("avisos = %+v", got)
	}
	for _, a := range got {
		short := strings.Contains(a.Text, "faltam R$ 300,00")
		if strings.Contains(a.Title, "Loja") != short {
			test.Errorf("só a segunda fatura fica sem saldo: %s | %s", a.Title, a.Text)
		}
	}
}
