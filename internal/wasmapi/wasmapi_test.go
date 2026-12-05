package wasmapi

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func decode(t *testing.T, s string) (map[string]any, string) {
	t.Helper()
	var r struct {
		OK    json.RawMessage `json:"ok"`
		Error string          `json:"error"`
	}
	if err := json.Unmarshal([]byte(s), &r); err != nil {
		t.Fatalf("resposta não é JSON: %s", s)
	}
	var v map[string]any
	json.Unmarshal(r.OK, &v)
	return v, r.Error
}

const ledger = `{
  "categories": [{"id":"sal","updatedAt":1,"name":"Salário","bucket":"renda"},{"id":"laz","updatedAt":1,"name":"Lazer","bucket":"desejos"}],
  "transactions": [
    {"id":"a","updatedAt":1,"kind":"entrada","description":"Salário","amountCents":500000,"categoryId":"sal","date":"2026-10-05"},
    {"id":"b","updatedAt":1,"kind":"saida","description":"Bar","amountCents":200000,"categoryId":"laz","date":"2026-10-06"}
  ],
  "debts": [{"id":"d","updatedAt":1,"name":"Cartão","balanceCents":320000,"monthlyRateBp":1400,"minPaymentCents":32000}],
  "prefs": []
}`

func TestForecast(t *testing.T) {
	view, message := decode(t, Forecast(`{}`, "2026-10-10"))
	if message != "" || view["available"] != false {
		t.Fatalf("sem conta, a previsão diz o que falta: %v %s", view, message)
	}
	if _, message := decode(t, Forecast(`{}`, "10/10/2026")); message == "" {
		t.Fatal("data inválida deve dar erro")
	}
}

func TestHome(t *testing.T) {
	view, message := decode(t, Home(ledger, "2026-10-10"))
	if message != "" || view["estimateAvailable"] != false || view["weekFrom"] != "2026-10-04" || view["weekInCents"] != float64(500000) {
		t.Fatalf("resumo do Início: %v, %s", view, message)
	}
	for _, input := range []struct{ ledger, date string }{{"{", "2026-10-10"}, {ledger, "ontem"}} {
		if _, message := decode(t, Home(input.ledger, input.date)); message == "" {
			t.Fatal("entrada inválida deve ser recusada")
		}
	}
}

func TestDashboard(t *testing.T) {
	v, errMsg := decode(t, Dashboard(ledger, "2026-10"))
	if errMsg != "" || v["balanceCents"] != float64(300000) || v["label"] != "outubro de 2026" {
		t.Fatalf("painel = %v %s", v, errMsg)
	}
	if _, errMsg := decode(t, Dashboard("{", "2026-10")); errMsg == "" {
		t.Error("JSON inválido deveria dar erro")
	}
}

func TestDebts(t *testing.T) {
	v, _ := decode(t, Debts(ledger, 50000))
	if v["monthlyInterestCents"] != float64(44800) || len(v["debts"].([]any)) != 1 {
		t.Errorf("dívidas = %v", v)
	}
	plan, minOnly := v["plan"].(map[string]any), v["minOnly"].(map[string]any)
	if plan["ok"] != true || minOnly["ok"] != false || v["extraCents"] != float64(50000) {
		t.Errorf("com R$ 500 a mais quita; só no mínimo, não: plano=%v mínimo=%v", plan["ok"], minOnly["ok"])
	}
}

func TestValidateAndMoney(t *testing.T) {
	_, errMsg := decode(t, Validate("transaction", `{"id":"x","updatedAt":1,"kind":"saida","description":"","amountCents":1,"categoryId":"c","date":"2026-10-01"}`))
	if !strings.Contains(errMsg, "descrição") {
		t.Errorf("validação = %q", errMsg)
	}
	if !strings.Contains(ParseMoney("1.234,56"), "123456") || !strings.Contains(ParseMoney("abc"), "error") {
		t.Error("parseMoney")
	}
	if FormatMoney(123456) != "R$ 1.234,56" || MonthLabel("2026-02") != "fevereiro de 2026" {
		t.Error("formatação")
	}
}

