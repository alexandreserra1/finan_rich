package finance

import (
	"strings"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// planLedger: um mês fechado (setembro, gastos de R$ 2.000,00 no dia 5) e outubro com salário.
func planLedger(incomeCents, spentCents int64, debt domain.Debt, savedCents int64) domain.Ledger {
	txs := []domain.Transaction{
		tx(domain.KindEntrada, "sal", 500000, "2026-09-02"),
		tx(domain.KindSaida, "mor", 200000, "2026-09-05"),
	}
	if incomeCents > 0 {
		txs = append(txs, tx(domain.KindEntrada, "sal", incomeCents, "2026-10-02"))
	}
	if spentCents > 0 {
		txs = append(txs, tx(domain.KindSaida, "mor", spentCents, "2026-10-05"))
	}
	l := ledger(txs...)
	if debt.Name != "" {
		debt.ID, debt.UpdatedAt = "divida", 1
		l.Debts = []domain.Debt{debt}
	}
	if savedCents > 0 {
		l.Goals = []domain.Goal{{Meta: domain.Meta{ID: "res", UpdatedAt: 1}, Name: "Reserva de emergência", TargetCents: 600000, SavedCents: savedCents}}
	}
	return l
}

var cardDay = time.Date(2026, time.October, 20, 0, 0, 0, 0, time.UTC)

func TestPlanCardDizParaOndeVaiASobra(test *testing.T) {
	loan := domain.Debt{Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 30000}
	card := domain.Debt{Name: "Cartão", BalanceCents: 600000, MonthlyRateBP: 900, MinPaymentCents: 30000}
	small := domain.Debt{Name: "Loja", BalanceCents: 50000, MonthlyRateBP: 900, MinPaymentCents: 10000}
	for _, c := range []struct {
		name           string
		ledger         domain.Ledger
		headline, why  string
		extra, reserve int64
		note           string
	}{
		// Sobra 5.000 - 1.000 = 4.000; menos o mínimo de 300 = 3.700. Faltam 2.000 de reserva.
		{"reserva antes do extra", planLedger(500000, 100000, loan, 0),
			"Guarde R$ 2.000,00 na reserva inicial e pague R$ 1.700,00 a mais em Empréstimo.", "reserva inicial de 1 mês de gastos", 170000, 200000, "só vê a reserva registrada nas metas"},
		{"toda a sobra para a reserva", planLedger(200000, 100000, loan, 0),
			"Guarde R$ 700,00 na reserva inicial. Empréstimo segue no pagamento mínimo.", "reserva inicial de 1 mês de gastos", 0, 70000, ""},
		{"juros muito altos vêm primeiro", planLedger(500000, 100000, card, 0),
			"Pague R$ 3.700,00 a mais em Cartão.", "9,00% ao mês: juros muito altos", 370000, 0, ""},
		{"reserva formada", planLedger(500000, 100000, loan, 200000),
			"Pague R$ 3.700,00 a mais em Empréstimo.", "A reserva inicial já está formada", 370000, 0, ""},
		// Saldo 500 com 9% = 545; o mínimo de 100 já está separado, faltam 445 para quitar.
		{"não manda mais do que se deve", planLedger(500000, 100000, small, 0),
			"Pague R$ 445,00 a mais em Loja, o que falta para quitá-la pela estimativa.", "juros muito altos", 44500, 0, "Depois disso ainda sobram R$ 3.455,00"},
		// 4% de 6.000 = 240 de juros; o mínimo de 200 não cobre. Com a reserva na frente, a dívida cresce.
		{"mínimo que não cobre os juros", planLedger(200000, 100000, domain.Debt{Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 20000}, 0),
			"Guarde R$ 800,00 na reserva inicial. Empréstimo segue no pagamento mínimo.", "reserva inicial", 0, 80000, "não cobre os juros de R$ 240,00 por mês: a dívida cresce"},
		{"mês sem sobra", planLedger(100000, 120000, loan, 0),
			"Este mês não sobra dinheiro extra: faltam R$ 500,00 para os compromissos.", "Pague os mínimos", 0, 0, ""},
		{"renda ainda não entrou", planLedger(0, 100000, loan, 0),
			"Falta a renda deste mês para calcular o que sobra.", "", 0, 0, ""},
	} {
		test.Run(c.name, func(test *testing.T) {
			v := PlanCard(c.ledger, cardDay)
			if !v.Show || v.Headline != c.headline || !strings.Contains(v.Why, c.why) {
				test.Fatalf("show=%v\nfrase: %q\nmotivo: %q", v.Show, v.Headline, v.Why)
			}
			if v.ExtraCents != c.extra || v.ReserveCents != c.reserve {
				test.Fatalf("extra %d (esperado %d), reserva %d (esperado %d)", v.ExtraCents, c.extra, v.ReserveCents, c.reserve)
			}
			if c.note != "" && !strings.Contains(strings.Join(v.Notes, " | "), c.note) {
				test.Fatalf("nota ausente %q em %q", c.note, v.Notes)
			}
		})
	}
}

func TestPlanCardContaFechaEEscondeSemDivida(test *testing.T) {
	loan := domain.Debt{Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 30000}
	v := PlanCard(planLedger(500000, 100000, loan, 0), cardDay)
	if len(v.Rows) < 2 {
		test.Fatalf("linhas: %+v", v.Rows)
	}
	var sum int64
	for _, row := range v.Rows[:len(v.Rows)-1] {
		sum += row.Cents
	}
	if total := v.Rows[len(v.Rows)-1]; total.Cents != sum || total.Cents != v.FreeCents || sum != 370000 {
		test.Fatalf("a conta não fecha: %+v", v.Rows)
	}
	if v.Month != "outubro de 2026" {
		test.Errorf("mês = %q", v.Month)
	}
	if semDivida := PlanCard(planLedger(500000, 100000, domain.Debt{}, 0), cardDay); semDivida.Show {
		test.Error("sem dívida não há card")
	}
	loan.BalanceCents = 0
	if quitada := PlanCard(planLedger(500000, 100000, loan, 0), cardDay); quitada.Show {
		test.Error("dívida quitada não mostra card")
	}
}
