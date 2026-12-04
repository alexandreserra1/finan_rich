package finance

import (
	"strings"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// MonthPlan é o plano do mês calculado pelo app: quanto ainda falta pagar das
// dívidas, quanto sobra livre e para onde mandar a sobra: dívida de juros muito altos primeiro;
// para as outras, a reserva inicial e só depois o extra na de maior juros (método avalanche).
type MonthPlan struct {
	SurplusCents      int64 // entradas - saídas lançadas
	DebtPaidCents     int64 // pagamentos de dívida já lançados no mês
	PendingMinCents   int64 // parcelas mínimas que ainda faltam lançar
	PendingFixedCents int64
	// PendingVariableCents: gasto do dia a dia que ainda deve vir até o fim do mês
	// (o que os meses anteriores gastaram depois de hoje, como na Análise).
	PendingVariableCents int64
	FreeCents            int64 // sobra depois dos fixos, das parcelas mínimas e do gasto que ainda vem (pode ser negativa)

	// Dívida que deve receber o dinheiro extra (a de maior juros).
	Target             *DebtView
	TargetBudgetCents  int64
	TargetPaymentCents int64 // estimativa limitada ao saldo com juros do primeiro período
	TargetMonths       int   // meses para quitar pagando TargetPaymentCents
	TargetInterest     int64 // juros totais nesse ritmo
	TargetPayable      bool

	// Ordem do dinheiro: a reserva inicial vem antes do extra, exceto para dívida de juros muito altos.
	StarterCents         int64 // reserva inicial: 1 mês de gastos (0 = sem meses fechados para medir)
	StarterSavedCents    int64 // já guardado nas metas de reserva
	ReserveStepCents     int64 // parte da sobra que vai para a reserva inicial antes do extra
	ExtraCents           int64 // o que sobra para a dívida de maior juros, além do mínimo, depois da reserva
	TargetFirst          bool  // a dívida de maior juros é de juros muito altos: vem antes da reserva inicial
	InvestRemainingCents int64 // o que a divisão do salário ainda reserva para investir (está dentro da sobra)
}

// StarterMissingCents: quanto falta para a reserva inicial (1 mês de gastos).
func (p MonthPlan) StarterMissingCents() int64 { return max(p.StarterCents-p.StarterSavedCents, 0) }

// StarterReserve monta a reserva inicial: 1 mês de gastos e o que as metas de emergência já guardam.
func StarterReserve(e EmergencyFund, goals []GoalView) Starter {
	starter := Starter{TargetCents: e.AvgMonthlyOutCents}
	for _, g := range goals {
		if g.Reserve || IsEmergencyGoal(g.Name) {
			starter.SavedCents += g.ProgressCents
		}
	}
	return starter
}

// IsEmergencyGoal: a meta é a reserva de emergência. O app cria "Reserva de emergência", o plano
// fala em "reserva inicial" e a pessoa pode renomear. "Reserva do carro" ou "Reserva para viagem"
// não contam, nem "Colchão" sozinho, que pode ser o de dormir.
func IsEmergencyGoal(name string) bool {
	n := strings.ReplaceAll(strings.ToLower(strings.TrimSpace(name)), "colchao", "colchão")
	return n == "reserva" || strings.Contains(n, "emerg") || strings.HasPrefix(n, "reserva inicial") ||
		strings.HasPrefix(n, "colchão financeiro") || strings.HasPrefix(n, "colchão de segurança") || strings.HasPrefix(n, "colchão de seguranca")
}

// VeryHighRateBP: a partir de 7% ao mês (700 pontos-base) a dívida é de juros muito altos, como o
// rotativo do cartão e o cheque especial. Ela vem antes da reserva inicial; as outras vêm depois
// dela (a ordem de prioridades do Consultor, em advisor/knowledge.go).
const VeryHighRateBP = 700

// Starter é a reserva inicial: 1 mês de gastos, o colchão mínimo antes de pagar a mais numa dívida
// que não seja de juros muito altos. Zero (sem meses fechados para medir os gastos) não separa nada.
type Starter struct {
	TargetCents int64 // 1 mês de gastos (média dos meses fechados)
	SavedCents  int64 // já guardado nas metas de reserva
}

// PlanMonth monta o plano do mês a partir do resumo e das dívidas, reservando os fixos
// que ainda vão cair e o gasto do dia a dia que ainda deve vir até o fim do mês. Da sobra, sai
// primeiro a reserva inicial (veja Starter), exceto se a dívida de maior juros for de juros muito altos.
func PlanMonth(sum Summary, debts DebtPlan, pendingFixedCents, pendingVariableCents int64, starter Starter) MonthPlan {
	p := MonthPlan{SurplusCents: sum.BalanceCents(), PendingFixedCents: max(pendingFixedCents, 0),
		PendingVariableCents: max(pendingVariableCents, 0), DebtPaidCents: debtPaid(sum),
		StarterCents: max(starter.TargetCents, 0), StarterSavedCents: max(starter.SavedCents, 0)}
	for _, b := range sum.Buckets {
		if b.Bucket == domain.BucketInvestimentos {
			p.InvestRemainingCents = max(b.RemainingCents(), 0)
		}
	}
	for i := range debts.Debts {
		d := &debts.Debts[i]
		if d.BalanceCents > 0 && (p.Target == nil || d.MonthlyRateBP > p.Target.MonthlyRateBP) {
			p.Target = d
		}
	}
	p.PendingMinCents = pendingMinimums(debts, p.DebtPaidCents)
	p.FreeCents = p.SurplusCents - p.PendingFixedCents - p.PendingMinCents - p.PendingVariableCents
	// A reserva inicial vem antes do extra, menos para dívida de juros muito altos.
	p.ExtraCents = max(p.FreeCents, 0)
	if p.Target != nil {
		p.TargetFirst = p.Target.MonthlyRateBP >= VeryHighRateBP
		if missing := p.StarterMissingCents(); !p.TargetFirst && missing > 0 && p.FreeCents > 0 {
			p.ReserveStepCents = min(p.FreeCents, missing)
			p.ExtraCents = p.FreeCents - p.ReserveStepCents
		}
	}
	if p.Target != nil && p.ExtraCents > 0 {
		p.TargetBudgetCents = p.ExtraCents
		if p.DebtPaidCents == 0 {
			p.TargetBudgetCents += min(p.Target.MinPaymentCents, p.PendingMinCents)
		}
		p.TargetPaymentCents = min(p.TargetBudgetCents, p.Target.BalanceCents+p.Target.MonthlyInterestCents)
		p.TargetMonths, p.TargetInterest, p.TargetPayable = Payoff(p.Target.BalanceCents, p.Target.MonthlyRateBP, p.TargetPaymentCents)
	}
	return p
}

// pendingMinimums: parcelas mínimas que ainda faltam no mês, cada uma limitada ao
// saldo com os juros do mês, menos o que já foi lançado em "Pagamento de dívidas".
func pendingMinimums(debts DebtPlan, paidCents int64) int64 {
	var minimums int64
	for _, d := range debts.Debts {
		if d.BalanceCents > 0 {
			minimums += min(d.MinPaymentCents, d.BalanceCents+d.MonthlyInterestCents)
		}
	}
	return max(minimums-paidCents, 0)
}

// debtPaid: o que foi lançado em "Pagamento de dívidas" no mês do resumo.
func debtPaid(sum Summary) int64 {
	for _, c := range sum.Categories {
		if c.Name == domain.DebtPaymentCategory {
			return c.SpentCents
		}
	}
	return 0
}