func TestExport(t *testing.T) {
	v, errMsg := decode(t, Export(ledger, `{"format":"csv","scope":"month","month":"2026-10"}`, 1791900000000))
	if errMsg != "" || v["name"] != "rich_lancamentos_2026-10.csv" || v["mime"] != "text/csv;charset=utf-8" {
		t.Fatalf("export csv: %v %s", v, errMsg)
	}
	data, _ := base64.StdEncoding.DecodeString(v["data"].(string))
	if !strings.Contains(string(data), "2026-10-06;Saída;Bar;Lazer;Desejos;-2000,00") {
		t.Errorf("conteúdo: %s", data)
	}
	if _, errMsg := decode(t, Export(ledger, `{"format":"doc"}`, 1)); errMsg == "" {
		t.Error("formato desconhecido deveria dar erro")
	}

	v, _ = decode(t, Export(ledger, `{"format":"json"}`, 1791900000000))
	backup, _ := base64.StdEncoding.DecodeString(v["data"].(string))
	var r struct {
		OK    []map[string]any `json:"ok"`
		Error string           `json:"error"`
	}
	json.Unmarshal([]byte(ReadBackup(string(backup))), &r)
	if r.Error != "" || len(r.OK) != 5 {
		t.Errorf("backup lido de volta: %d registros, erro %q", len(r.OK), r.Error)
	}
}

func TestImportPreview(t *testing.T) {
	csv := base64.StdEncoding.EncodeToString([]byte("Data,Valor,Descrição\n03/10/2026,-45.90,UBER *TRIP\n"))
	var r struct {
		OK struct {
			Items []struct {
				Kind        string `json:"kind"`
				AmountCents int64  `json:"amountCents"`
			} `json:"items"`
		} `json:"ok"`
		Error string `json:"error"`
	}
	json.Unmarshal([]byte(ImportPreview(ledger, csv, `{}`)), &r)
	if r.Error != "" || len(r.OK.Items) != 1 || r.OK.Items[0].Kind != "saida" || r.OK.Items[0].AmountCents != 4590 {
		t.Fatalf("prévia: %+v", r)
	}
	if _, errMsg := decode(t, ImportPreview(ledger, base64.StdEncoding.EncodeToString([]byte("nada")), "")); errMsg == "" {
		t.Error("arquivo inválido deveria dar erro")
	}
}

func TestPlans(t *testing.T) {
	withPlans := strings.Replace(ledger, `"prefs": []`, `"prefs": [],
  "goals": [{"id":"g","updatedAt":1,"name":"Reserva","targetCents":100000,"savedCents":0,"startDate":"2026-01-01"}],
  "recurring": [{"id":"r","updatedAt":1,"kind":"saida","description":"Aluguel","amountCents":150000,"categoryId":"laz","day":5,"start":"2026-10"}]`, 1)
	var goals struct{ OK []map[string]any }
	json.Unmarshal([]byte(Goals(withPlans, "2026-10-10")), &goals)
	if len(goals.OK) != 1 || goals.OK[0]["name"] != "Reserva" {
		t.Errorf("metas: %+v", goals)
	}
	var due struct{ OK []map[string]any }
	json.Unmarshal([]byte(RecurringDue(withPlans, "2026-10-10")), &due)
	if len(due.OK) != 1 || due.OK[0]["id"] != "rec-r-2026-10" {
		t.Errorf("recorrentes: %+v", due)
	}
	var alerts struct{ OK []map[string]any }
	json.Unmarshal([]byte(Alerts(withPlans, "2026-10-10", "")), &alerts)
	var bank struct{ OK []map[string]any }
	json.Unmarshal([]byte(Alerts(withPlans, "2026-10-10", `["imp-novo"]`)), &bank)
	if len(bank.OK) != len(alerts.OK)+1 || bank.OK[len(bank.OK)-1]["kind"] != "bank-new" {
		t.Errorf("aviso dos lançamentos do banco: %+v", bank)
	}
	if _, errMsg := decode(t, Alerts(withPlans, "2026-10-10", "{")); errMsg == "" {
		t.Error("lista do banco inválida deveria dar erro")
	}
	var briefings struct{ OK []map[string]any }
	json.Unmarshal([]byte(Briefings(withPlans, "2026-10-10")), &briefings)
	if len(briefings.OK) == 0 || briefings.OK[0]["agent"] == nil {
		t.Errorf("resumos do time: %+v", briefings)
	}
	if len(alerts.OK) == 0 {
		t.Errorf("alertas: %+v", alerts)
	}
	if _, errMsg := decode(t, Goals(withPlans, "ontem")); errMsg == "" {
		t.Error("data inválida deveria dar erro")
	}
}

