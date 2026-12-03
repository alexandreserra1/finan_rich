package finance

import (
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

func TestPlanMonthLimitaPagamentoAoPrimeiroPeriodo(test *testing.T) {
	debtPlan := PlanDebts([]domain.Debt{{Name: "Empréstimo", BalanceCents: 240000, MonthlyRateBP: 900, MinPaymentCents: 30000}})
	plan := PlanMonth(Summary{InCents: 360000, OutCents: 43990}, debtPlan, 0, 0, Starter{})
	if plan.TargetPaymentCents != 261600 {
		test.Fatalf("pagamento = %d; esperado saldo 240000 + juros 21600", plan.TargetPaymentCents)
	}
	if !plan.TargetPayable || plan.TargetMonths != 1 || plan.TargetInterest != 21600 {
		test.Fatalf("simulação inesperada: %+v", plan)
	}
}

func TestPendingRecurringExpensesRespeitaEstadoERegistro(test *testing.T) {
	base := domain.Recurring{Meta: domain.Meta{ID: "fixa"}, Kind: domain.KindSaida, AmountCents: 9000, Day: 5, Start: "2026-01"}
	for _, scenario := range []struct {
		name string
		edit func(*domain.Ledger)
		want int64
	}{
		{"pendente", func(book *domain.Ledger) {}, 9000},
		{"pausada", func(book *domain.Ledger) { book.Recurring[0].Paused = true }, 0},
		{"futura", func(book *domain.Ledger) { book.Recurring[0].Start = "2026-11" }, 0},
		{"encerrada", func(book *domain.Ledger) { book.Recurring[0].End = "2026-09" }, 0},
		{"apagada", func(book *domain.Ledger) { book.Recurring[0].Deleted = true }, 0},
		{"renda", func(book *domain.Ledger) { book.Recurring[0].Kind = domain.KindEntrada }, 0},
		{"lançada", func(book *domain.Ledger) {
			book.Transactions = []domain.Transaction{{Meta: domain.Meta{ID: domain.RecurringTxID("fixa", oct)}}}
		}, 0},
		{"lançamento apagado", func(book *domain.Ledger) {
			book.Transactions = []domain.Transaction{{Meta: domain.Meta{ID: domain.RecurringTxID("fixa", oct), Deleted: true}}}
		}, 0},
	} {
		test.Run(scenario.name, func(test *testing.T) {
			book := domain.Ledger{Recurring: []domain.Recurring{base}}
			scenario.edit(&book)
			if got := PendingRecurringExpenses(book, oct); got != scenario.want {
				test.Fatalf("reserva = %d; esperado %d", got, scenario.want)
			}
		})
	}
}

func TestPlanMonthNaoRepeteMinimoPago(test *testing.T) {
	debtPlan := PlanDebts([]domain.Debt{{Name: "Empréstimo", BalanceCents: 240000, MonthlyRateBP: 900, MinPaymentCents: 30000}})
	summary := Summary{InCents: 100000, OutCents: 60000,
		Categories: []CategoryLine{{Name: domain.DebtPaymentCategory, SpentCents: 30000}}}
	plan := PlanMonth(summary, debtPlan, 0, 0, Starter{})
	if plan.TargetPaymentCents != 40000 {
		test.Fatalf("pagamento = %d; só há 40000 disponíveis e o mínimo já foi lançado", plan.TargetPaymentCents)
	}
}

func TestPlanMonthReservaMinimosSemAtribuirPagamentoAgregado(test *testing.T) {
	debts := PlanDebts([]domain.Debt{
		{Name: "Prioridade", BalanceCents: 240000, MonthlyRateBP: 900, MinPaymentCents: 30000},
		{Name: "Outra", BalanceCents: 100000, MonthlyRateBP: 200, MinPaymentCents: 20000},
	})
	summary := Summary{InCents: 200000, OutCents: 30000,
		Categories: []CategoryLine{{Name: domain.DebtPaymentCategory, SpentCents: 30000}}}
	plan := PlanMonth(summary, debts, 0, 0, Starter{})
	if plan.PendingMinCents != 20000 || plan.TargetBudgetCents != 150000 {
		test.Fatalf("pagamento agregado não identifica a dívida; preserve os mínimos restantes: %+v", plan)
	}
}

func TestPlanMonthNaoReservaMinimoAcimaDoDevidoSimulado(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Pequena", BalanceCents: 10000, MonthlyRateBP: 1000, MinPaymentCents: 50000}})
	plan := PlanMonth(Summary{InCents: 20000}, debts, 0, 0, Starter{})
	if plan.PendingMinCents != 11000 || plan.FreeCents != 9000 || plan.TargetPaymentCents != 11000 {
		test.Fatalf("mínimo ou pagamento acima do saldo com juros simulados: %+v", plan)
	}
}

func TestPlanMonthIgnoraMinimoDeSaldoZerado(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Quitada", BalanceCents: 0, MonthlyRateBP: 1000, MinPaymentCents: 50000}})
	plan := PlanMonth(Summary{InCents: 20000}, debts, 0, 0, Starter{})
	if plan.PendingMinCents != 0 || plan.FreeCents != 20000 || plan.Target != nil {
		test.Fatalf("saldo zerado não gera mínimo pendente: %+v", plan)
	}
}

func TestPlanMonthNaoExcedeCaixaNemDevidoSimulado(test *testing.T) {
	debts := PlanDebts([]domain.Debt{
		{Name: "Prioridade", BalanceCents: 240000, MonthlyRateBP: 900, MinPaymentCents: 30000},
		{Name: "Outra", BalanceCents: 100000, MonthlyRateBP: 200, MinPaymentCents: 20000},
	})
	for _, income := range []int64{0, 10000, 240000, 400000} {
		for _, paid := range []int64{0, 15000, 50000, 60000} {
			for _, fixed := range []int64{0, 9000, 400000} {
				summary := Summary{InCents: income, OutCents: paid,
					Categories: []CategoryLine{{Name: domain.DebtPaymentCategory, SpentCents: paid}}}
				plan := PlanMonth(summary, debts, fixed, 0, Starter{})
				if plan.TargetBudgetCents > max(income-paid-fixed, 0) || plan.TargetPaymentCents > 261600 || plan.TargetPaymentCents < 0 {
					test.Fatalf("excedeu caixa ou saldo com juros; renda=%d pago=%d fixos=%d: %+v", income, paid, fixed, plan)
				}
				if paid > 0 && plan.TargetBudgetCents > max(plan.FreeCents, 0) {
					test.Fatalf("redistribuiu mínimo sem identificar o pagamento: %+v", plan)
				}
			}
		}
	}
}

// No dia 22, o que costuma ser gasto até o fim do mês fica reservado antes do extra
// para a dívida: sem isso, o plano mandava toda a sobra e não sobrava nada para o
// mercado da semana (revisão do corpus, 26/11/2026).
func TestPlanMonthReservaGastosDoRestoDoMes(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Meta: domain.Meta{ID: "emp", UpdatedAt: 1}, Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 900, MinPaymentCents: 30000}})
	plan := PlanMonth(Summary{InCents: 385000, OutCents: 50000}, debts, 9000, 120000, Starter{}) // sobra de R$ 3.350,00, parcela ainda não paga
	if plan.PendingVariableCents != 120000 || plan.FreeCents != 335000-9000-30000-120000 {
		test.Fatalf("plano = %+v", plan)
	}
	if plan.TargetBudgetCents != plan.FreeCents+30000 || plan.TargetPaymentCents != plan.TargetBudgetCents {
		test.Errorf("orçamento %d, pagamento %d", plan.TargetBudgetCents, plan.TargetPaymentCents)
	}
}

