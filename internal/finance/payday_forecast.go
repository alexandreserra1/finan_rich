package finance

import (
	"cmp"
	"fmt"
	"slices"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/money"
)

type PaydayEvent struct {
	Date         string `json:"date"`
	Name         string `json:"name"`
	Cents        int64  `json:"cents"` // negativo sai, positivo entra
	BalanceCents int64  `json:"balanceCents"`
	Link         string `json:"link"`
}

// PaydayView responde "vai dar até o próximo salário?": o saldo das contas hoje e, dia a dia, o
// que está registrado para entrar e sair antes dele.
type PaydayView struct {
	Available   bool          `json:"available"`
	Reason      string        `json:"reason"`
	Link        string        `json:"link"`   // onde resolver o que falta
	Action      string        `json:"action"` // texto do link
	Payday      string        `json:"payday"`
	Days        int           `json:"days"`
	StartCents  int64         `json:"startCents"`
	Events      []PaydayEvent `json:"events"`
	LowestCents int64         `json:"lowestCents"`
	LowestDate  string        `json:"lowestDate"`
	ShortDate   string        `json:"shortDate"` // primeiro dia em que falta dinheiro
	PerDayCents int64         `json:"perDayCents"`
	Headline    string        `json:"headline"`
	Warnings    []string      `json:"warnings"`
}