func TestCanDeleteCategory(t *testing.T) {
	if r := CanDeleteCategory(ledger, "laz"); !strings.Contains(r, `"error":"a categoria Lazer ainda tem 1 lançamento;`) {
		t.Errorf("em uso: %s", r)
	}
	if r := CanDeleteCategory(ledger, "outra"); r != `{"ok":true}` {
		t.Errorf("sem uso: %s", r)
	}
}

func TestSearchTransactions(t *testing.T) {
	v, errMsg := decode(t, SearchTransactions(ledger, `{"text":"bar","month":"2026-10"}`))
	if errMsg != "" || v["count"] != float64(1) || v["outCents"] != float64(200000) || v["inCents"] != float64(0) {
		t.Errorf("busca = %v %s", v, errMsg)
	}
	if _, errMsg := decode(t, SearchTransactions(ledger, "{")); errMsg == "" {
		t.Error("filtro inválido deveria dar erro")
	}
}

func TestAccountsAndInstallments(t *testing.T) {
	withCard := strings.Replace(ledger, `"prefs": []`, `"prefs": [],
  "accounts": [{"id":"c","updatedAt":1,"name":"Cartão","kind":"cartao","initialCents":0,"closingDay":3,"dueDay":10}]`, 1)
	var parts struct {
		OK    []map[string]any
		Error string
	}
	json.Unmarshal([]byte(Installments(`{"id":"g","kind":"saida","description":"Geladeira","amountCents":1000,"categoryId":"laz","date":"2026-10-02","accountId":"c"}`, 3)), &parts)
	if parts.Error != "" || len(parts.OK) != 3 || parts.OK[0]["amountCents"] != float64(334) || parts.OK[2]["description"] != "Geladeira (3/3)" {
		t.Fatalf("parcelas: %+v", parts)
	}
	if _, errMsg := decode(t, Installments(`{"id":"g","amountCents":1,"date":"2026-10-02"}`, 3)); errMsg == "" {
		t.Error("valor menor que as parcelas deveria dar erro")
	}
	v, errMsg := decode(t, Accounts(withCard, "2026-10-05"))
	if errMsg != "" || v["cardsOpenCents"] != float64(0) || len(v["accounts"].([]any)) != 1 {
		t.Errorf("contas: %v %s", v, errMsg)
	}
	var nw struct{ OK []map[string]any }
	json.Unmarshal([]byte(NetWorth(withCard, "2026-10-05")), &nw)
	if len(nw.OK) != 12 || nw.OK[11]["netCents"] != float64(-320000) {
		t.Errorf("patrimônio: %+v", nw)
	}
}

func TestImportPreviewStatement(t *testing.T) {
	st := `{"Format":"pluggy","Account":"pluggy:a1","Rows":[{"Date":"2026-10-06","Description":"Mercado","AmountCents":-1000,"FITID":"t1"}]}`
	v, errMsg := decode(t, ImportPreviewStatement(ledger, st, ""))
	if errMsg != "" || v["account"] != "pluggy:a1" || len(v["items"].([]any)) != 1 {
		t.Errorf("prévia = %v %q", v, errMsg)
	}
}

func TestNotificationStatement(t *testing.T) {
	v, errMsg := decode(t, NotificationStatement(`[{"id":"n1","date":"2026-10-20","text":"Compra de R$ 45,90 APROVADA em IFOOD"},{"id":"n2","date":"2026-10-20","text":"Aproveite o cashback"}]`))
	rows := v["Rows"].([]any)
	if errMsg != "" || len(rows) != 1 || rows[0].(map[string]any)["FITID"] != "n1" {
		t.Errorf("extrato = %v %q", v, errMsg)
	}
}

func TestDiagnose(t *testing.T) {
	v, errMsg := decode(t, Diagnose(ledger, "2026-10-15"))
	if errMsg != "" || v["costliest"].(map[string]any)["monthlyInterestCents"] != float64(44800) || v["levers"] == nil {
		t.Errorf("diagnóstico = %v %q", v, errMsg)
	}
}

func TestDriveNeedsUpload(t *testing.T) {
	got, errMsg := decode(t, DriveNeedsUpload(`[{"type":"goal","record":{"id":"g","updatedAt":2}}]`, `[{"type":"goal","record":{"id":"g","updatedAt":1}}]`))
	if errMsg != "" || got["upload"] != true {
		t.Errorf("mais novo aqui = %v %q", got, errMsg)
	}
	got, _ = decode(t, DriveNeedsUpload(`[]`, `[{"type":"goal","record":{"id":"g","updatedAt":1}}]`))
	if got["upload"] != false {
		t.Errorf("aparelho sem nada novo = %v", got)
	}
}

