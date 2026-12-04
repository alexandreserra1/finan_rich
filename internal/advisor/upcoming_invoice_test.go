package advisor

import (
	"strings"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// O que vence mostra o que falta pagar da fatura, não o total de uma fatura já paga.
func TestVencimentosMostramSoOQueFaltaDaFatura(test *testing.T) {
	m := func(id string) domain.Meta { return domain.Meta{ID: id, UpdatedAt: 1} }
	today := time.Date(2026, 10, 7, 12, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		paid       int64
		want, deny string
	}{
		{0, "Fatura do Nubank: R$ 1.000,00 em 10/10", ""},
		{30000, "Fatura do Nubank: R$ 700,00 em 10/10", "R$ 1.000,00"},
		{100000, "", "Fatura do Nubank"},
	} {
		l := domain.Ledger{
			Accounts:     []domain.Account{{Meta: m("car"), Name: "Nubank", Kind: domain.AccountCartao, ClosingDay: 3, DueDay: 10}, {Meta: m("cc"), Name: "Conta", Kind: "corrente", InitialCents: 200000}},
			Transactions: []domain.Transaction{{Meta: m("compra"), Kind: domain.KindSaida, Description: "Compra", AmountCents: 100000, CategoryID: "x", AccountID: "car", Date: "2026-09-20"}},
		}
		if c.paid > 0 {
			l.Transfers = []domain.Transfer{{Meta: m("pg"), FromAccountID: "cc", ToAccountID: "car", AmountCents: c.paid, Date: "2026-10-05"}}
		}
		got := NewTools(l, today, nil).upcoming("7")
		if !strings.Contains(got, c.want) || (c.deny != "" && strings.Contains(got, c.deny)) {
			test.Errorf("pago %d: %s", c.paid, got)
		}
	}
}