// PaydayForecast considera só o que está registrado: o gasto do dia a dia não entra, e é dele que
// fala o valor por dia.
// shortcut: ignora transferências futuras; incluir se a tela passar a agendar transferências.
func PaydayForecast(l domain.Ledger, today time.Time) PaydayView {
	today = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	todayKey := today.Format(domain.DateLayout)
	v := PaydayView{Events: []PaydayEvent{}, Warnings: []string{}}
	accounts := Accounts(l, today)
	kinds := map[string]string{}
	for _, a := range accounts.Accounts {
		kinds[a.ID] = a.Kind
	}
	if !slices.ContainsFunc(accounts.Accounts, func(a AccountView) bool { return a.Kind != domain.AccountCartao }) {
		v.Reason, v.Link, v.Action = "Cadastre sua conta e o saldo para a Rich fazer a previsão.", "/contas", "Cadastrar a conta"
		return v
	}
	exists := map[string]bool{}
	for _, t := range l.Transactions {
		exists[t.ID] = true
	}
	runs := func(r domain.Recurring, m domain.Month) bool {
		return !r.Paused && r.Start <= m.Key() && (r.End == "" || m.Key() <= r.End) && !exists[domain.RecurringTxID(r.ID, m)]
	}
	current := domain.NewMonth(today.Year(), today.Month())
	// O salário é a maior entrada recorrente; a próxima data é a primeira depois de hoje.
	var salary int64
	var payday time.Time
	for _, r := range l.ActiveRecurring() {
		if r.Kind != domain.KindEntrada || r.AmountCents < salary {
			continue
		}
		for i, m := 0, current; i < 13; i, m = i+1, m.Next() {
			if date := m.Day(r.Day); date.After(today) && runs(r, m) {
				if r.AmountCents > salary || date.Before(payday) {
					salary, payday = r.AmountCents, date
				}
				break
			}
		}
	}
	if payday.IsZero() {
		v.Reason, v.Link, v.Action = "Registre seu salário e marque “Repetir todo mês” para a Rich saber quando ele cai.", "/lancamentos?novo=entrada", "Registrar o salário"
		return v
	}
	v.Available, v.Payday, v.StartCents = true, payday.Format(domain.DateLayout), accounts.AccountsCents
	v.Days = int(payday.Sub(today).Hours() / 24)
	inWindow := func(date string) bool { return date >= todayKey && date < v.Payday }
	add := func(date, name string, cents int64, link string) {
		if cents != 0 && inWindow(date) {
			v.Events = append(v.Events, PaydayEvent{Date: date, Name: name, Cents: cents, Link: link})
		}
	}
	var months []domain.Month
	for m := current; !m.After(payday); m = m.Next() {
		months = append(months, m)
	}
	debtCategory := map[string]bool{}
	for _, c := range l.Categories {
		if c.Name == domain.DebtPaymentCategory {
			debtCategory[c.ID] = true
		}
	}
	covered := map[string]int64{} // pagamentos de dívida já lançados ou recorrentes, por mês
	type cardMonth struct{ card, month string }
	onCard := map[cardMonth]int64{} // recorrências no cartão que ainda vão entrar na fatura
	txs := l.ActiveTransactions()
	var loose int
	for _, t := range txs {
		if t.Kind == domain.KindSaida && debtCategory[t.CategoryID] {
			covered[t.Date[:7]] += t.AmountCents
		}
		if kinds[t.AccountID] == "" && t.Date[:7] == current.Key() && t.Date <= todayKey {
			loose++
		}
		// Lançamento com data futura: no cartão ele já está na fatura.
		if t.Date > todayKey && kinds[t.AccountID] != domain.AccountCartao {
			add(t.Date, cmp.Or(t.Description, "Lançamento"), signed(t), "/lancamentos")
		}
	}
	for _, r := range l.ActiveRecurring() {
		for _, m := range months {
			date := m.Day(r.Day)
			if !runs(r, m) || !inWindow(date.Format(domain.DateLayout)) {
				continue
			}
			if r.Kind == domain.KindSaida && debtCategory[r.CategoryID] {
				covered[m.Key()] += r.AmountCents
			}
			cents := signed(domain.Transaction{Kind: r.Kind, AmountCents: r.AmountCents})
			if kinds[r.AccountID] == domain.AccountCartao {
				account := accounts.Accounts[slices.IndexFunc(accounts.Accounts, func(a AccountView) bool { return a.ID == r.AccountID })].Account
				onCard[cardMonth{account.ID, InvoiceMonth(account, date).Key()}] -= cents
				continue
			}
			add(date.Format(domain.DateLayout), r.Description, cents, "/lancamentos?aba=recorrentes")
		}
	}
	transfers := l.ActiveTransfers()
	for _, a := range accounts.Accounts {
		if a.Kind != domain.AccountCartao || a.Current == nil {
			continue
		}
		first := domain.ParseMonth(a.Current.Month)
		for _, inv := range []*InvoiceView{invoice(a.Account, txs, transfers, first.Prev(), today), a.Current, a.Next} {
			if inv == nil {
				continue
			}
			left := max(inv.TotalCents-inv.PaidCents, 0) + onCard[cardMonth{a.ID, inv.Month}]
			if inv.DueDate < todayKey {
				add(todayKey, "Fatura "+a.Name+" em atraso", -left, "/contas")
			} else {
				add(inv.DueDate, "Fatura "+a.Name, -left, "/contas")
			}
		}
	}
	debts := slices.Clone(l.ActiveDebts())
	slices.SortStableFunc(debts, func(x, y domain.Debt) int { return cmp.Compare(x.DueDay, y.DueDay) })
	for _, d := range debts {
		if d.BalanceCents > 0 && d.DueDay == 0 {
			v.Warnings = append(v.Warnings, "A dívida "+d.Name+" está sem dia de vencimento e ficou fora da conta.")
		}
	}
	for _, m := range months {
		paid := covered[m.Key()]
		for _, d := range debts {
			if d.BalanceCents <= 0 || d.DueDay == 0 {
				continue
			}
			need := min(d.MinPaymentCents, d.BalanceCents+d.BalanceCents*int64(d.MonthlyRateBP)/10000)
			used := min(paid, need)
			paid, need = paid-used, need-used
			date := m.Day(d.DueDay).Format(domain.DateLayout)
			if date < todayKey && need > 0 {
				v.Warnings = append(v.Warnings, "A parcela de "+d.Name+" do dia "+m.Day(d.DueDay).Format("02/01")+" não tem pagamento registrado e ficou fora da conta.")
				continue
			}
			add(date, "Parcela "+d.Name, -need, "/dividas")
		}
	}
	if loose > 0 {
		v.Warnings = append(v.Warnings, fmt.Sprintf("Há %d lançamento%s deste mês sem conta, fora do saldo. Confira o saldo em Contas.", loose, plural(loose)))
	}
	// No mesmo dia, o que sai vem antes do que entra: é o pior caso.
	slices.SortStableFunc(v.Events, func(x, y PaydayEvent) int { return cmp.Or(cmp.Compare(x.Date, y.Date), cmp.Compare(x.Cents, y.Cents)) })
	balance := v.StartCents
	v.LowestCents, v.LowestDate = balance, todayKey
	if balance < 0 {
		v.ShortDate = todayKey
	}
	for i := range v.Events {
		e := &v.Events[i]
		balance += e.Cents
		e.BalanceCents = balance
		if balance < v.LowestCents {
			v.LowestCents, v.LowestDate = balance, e.Date
		}
		if balance < 0 && v.ShortDate == "" {
			v.ShortDate = e.Date
		}
	}
	dm := func(date string) string { return date[8:] + "/" + date[5:7] }
	if v.ShortDate != "" {
		v.Headline = "Pelo que está registrado, não dá: falta dinheiro em " + dm(v.ShortDate) + ". No pior dia faltam " + money.Format(-v.LowestCents) + "."
	} else {
		v.PerDayCents = v.LowestCents / int64(max(v.Days, 1))
		v.Headline = "Dá para chegar ao salário de " + dm(v.Payday) + ": sobram pelo menos " + money.Format(v.LowestCents) + ", cerca de " + money.Format(v.PerDayCents) + " por dia para o que não está na lista."
	}
	return v
}
