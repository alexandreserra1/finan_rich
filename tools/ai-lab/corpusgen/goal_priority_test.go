package main

import (
	"strings"
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/advisor"
	"github.com/alexandreserra1/finan_rich/internal/finance"
	"github.com/alexandreserra1/finan_rich/internal/llm"
)

func TestSimulacaoDeMetaRespeitaDividaDeJurosMuitoAltos(t *testing.T) {
	count := 0
	for _, sample := range scenarios() {
		if sample.kind != "simulacao-meta" {
			continue
		}
		plan := advisor.BuildFacts(scenarioLedger(sample), profileToday(sample.profile)).Plan
		if !plan.TargetFirst {
			t.Fatalf("%s não possui a dívida de juros muito altos do controle", sample.id)
		}
		answer := finalAnswer(sample, llm.Request{}, nil)
		if strings.Contains(answer, "proteja uma reserva inicial pequena e avalie a quitação") || !strings.Contains(answer, "dívidas de juros muito altos antes de formar a reserva inicial") {
			t.Errorf("%s contradiz a ordem do plano: %s", sample.id, answer)
		}
		count++
	}
	if count != 9 {
		t.Fatalf("%d alvos de meta verificados, esperados nove", count)
	}
}

func TestOrientacaoDeMetaDistingueReservaInicialPendenteEFormada(t *testing.T) {
	for _, test := range []struct {
		name string
		plan finance.MonthPlan
		want string
	}{
		{"sem histórico", finance.MonthPlan{}, "não tem gastos de meses fechados"},
		{"reserva pendente", finance.MonthPlan{StarterCents: 200000, StarterSavedCents: 20000}, "reserva inicial antes do extra"},
		{"reserva formada", finance.MonthPlan{StarterCents: 200000, StarterSavedCents: 200000}, "reserva inicial já está coberta"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if answer := goalPriorityAnswer(test.plan); !strings.Contains(answer, test.want) || !strings.Contains(answer, "nenhum aporte foi registrado") {
				t.Fatalf("orientação incompatível com o plano: %s", answer)
			}
		})
	}
}
