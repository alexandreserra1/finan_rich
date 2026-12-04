package advisor

import (
	"strings"
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/finance"
)

// A base da comparação mantém o total dos mínimos e passa a parcela da dívida quitada para a
// próxima. Chamar isso de "só o mínimo" mostra um prazo e juros que pagar só o mínimo não dá
// (oitava revisão do corpus, 03/12/2026).
func TestBaseDaSimulacaoDizQueAParcelaQuitadaVaiParaAProxima(test *testing.T) {
	m := func(id string) domain.Meta { return domain.Meta{ID: id, UpdatedAt: 1} }
	debts := []domain.Debt{
		{Meta: m("a"), Name: "Loja", BalanceCents: 40000, MonthlyRateBP: 900, MinPaymentCents: 20000},
		{Meta: m("b"), Name: "Empréstimo", BalanceCents: 300000, MonthlyRateBP: 400, MinPaymentCents: 25000},
	}
	kept, alone := finance.PayoffSchedule(debts, 0, true), finance.MinimumOnly(debts)
	if kept.Months >= alone.Months {
		test.Fatalf("o exemplo precisa distinguir as contas: %d e %d meses", kept.Months, alone.Months)
	}
	l := domain.Ledger{Debts: debts}
	for name, got := range map[string]string{
		"ferramenta": NewTools(l, teamDay, nil).simulateDebts("200", ""),
		"time":       strings.Join(finance.Briefings(l, teamDay)[0].Lines, "\n"),
	} {
		if strings.Contains(got, "Só o mínimo (") || strings.Contains(got, "Só no mínimo, fica livre") {
			test.Errorf("%s ainda chama a base de só o mínimo:\n%s", name, got)
		}
		for _, want := range []string{"R$ 450,00 por mês", "passa para a próxima", finance.Meses(kept.Months)} {
			if !strings.Contains(got, want) {
				test.Errorf("%s sem %q:\n%s", name, want, got)
			}
		}
	}
	// Com uma dívida só não há parcela para passar adiante: é o mínimo mesmo.
	one := domain.Ledger{Debts: debts[1:]}
	if got := NewTools(one, teamDay, nil).simulateDebts("", ""); !strings.Contains(got, "Só o mínimo (R$ 250,00 por mês)") {
		test.Errorf("dívida única:\n%s", got)
	}
}
