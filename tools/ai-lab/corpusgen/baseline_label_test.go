package main

import (
	"strings"
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/finance"
	"github.com/alexandreserra1/finan_rich/internal/money"
)

func TestAlvosDeDividaExplicamOrcamentoConstanteDaBase(t *testing.T) {
	count := 0
	for _, sample := range scenarios() {
		if sample.kind != "simulacao-divida" {
			continue
		}
		record, _, err := capture(sample)
		if err != nil {
			t.Fatal(err)
		}
		answer := record.Messages[len(record.Messages)-1]["content"].(string)
		var minimum int64
		for _, debt := range record.Ledger.ActiveDebts() {
			minimum += debt.MinPaymentCents
		}
		if strings.Contains(answer, "a menos que só o mínimo") || !strings.Contains(answer, "sem extra") || !strings.Contains(answer, "parcela da dívida quitada passa para a próxima") || !strings.Contains(answer, "mantendo "+money.Format(minimum)+" por mês até o fim") {
			t.Errorf("%s não explica a base com redistribuição: %s", sample.id, answer)
		}
		count++
	}
	if count != 5 {
		t.Fatalf("%d simulações verificadas, esperadas cinco", count)
	}
}

func TestBaseRedistribuidaNaoEquivaleAosMinimosIndependentes(t *testing.T) {
	debts := fixture(0).ActiveDebts()
	base := finance.PayoffSchedule(debts, 0, true)
	minimumOnly := finance.MinimumOnly(debts)
	extra := finance.PayoffSchedule(debts, 45000, true)
	if !base.OK || base.Months != 12 || base.InterestCents != 249471 {
		t.Fatalf("base com redistribuição: %+v", base)
	}
	if !minimumOnly.OK || minimumOnly.Months != 15 || minimumOnly.InterestCents != 273320 {
		t.Fatalf("mínimos independentes: %+v", minimumOnly)
	}
	if !extra.OK || extra.Months != 6 || extra.InterestCents != 110473 {
		t.Fatalf("plano extra: %+v", extra)
	}
}
