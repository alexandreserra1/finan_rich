package finance

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// A conta escolhida na recorrência vale em todos os meses: sem ela, o salário não entra no saldo
// e o aviso de fatura diz que falta dinheiro sem faltar.
func TestRecorrenciaGuardaAConta(t *testing.T) {
	var r domain.Recurring
	if err := json.Unmarshal([]byte(`{"id":"r1","kind":"entrada","description":"Salário","amountCents":500000,"categoryId":"padrao-salario","day":5,"start":"2026-12","accountId":"c1"}`), &r); err != nil {
		t.Fatal(err)
	}
	l := domain.Ledger{
		Accounts:  []domain.Account{{Meta: domain.Meta{ID: "c1"}, Name: "Banco", Kind: domain.AccountCorrente}},
		Recurring: []domain.Recurring{r},
	}
	today := time.Date(2027, 1, 6, 0, 0, 0, 0, time.UTC)
	l.Transactions = RecurringDue(l, today)
	if got := Accounts(l, today).AccountsCents; len(l.Transactions) != 2 || got != 1000000 {
		t.Fatalf("dois salários deveriam entrar na conta: %d lançamentos, saldo %d", len(l.Transactions), got)
	}
}
