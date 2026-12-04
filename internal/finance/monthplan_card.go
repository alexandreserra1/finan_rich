package finance

import (
	"fmt"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/money"
)

// CurrentMonthPlan monta o plano do mês de hoje. A tela de Dívidas e o Consultor usam o mesmo.
func CurrentMonthPlan(l domain.Ledger, today time.Time) MonthPlan {
	m := domain.NewMonth(today.Year(), today.Month())
	// A reserva inicial (1 mês de gastos) só se mede com mês fechado: ClosedTotals cai para o mês
	// corrente na conta nova, e a metade do mês subestima os gastos.
	starter := StarterReserve(PlanEmergencyFund(RecentTotals(l, m.Prev(), 5), 0), Goals(l, today))
	return PlanMonth(Summarize(m, l), PlanDebts(l.ActiveDebts()), PendingRecurringExpenses(l, m),
		Insights(l, today).RemainingVariableCents, starter)
}

// PlanRow é uma parcela da conta do plano; a última linha é a sobra livre.
type PlanRow struct {
	Label string `json:"label"`
	Cents int64  `json:"cents"`
}

// PlanCardView é o plano do mês pronto para a tela de Dívidas.
type PlanCardView struct {
	Show         bool      `json:"show"` // só com dívida em aberto
	Month        string    `json:"month"`
	NoIncome     bool      `json:"noIncome"`
	Headline     string    `json:"headline"`
	Why          string    `json:"why"`
	ReserveCents int64     `json:"reserveCents"`
	ExtraCents   int64     `json:"extraCents"` // a mais que o mínimo, na dívida de maior juros
	FreeCents    int64     `json:"freeCents"`
	Rows         []PlanRow `json:"rows"`
	Notes        []string  `json:"notes"`
}