// A ordem do dinheiro é a que o Consultor já ensina (knowledge.go): dívida de juros muito altos
// (rotativo, cheque especial) primeiro; para as outras, a reserva inicial de 1 mês de gastos
// antes do extra; investir só depois. Antes, o plano mandava toda a sobra para a dívida de maior
// juros, mesmo sem nenhuma reserva, e contradizia o "quanto posso gastar", que já separa o
// investimento planejado.
func TestPlanMonthReservaInicialVemAntesDoExtraEmDividaMenosCara(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 30000}})
	// Sobra de R$ 3.350,00, menos R$ 90,00 de fixos e a parcela de R$ 300,00 ainda não paga: livre R$ 2.960,00.
	summary := Summary{InCents: 385000, OutCents: 50000}
	plan := PlanMonth(summary, debts, 9000, 0, Starter{TargetCents: 280000, SavedCents: 100000})
	if plan.FreeCents != 296000 {
		test.Fatalf("sobra livre = %d; esperado 296000", plan.FreeCents)
	}
	if plan.ReserveStepCents != 180000 || plan.ExtraCents != 116000 || plan.TargetFirst {
		test.Fatalf("faltam R$ 1.800,00 para 1 mês de gastos: reserva %d, extra %d, dívida primeiro %v", plan.ReserveStepCents, plan.ExtraCents, plan.TargetFirst)
	}
	if plan.TargetBudgetCents != 116000+30000 || plan.TargetPaymentCents != plan.TargetBudgetCents {
		test.Errorf("a dívida recebe o extra mais o mínimo: orçamento %d, pagamento %d", plan.TargetBudgetCents, plan.TargetPaymentCents)
	}
}

