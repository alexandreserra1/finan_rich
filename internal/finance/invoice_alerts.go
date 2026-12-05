package finance

import (
	"fmt"
	"slices"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/money"
)

// invoiceWarnDays: com quantos dias de antecedência a fatura vira aviso. Dá tempo de separar o
// dinheiro ou negociar antes de cair no rotativo.
const invoiceWarnDays = 5

// invoiceAlerts avisa das faturas que vencem logo, dizendo se o saldo registrado dá para pagar
// inteira, e das que venceram sem o pagamento completo registrado.
// shortcut: compara só com as faturas, não com parcelas e contas fixas do mesmo período; usar a
// PaydayForecast aqui se o aviso e a previsão do Início discordarem na prática.
func invoiceAlerts(l domain.Ledger, day time.Time) []Alert {
	accounts := Accounts(l, day)
	txs, transfers := l.ActiveTransactions(), l.ActiveTransfers()
	hasMoneyAccount := slices.ContainsFunc(accounts.Accounts, func(a AccountView) bool { return a.Kind != domain.AccountCartao })
	type pending struct {
		card  domain.Account
		due   time.Time
		cents int64
	}
	var soon []pending
	var out []Alert
	brl := money.Format
	for _, a := range accounts.Accounts {
		if a.Kind != domain.AccountCartao || a.Current == nil {
			continue
		}
		current := domain.ParseMonth(a.Current.Month)
		if last := invoice(a.Account, txs, transfers, current.Prev(), day); last.TotalCents > last.PaidCents {
			if due, err := time.Parse(domain.DateLayout, last.DueDate); err == nil && due.Before(day) {
				out = append(out, alert("invoice-late", a.ID+":"+last.DueDate, "warn", "Fatura "+a.Name+" de "+due.Format("02/01")+" sem pagamento completo",
					"Falta registrar "+brl(last.TotalCents-last.PaidCents)+". Se já pagou, registre a transferência em Contas e cartões.", "/contas", "O que vence esta semana?"))
			}
		}
		due, err := time.Parse(domain.DateLayout, a.Current.DueDate)
		if left := a.Current.TotalCents - a.Current.PaidCents; err == nil && left > 0 && !due.After(day.AddDate(0, 0, invoiceWarnDays)) {
			soon = append(soon, pending{a.Account, due, left})
		}
	}
	slices.SortStableFunc(soon, func(x, y pending) int { return x.due.Compare(y.due) })
	var needed int64
	for _, p := range soon {
		needed += p.cents
		days := int(p.due.Sub(day).Hours() / 24)
		title := fmt.Sprintf("Fatura %s vence em %d dia%s (dia %d)", p.card.Name, days, plural(days), p.due.Day())
		level, suffix := "warn", ""
		if days == 0 {
			title, level, suffix = "Fatura "+p.card.Name+" vence hoje", "danger", ":danger"
		}
		text := "Falta pagar " + brl(p.cents) + ". "
		switch {
		case !hasMoneyAccount:
			text += "Cadastre a conta e o saldo para a Rich dizer se dá para pagar inteira."
		case accounts.AccountsCents >= needed:
			text += "O saldo registrado nas contas (" + brl(accounts.AccountsCents) + ") cobre: pague inteira e confira se sobra para o resto."
		default:
			level, suffix = "danger", ":danger"
			text += "Contando as faturas até esse dia, faltam " + brl(needed-max(accounts.AccountsCents, 0)) +
				" no saldo registrado. Pagar só uma parte leva o resto ao rotativo, dos juros mais caros: compare antes com o parcelamento no banco."
		}
		out = append(out, alert("invoice-due", p.card.ID+":"+p.due.Format(time.DateOnly)+suffix, level, title, text, "/contas", "O que vence esta semana?"))
	}
	return out
}
