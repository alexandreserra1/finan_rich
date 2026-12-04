package finance

import (
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// A reserva mede o custo de um mês. A parcela mínima é custo; o que se paga a mais para amortizar
// não é, senão uma quitação antecipada infla a meta por meses.
func TestReservaNaoSomaAmortizacaoExtraDeDivida(test *testing.T) {
	loan := domain.Debt{Meta: domain.Meta{ID: "emp", UpdatedAt: 1}, Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 30000}
	paidOff := domain.Debt{Meta: domain.Meta{ID: "loja", UpdatedAt: 1}, Name: "Loja", BalanceCents: 0, MinPaymentCents: 50000}
	for _, c := range []struct {
		name  string
		debts []domain.Debt
		paid  int64
		want  int64
	}{
		{"só o mínimo", []domain.Debt{loan}, 30000, 230000},
		{"amortização extra fica de fora", []domain.Debt{loan}, 3030000, 230000},
		{"pagou menos que o mínimo", []domain.Debt{loan}, 10000, 210000},
		{"dívida já quitada não deixa parcela", []domain.Debt{paidOff}, 3000000, 200000},
		// Sem dívida cadastrada não dá para saber o que é parcela: conta tudo, para não encolher a reserva.
		{"sem dívida cadastrada conta tudo", nil, 90000, 290000},
	} {
		test.Run(c.name, func(test *testing.T) {
			l := ledger(
				tx(domain.KindSaida, "mor", 200000, "2026-09-05"),
				tx(domain.KindSaida, "div", c.paid, "2026-09-10"),
			)
			l.Debts = c.debts
			got := PlanEmergencyFund(RecentTotals(l, oct.Prev(), 5), 0)
			if got.AvgMonthlyOutCents != c.want || got.MinCents != 3*c.want {
				test.Fatalf("média %d, mínima %d; esperado média %d", got.AvgMonthlyOutCents, got.MinCents, c.want)
			}
			// O que saiu do bolso no mês continua inteiro nos totais.
			if totals := RecentTotals(l, oct.Prev(), 5)[0]; totals.OutCents != 200000+c.paid {
				test.Fatalf("saídas do mês mudaram: %d", totals.OutCents)
			}
		})
	}
}