func TestTeamAndRoute(t *testing.T) {
	var team struct{ OK []map[string]string }
	json.Unmarshal([]byte(Team()), &team)
	if len(team.OK) != 3 || team.OK[1]["name"] != "Lia" || team.OK[1]["role"] != "Hábitos e orçamento" {
		t.Errorf("time: %+v", team)
	}
	if got := Route("quanto pago de juros na dívida?"); got != `{"ok":"otavio"}` {
		t.Errorf("Route = %s", got)
	}
}

func TestGoalsPageAndContribution(t *testing.T) {
	var page struct{ OK map[string]any }
	json.Unmarshal([]byte(GoalsPage(ledger, "2026-10-10")), &page)
	if _, ok := page.OK["goals"].([]any); !ok || page.OK["perMonthCents"] == nil {
		t.Errorf("tela Metas: %+v", page)
	}
	if got := GoalPlan(600000, "2027-03", "2026-10-10"); got != `{"ok":{"late":false,"months":6,"perMonthCents":100000}}` {
		t.Errorf("GoalPlan = %s", got)
	}
	if got := Contribution(`{"id":"g","name":"Viagem","targetCents":100,"savedCents":10}`, 5, "2026-10-10"); !strings.Contains(got, `"type":"goal"`) || !strings.Contains(got, `"savedCents":15`) {
		t.Errorf("Contribution = %s", got)
	}
	if got := Contribution(`{"id":"g"}`, 0, "2026-10-10"); !strings.Contains(got, "informe quanto guardou") {
		t.Errorf("valor zero = %s", got)
	}
}

func TestDebtPayment(t *testing.T) {
	l := `{"categories":[{"id":"pd","updatedAt":1,"name":"Pagamento de dívidas","bucket":"necessidades"}],"debts":[{"id":"d","updatedAt":1,"name":"Cartão","balanceCents":1000}]}`
	if got := DebtPayment(l, "d", 300, "2026-10-10"); !strings.Contains(got, `"balanceCents":700`) || !strings.Contains(got, `"categoryId":"pd"`) {
		t.Errorf("DebtPayment = %s", got)
	}
	for _, c := range []struct {
		id    string
		cents int64
		want  string
	}{{"d", 0, "informe quanto pagou"}, {"x", 300, "dívida não encontrada"}} {
		if got := DebtPayment(l, c.id, c.cents, "2026-10-10"); !strings.Contains(got, c.want) {
			t.Errorf("DebtPayment(%s, %d) = %s", c.id, c.cents, got)
		}
	}
}

// O formulário de lançamento sugere a categoria pela descrição, com as regras da importação
// (palavras-chave: "Uber" → Transporte; o histórico da pessoa: "Bar" → Lazer); "" se não souber.
func TestSuggestCategory(t *testing.T) {
	l := `{"categories":[{"id":"sal","updatedAt":1,"name":"Salário","bucket":"renda"},{"id":"tra","updatedAt":1,"name":"Transporte","bucket":"necessidades"},{"id":"laz","updatedAt":1,"name":"Lazer","bucket":"desejos"}],
	  "transactions":[{"id":"b","updatedAt":1,"kind":"saida","description":"Bar do Zé","amountCents":2000,"categoryId":"laz","date":"2026-10-06"},
	    {"id":"c","updatedAt":1,"kind":"saida","description":"Bar do Zé","amountCents":3000,"categoryId":"laz","date":"2026-10-13"}]}`
	for _, c := range []struct{ desc, kind, want string }{
		{"Uber", "saida", `"tra"`}, {"UBER *TRIP", "saida", `"tra"`}, {"Bar do Zé", "saida", `"laz"`},
		{"Salário", "entrada", `"sal"`}, {"presente da tia", "saida", `""`},
	} {
		if got := SuggestCategory(l, c.desc, c.kind); got != `{"ok":`+c.want+`}` && !(c.want == `""` && got == `{}`) {
			t.Errorf("SuggestCategory(%q, %s) = %s, quer %s", c.desc, c.kind, got, c.want)
		}
	}
	if got := SuggestCategory("{", "Uber", "saida"); !strings.Contains(got, `"error"`) {
		t.Errorf("JSON inválido: %s", got)
	}
}