// PlanCard diz para onde vai a sobra deste mês, com a conta e os avisos.
func PlanCard(l domain.Ledger, today time.Time) PlanCardView {
	p := CurrentMonthPlan(l, today)
	view := PlanCardView{Month: domain.NewMonth(today.Year(), today.Month()).Label(), Rows: []PlanRow{}, Notes: []string{}}
	if p.Target == nil {
		return view
	}
	view.Show = true
	brl, name := money.Format, p.Target.Name
	if Summarize(domain.NewMonth(today.Year(), today.Month()), l).InCents == 0 {
		view.NoIncome = true
		view.Headline = "Falta a renda deste mês para calcular o que sobra."
		return view
	}
	view.FreeCents, view.ReserveCents = p.FreeCents, p.ReserveStepCents
	view.Rows = append(view.Rows, PlanRow{"Entradas menos saídas registradas", p.SurplusCents})
	for _, row := range []PlanRow{
		{"Contas fixas ainda não lançadas", p.PendingFixedCents},
		{"Parcelas mínimas que ainda faltam", p.PendingMinCents},
		{"Gastos do dia a dia que ainda devem vir", p.PendingVariableCents},
	} {
		if row.Cents > 0 {
			view.Rows = append(view.Rows, PlanRow{row.Label, -row.Cents})
		}
	}
	view.Rows = append(view.Rows, PlanRow{"Sobra livre do mês", p.FreeCents})

	// O orçamento da dívida inclui o mínimo ainda não pago: o extra é só o que passa dele, e nunca
	// mais do que o saldo estimado com os juros do mês.
	if p.ExtraCents > 0 {
		view.ExtraCents = max(p.TargetPaymentCents-(p.TargetBudgetCents-p.ExtraCents), 0)
	}
	leftover := p.ExtraCents - view.ExtraCents

	switch {
	case p.FreeCents < 0:
		view.Headline = fmt.Sprintf("Este mês não sobra dinheiro extra: faltam %s para os compromissos.", brl(-p.FreeCents))
	case p.FreeCents == 0:
		view.Headline = "Este mês não sobra dinheiro extra depois dos compromissos."
	case view.ReserveCents > 0 && view.ExtraCents == 0:
		view.Headline = fmt.Sprintf("Guarde %s na reserva inicial. %s segue no pagamento mínimo.", brl(view.ReserveCents), name)
	case view.ReserveCents > 0:
		view.Headline = fmt.Sprintf("Guarde %s na reserva inicial e pague %s a mais em %s.", brl(view.ReserveCents), brl(view.ExtraCents), name)
	case view.ExtraCents == 0:
		view.Headline = fmt.Sprintf("O pagamento mínimo já cobre o saldo estimado de %s.", name)
	default:
		view.Headline = fmt.Sprintf("Pague %s a mais em %s.", brl(view.ExtraCents), name)
	}
	if leftover > 0 && view.ExtraCents > 0 {
		view.Headline = view.Headline[:len(view.Headline)-1] + ", o que falta para quitá-la pela estimativa."
	}
	if leftover > 0 {
		view.Notes = append(view.Notes, fmt.Sprintf("Depois disso ainda sobram %s.", brl(leftover)))
	}

	switch {
	case p.FreeCents <= 0:
		view.Why = "Pague os mínimos e confira o orçamento antes de assumir outro pagamento."
	case p.TargetFirst:
		view.Why = fmt.Sprintf("%s cobra %d,%02d%% ao mês: juros muito altos, como o rotativo e o cheque especial. Ela vem antes de qualquer reserva.",
			name, p.Target.MonthlyRateBP/100, p.Target.MonthlyRateBP%100)
	case view.ReserveCents > 0:
		view.Why = fmt.Sprintf("Antes de pagar a mais vem a reserva inicial de 1 mês de gastos (%s). Nas metas de reserva há %s.",
			brl(p.StarterCents), brl(p.StarterSavedCents))
	case p.StarterCents == 0:
		view.Why = "Ainda não há um mês fechado para medir a reserva inicial. O extra vai para a dívida de maior juros."
	default:
		view.Why = "A reserva inicial já está formada nas metas. O extra vai para a dívida de maior juros."
	}

	// Com o mínimo abaixo dos juros, "segue no mínimo" quer dizer saldo subindo: a pessoa precisa saber.
	if t := p.Target; !t.Payable && t.MonthlyInterestCents > 0 && t.MinPaymentCents <= t.MonthlyInterestCents && leftover == 0 {
		view.Notes = append(view.Notes, fmt.Sprintf("O pagamento mínimo de %s não cobre os juros de %s por mês: a dívida cresce enquanto só ele for pago.", name, brl(t.MonthlyInterestCents)))
	}
	if view.ReserveCents > 0 && p.StarterSavedCents == 0 {
		view.Notes = append(view.Notes, "O app só vê a reserva registrada nas metas. Se você já guarda dinheiro em outro lugar, registre na meta Reserva de emergência.")
	}
	if p.InvestRemainingCents > 0 && p.FreeCents > 0 {
		use := "a dívida"
		if view.ReserveCents > 0 {
			use = "a reserva e para a dívida"
		}
		view.Notes = append(view.Notes, fmt.Sprintf("Até %s desta sobra era para investir pela divisão do salário. Com dívida, serve primeiro para %s.", brl(min(p.InvestRemainingCents, p.FreeCents)), use))
	}
	if p.DebtPaidCents > 0 && p.PendingMinCents > 0 {
		view.Notes = append(view.Notes, "Os pagamentos de dívida lançados aparecem somados: confirme o mínimo de cada uma.")
	}
	day := today.Format(domain.DateLayout)
	for _, t := range l.ActiveTransactions() {
		if t.Kind == domain.KindEntrada && t.Date > day && t.Date[:7] == day[:7] {
			view.Notes = append(view.Notes, "Há entradas com data futura neste mês: confirme se o dinheiro já entrou.")
			break
		}
	}
	if Accounts(l, today).AccountsCents < 0 {
		view.Notes = append(view.Notes, "O saldo das contas cadastradas está negativo: confira antes de pagar a mais.")
	}
	view.Notes = append(view.Notes, "Estimativa com o que está registrado. Confira o saldo atualizado e as faturas antes de pagar.")
	return view
}
