package advisor

import (
	"strings"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

func TestSnapshotSeparaOrcamentoDaQuitacao(test *testing.T) {
	book := domain.Ledger{
		Categories: domain.DefaultCategories(1),
		Transactions: []domain.Transaction{
			{Kind: domain.KindEntrada, AmountCents: 360000, CategoryID: "padrao-salario", Date: "2026-10-05"},
			{Kind: domain.KindSaida, AmountCents: 43990, CategoryID: "padrao-mercado", Date: "2026-10-08"},
		},
		Debts: []domain.Debt{{Name: "Empréstimo", BalanceCents: 240000, MonthlyRateBP: 900, MinPaymentCents: 30000}},
		Recurring: []domain.Recurring{{Meta: domain.Meta{ID: "fixa"}, Kind: domain.KindSaida,
			Description: "Internet", AmountCents: 9000, Day: 5, Start: "2026-01"}},
	}
	facts := BuildFacts(book, time.Date(2026, 10, 22, 12, 0, 0, 0, time.UTC))
	if facts.Plan.FreeCents != 277010 || facts.Plan.TargetPaymentCents != 261600 {
		test.Fatalf("plano não reservou fixos ou excedeu a quitação estimada: %+v", facts.Plan)
	}
	snapshot := Snapshot(facts)
	if strings.Contains(snapshot, "mandar toda a sobra livre") || !strings.Contains(snapshot, "não é o valor de quitação") {
		test.Fatal("contexto não distingue orçamento de quitação:", snapshot)
	}
}

func TestSimulacoesExplicamHipoteses(test *testing.T) {
	tools := NewTools(teamLedger(), teamDay, nil)
	debt := tools.Run(call("simular_dividas", `{"valor_extra":"200"}`))
	for _, required := range []string{"taxas constantes", "próximo mês", "limites legais"} {
		if !strings.Contains(debt, required) {
			test.Error("simulação da dívida sem hipótese:", required)
		}
	}
	goal := tools.Run(call("simular_meta", `{"meta":"Viagem","valor_mes":"350"}`))
	if !strings.Contains(goal, "a partir deste mês") || !strings.Contains(goal, "março de 2028 (18 aportes)") {
		test.Fatal("meta não explica quando começa:", goal)
	}
	if strings.Contains(knowledgeFor("Como quitar minha dívida?"), "cresce para sempre") {
		test.Fatal("conhecimento contém previsão absoluta de crescimento")
	}
}

// A resposta sem IA mostra a simulação para a pessoa: a conta vem primeiro e a
// ressalva, curta, no fim (revisão do #52).
func TestPlanoDasDividasComecaPelaConta(test *testing.T) {
	q := offlineQ("otavio", "Quanto adianta pagar R$ 200 a mais por mês?")
	got := appAnswer(q)
	if !strings.HasPrefix(got, "**Plano das dívidas**\n\n- Ordem (") || !strings.HasSuffix(got, "Para quitar, confirme o valor com o credor.") {
		test.Errorf("plano das dívidas:\n%s", got)
	}
}

// Com histórico, o plano reserva o que os meses anteriores gastaram depois de hoje antes
// do extra para a dívida (revisão do corpus, 26/11/2026: o pagamento levava 100% da sobra).
func TestPlanoReservaGastosDoRestoDoMes(test *testing.T) {
	m := func(id string) domain.Meta { return domain.Meta{ID: id, UpdatedAt: 1} }
	l := domain.Ledger{
		Categories: []domain.Category{{Meta: m("sal"), Name: "Salário", Bucket: domain.BucketRenda}, {Meta: m("mer"), Name: "Mercado", Bucket: domain.BucketNecessidades}},
		Debts:      []domain.Debt{{Meta: m("emp"), Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: 900, MinPaymentCents: 30000}},
	}
	tx := func(id, kind string, cents int64, cat, date string) {
		l.Transactions = append(l.Transactions, domain.Transaction{Meta: m(id), Kind: kind, Description: id, AmountCents: cents, CategoryID: cat, Date: date})
	}
	tx("sal-set", domain.KindEntrada, 385000, "sal", "2026-09-05")
	tx("mer-set-1", domain.KindSaida, 40000, "mer", "2026-09-08")
	tx("mer-set-2", domain.KindSaida, 60000, "mer", "2026-09-27") // depois do dia 22: o resto do mês costuma ter R$ 600
	tx("sal-out", domain.KindEntrada, 385000, "sal", "2026-10-05")
	tx("mer-out-1", domain.KindSaida, 40000, "mer", "2026-10-08")
	got := Snapshot(BuildFacts(l, time.Date(2026, 10, 22, 12, 0, 0, 0, time.UTC)))
	for _, want := range []string{
		"- Gastos do dia a dia que ainda devem vir até o fim do mês (pelos meses anteriores): R$ 600,00",
		"- Sobra livre depois dos fixos, das parcelas mínimas e dos gastos que ainda vêm: R$ 3.450,00 - R$ 0,00 - R$ 300,00 - R$ 600,00 = R$ 2.550,00",
	} {
		if !strings.Contains(got, want) {
			test.Errorf("sem %q:\n%s", want, got)
		}
	}
}

// reservaLedger monta um mês fechado (setembro: renda de R$ 4.500,00 e gastos de R$ 2.800,00, a
// reserva inicial de 1 mês) e outubro até o dia 22, com uma dívida da taxa pedida e a reserva
// de emergência guardada na meta (0 = sem meta).
func reservaLedger(rateBP int, spentOutubro, reservaGuardada int64) domain.Ledger {
	m := func(id string) domain.Meta { return domain.Meta{ID: id, UpdatedAt: 1} }
	l := domain.Ledger{
		Categories: []domain.Category{{Meta: m("sal"), Name: "Salário", Bucket: domain.BucketRenda}, {Meta: m("mer"), Name: "Mercado", Bucket: domain.BucketNecessidades}},
		Debts:      []domain.Debt{{Meta: m("emp"), Name: "Empréstimo", BalanceCents: 600000, MonthlyRateBP: rateBP, MinPaymentCents: 30000}},
	}
	tx := func(id, kind string, cents int64, cat, date string) {
		l.Transactions = append(l.Transactions, domain.Transaction{Meta: m(id), Kind: kind, Description: id, AmountCents: cents, CategoryID: cat, Date: date})
	}
	tx("sal-set", domain.KindEntrada, 450000, "sal", "2026-09-05")
	tx("mer-set", domain.KindSaida, 280000, "mer", "2026-09-08")
	tx("sal-out", domain.KindEntrada, 450000, "sal", "2026-10-05")
	tx("mer-out", domain.KindSaida, spentOutubro, "mer", "2026-10-08")
	if reservaGuardada > 0 {
		l.Goals = []domain.Goal{{Meta: m("res"), Name: "Reserva de emergência", TargetCents: 840000, SavedCents: reservaGuardada, StartDate: "2026-01-01"}}
	}
	return l
}

var reservaDia = time.Date(2026, 10, 22, 12, 0, 0, 0, time.UTC)

// Dívida menos cara e nenhuma reserva: a reserva inicial vem antes do extra, e o retrato diz a ordem.
func TestRetratoPoeReservaInicialAntesDoExtraEmDividaMenosCara(test *testing.T) {
	got := Snapshot(BuildFacts(reservaLedger(400, 40000, 0), reservaDia))
	for _, want := range []string{
		"- Reserva inicial (1 mês de gastos): meta R$ 2.800,00; guardado nas metas de reserva: R$ 0,00; faltam R$ 2.800,00. Ela vem antes do extra na dívida Empréstimo, que cobra 4,00% ao mês (abaixo dos juros muito altos do rotativo e do cheque especial)",
		"- O app só enxerga a reserva registrada nas metas: se a pessoa já tem dinheiro guardado fora do app, vale perguntar e sugerir registrar na meta Reserva de emergência",
		"- Ordem deste mês: R$ 2.800,00 para a reserva inicial e R$ 1.000,00 de extra para a dívida Empréstimo",
		"Orçamento máximo para a prioridade Empréstimo: R$ 1.300,00",
		"- Até R$ 900,00 desta sobra era o que a divisão do salário reservava para investir. Com dívida, esse dinheiro serve primeiro para a reserva inicial e para quitar a dívida; investir vem depois",
	} {
		if !strings.Contains(got, want) {
			test.Errorf("retrato sem a linha:\n%s\n\n%s", want, got)
		}
	}
}

// Rotativo e cheque especial (juros muito altos) vêm antes da reserva inicial, como no resto do app.
func TestRetratoDeixaDividaDeJurosMuitoAltosAntesDaReserva(test *testing.T) {
	got := Snapshot(BuildFacts(reservaLedger(1450, 40000, 0), reservaDia))
	for _, want := range []string{
		"- A dívida Empréstimo cobra 14,50% ao mês: juros muito altos, como o rotativo e o cheque especial. Ela vem antes da reserva inicial (1 mês de gastos, R$ 2.800,00; guardado nas metas de reserva: R$ 0,00). Depois de quitar as dívidas de juros muito altos, junte a reserva inicial, quite as outras dívidas caras e só então complete a reserva e invista",
		"Orçamento máximo para a prioridade Empréstimo: R$ 4.100,00",
		"Com dívida, esse dinheiro serve primeiro para quitar a dívida; investir vem depois",
	} {
		if !strings.Contains(got, want) {
			test.Errorf("retrato sem a linha:\n%s\n\n%s", want, got)
		}
	}
	if strings.Contains(got, "- Ordem deste mês:") {
		test.Error("com juros muito altos não há passo de reserva:", got)
	}
}

// A seção da reserva de emergência não pode ensinar outra ordem: com juros muito altos, a dívida vem
// antes de qualquer reserva.
func TestRetratoNaoMandaJuntarReservaAntesDosJurosMuitoAltos(test *testing.T) {
	l := reservaLedger(900, 40000, 0)
	l.Debts = append(l.Debts, domain.Debt{Meta: domain.Meta{ID: "chq", UpdatedAt: 1}, Name: "Cheque especial", BalanceCents: 100000, MonthlyRateBP: 700, MinPaymentCents: 10000})
	got := Snapshot(BuildFacts(l, reservaDia))
	for _, proibida := range []string{"juntar só uma reserva pequena e quitar", "Depois de quitá-la"} {
		if strings.Contains(got, proibida) {
			test.Errorf("retrato ainda diz %q:\n%s", proibida, got)
		}
	}
	if want := "- Com dívida, a ordem é: dívidas de juros muito altos, reserva inicial de 1 mês de gastos, outras dívidas caras e só então a reserva completa (veja o Plano do mês)"; !strings.Contains(got, want) {
		test.Errorf("retrato sem a ordem:\n%s", got)
	}
}

func TestRetratoComReservaInicialFormadaNaoMandaFormarDeNovo(test *testing.T) {
	got := Snapshot(BuildFacts(reservaLedger(400, 40000, 300000), reservaDia))
	if !strings.Contains(got, "- Reserva inicial (1 mês de gastos, R$ 2.800,00): já formada pelas metas de reserva") {
		test.Errorf("reserva formada não aparece:\n%s", got)
	}
	for _, not := range []string{"- Ordem deste mês:", "Reserva inicial (1 mês de gastos): meta", "Ela vem antes do extra", "O app só enxerga a reserva"} {
		if strings.Contains(got, not) {
			test.Errorf("com a reserva formada, o retrato não deve conter %q:\n%s", not, got)
		}
	}
	if !strings.Contains(got, "Orçamento máximo para a prioridade Empréstimo: R$ 4.100,00") {
		test.Errorf("sem passo de reserva, todo o extra vai para a dívida:\n%s", got)
	}
}

// Sobra menor que o que falta da reserva: tudo vai para ela e a dívida segue no mínimo,
// sem inventar uma simulação de quitação com R$ 0 de extra.
func TestRetratoSobraPequenaVaTodaParaAReservaInicial(test *testing.T) {
	got := Snapshot(BuildFacts(reservaLedger(400, 415000, 0), reservaDia)) // sobra de R$ 350,00, menos o mínimo de R$ 300,00: R$ 50,00
	if !strings.Contains(got, "- Ordem deste mês: toda a sobra (R$ 50,00) vai para a reserva inicial; a dívida segue só no pagamento mínimo") {
		test.Errorf("sem a ordem do mês:\n%s", got)
	}
	// O investimento planejado (R$ 900,00) é maior que a sobra: o retrato não promete mais do que existe.
	if !strings.Contains(got, "- Até R$ 50,00 desta sobra era o que a divisão do salário reservava para investir.") {
		test.Errorf("o investimento citado passa da sobra:\n%s", got)
	}
	for _, not := range []string{"Orçamento máximo para a prioridade", "não foi encontrada quitação"} {
		if strings.Contains(got, not) {
			test.Errorf("sem extra, o retrato não deve conter %q:\n%s", not, got)
		}
	}
}

// Sem nenhum mês fechado não há como medir "1 mês de gastos": o retrato não fala da reserva
// inicial e o plano é o de antes (toda a sobra para a dívida).
func TestRetratoSemMesFechadoNaoFalaDaReservaInicial(test *testing.T) {
	l := reservaLedger(400, 40000, 0)
	var onlyOctober []domain.Transaction
	for _, t := range l.Transactions {
		if strings.HasPrefix(t.Date, "2026-10") {
			onlyOctober = append(onlyOctober, t)
		}
	}
	l.Transactions = onlyOctober
	got := Snapshot(BuildFacts(l, reservaDia))
	for _, not := range []string{"Reserva inicial", "- Ordem deste mês:", "Ela vem antes", "O app só enxerga a reserva"} {
		if strings.Contains(got, not) {
			test.Errorf("sem mês fechado, o retrato não deve conter %q:\n%s", not, got)
		}
	}
	if !strings.Contains(got, "Orçamento máximo para a prioridade Empréstimo: R$ 4.100,00") {
		test.Errorf("sem passo de reserva, toda a sobra vai para a dívida:\n%s", got)
	}
}