func TestPlanMonthJurosMuitoAltosVemAntesDaReservaInicial(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Cartão", BalanceCents: 300000, MonthlyRateBP: 1450, MinPaymentCents: 48000}})
	summary := Summary{InCents: 385000, OutCents: 50000}
	plan := PlanMonth(summary, debts, 9000, 0, Starter{TargetCents: 280000})
	if plan.ReserveStepCents != 0 || !plan.TargetFirst || plan.ExtraCents != plan.FreeCents {
		test.Fatalf("rotativo vem antes da reserva: %+v", plan)
	}
	if plan.TargetBudgetCents != plan.FreeCents+48000 {
		test.Errorf("orçamento = %d; toda a sobra mais o mínimo, como antes", plan.TargetBudgetCents)
	}
}

func TestPlanMonthSobraPequenaVaTodaParaAReservaInicial(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 30000}})
	summary := Summary{InCents: 100000, OutCents: 60000} // sobra de R$ 400,00, parcela de R$ 300,00: livre R$ 100,00
	plan := PlanMonth(summary, debts, 0, 0, Starter{TargetCents: 280000})
	if plan.FreeCents != 10000 || plan.ReserveStepCents != 10000 || plan.ExtraCents != 0 {
		test.Fatalf("toda a sobra vai para a reserva: %+v", plan)
	}
	if plan.TargetBudgetCents != 0 || plan.TargetPaymentCents != 0 || plan.TargetPayable {
		test.Errorf("sem extra, não há simulação de quitação: %+v", plan)
	}
}

func TestPlanMonthSemReservaParaFormarMantemOPlanoDeAntes(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 400, MinPaymentCents: 30000}})
	summary := Summary{InCents: 385000, OutCents: 50000}
	before := PlanMonth(summary, debts, 9000, 0, Starter{})
	for name, starter := range map[string]Starter{
		"sem meses fechados para medir": {},
		"reserva já formada":            {TargetCents: 280000, SavedCents: 280000},
		"reserva acima de 1 mês":        {TargetCents: 280000, SavedCents: 900000},
	} {
		plan := PlanMonth(summary, debts, 9000, 0, starter)
		if plan.ReserveStepCents != 0 || plan.TargetBudgetCents != before.TargetBudgetCents || plan.TargetPaymentCents != before.TargetPaymentCents || plan.TargetFirst {
			test.Errorf("%s: plano mudou: %+v (antes %+v)", name, plan, before)
		}
	}
}

func TestPlanMonthMostraQuantoDoInvestimentoPlanejadoAindaFalta(test *testing.T) {
	debts := PlanDebts([]domain.Debt{{Name: "Cartão", BalanceCents: 300000, MonthlyRateBP: 1450, MinPaymentCents: 48000}})
	summary := Summary{InCents: 450000, OutCents: 50000, Buckets: []BucketLine{
		{Bucket: domain.BucketInvestimentos, Pct: 20, PlannedCents: 90000, SpentCents: 30000},
	}}
	if plan := PlanMonth(summary, debts, 0, 0, Starter{}); plan.InvestRemainingCents != 60000 {
		test.Errorf("faltam R$ 600,00 do investimento planejado (R$ 900,00 menos R$ 300,00 já investidos): %+v", plan)
	}
	summary.Buckets[0].SpentCents = 120000 // investiu mais do que o planejado
	if plan := PlanMonth(summary, debts, 0, 0, Starter{}); plan.InvestRemainingCents != 0 {
		test.Errorf("já investiu o planejado: %+v", plan)
	}
}

func TestStarterReserveSomaSoAsMetasDeReserva(test *testing.T) {
	goal := func(name string, progress int64) GoalView {
		return GoalView{Goal: domain.Goal{Name: name}, ProgressCents: progress}
	}
	got := StarterReserve(EmergencyFund{AvgMonthlyOutCents: 280000}, []GoalView{
		goal("Reserva de emergência", 150000), goal("Fundo de emergência", 20000), goal("Reserva", 3000),
		goal("Reserva do carro", 5000), goal("Viagem", 90000),
		// "Reserva inicial" é o nome que o próprio plano usa; "colchão" sozinho pode ser o de dormir.
		goal("Reserva inicial", 400), goal(" Colchão financeiro", 50), goal("Colchao de seguranca", 7), goal("Colchão novo", 80000),
	})
	if got.TargetCents != 280000 || got.SavedCents != 173457 {
		test.Fatalf("reserva inicial = %+v; esperado meta 280000 e guardado 173457 (só as metas de emergência)", got)
	}
}

// O limite é "7% ao mês ou mais": 700 pontos-base já é juros muito altos.
func TestPlanMonthLimiteDeJurosMuitoAltos(test *testing.T) {
	for _, scenario := range []struct {
		rateBP    int
		wantFirst bool
	}{{0, false}, {400, false}, {699, false}, {700, true}, {1450, true}} {
		debts := PlanDebts([]domain.Debt{{Name: "Dívida", BalanceCents: 600000, MonthlyRateBP: scenario.rateBP, MinPaymentCents: 30000}})
		plan := PlanMonth(Summary{InCents: 385000, OutCents: 50000}, debts, 0, 0, Starter{TargetCents: 280000})
		if plan.TargetFirst != scenario.wantFirst || (plan.ReserveStepCents == 0) != scenario.wantFirst {
			test.Errorf("taxa %d: dívida primeiro = %v, passo da reserva = %d; esperado dívida primeiro = %v", scenario.rateBP, plan.TargetFirst, plan.ReserveStepCents, scenario.wantFirst)
		}
	}
}

// Sem dívida, não há extra para repartir: a reserva inicial não vira passo do plano.
func TestPlanMonthSemDividaNaoTemPassoDeReserva(test *testing.T) {
	plan := PlanMonth(Summary{InCents: 385000, OutCents: 50000}, DebtPlan{}, 0, 0, Starter{TargetCents: 280000})
	if plan.Target != nil || plan.ReserveStepCents != 0 || plan.TargetFirst || plan.TargetBudgetCents != 0 {
		test.Errorf("sem dívida: %+v", plan)
	}
}
