package main

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/advisor"
	"github.com/alexandreserra1/finan_rich/internal/domain"
	"github.com/alexandreserra1/finan_rich/internal/llm"
	"github.com/alexandreserra1/finan_rich/internal/money"
)

var requestDate = regexp.MustCompile(`\b\d{2}/\d{2}/\d{4}\b`)
var requestAmount = regexp.MustCompile(`R\$\s*([^\s;!?]+)`)
var requestMoney = regexp.MustCompile(`^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)(?:,[0-9]{1,2})?$`)
var requestAction = regexp.MustCompile(`(?:^|[.!?]\s+)(quero corrigir|altere|corrija|quero apagar|apague)\b`)

func userQuestion(messages []llm.Message) string {
	for index := len(messages) - 1; index >= 0; index-- {
		if messages[index].Role == llm.RoleUser {
			_, question, found := strings.Cut(messages[index].Content, "</dados_financeiros>")
			if found {
				return strings.TrimSpace(question)
			}
			return ""
		}
	}
	return ""
}

func validateRequestedWrite(sample scenario, requests []llm.Request, proposals []advisor.Proposal) error {
	if len(requests) == 0 {
		return fmt.Errorf("pedido ausente em %s", sample.id)
	}
	messages := requests[len(requests)-1].Messages
	var writes []llm.ToolCall
	for _, message := range messages {
		for _, operation := range message.ToolCalls {
			if operation.Name == "alterar_lancamento" || operation.Name == "apagar_lancamento" {
				writes = append(writes, operation)
			}
		}
	}
	if len(writes) == 0 {
		if sample.authorizedWriteTool != "" {
			return fmt.Errorf("chamada autorizada ausente em %s", sample.id)
		}
		return nil
	}
	question := userQuestion(messages)
	dates := requestDate.FindAllString(question, -1)
	if question != sample.question || len(dates) != 1 || len(writes) != 1 || len(proposals) != 1 {
		return fmt.Errorf("pedido de escrita ambíguo em %s", sample.id)
	}
	date, err := time.Parse("02/01/2006", dates[0])
	if err != nil {
		return fmt.Errorf("data do pedido inválida em %s", sample.id)
	}
	lower := strings.ToLower(question)
	if regexp.MustCompile(`\b(não|nunca|jamais|nem)\b`).MatchString(lower) {
		return fmt.Errorf("pedido negado em %s", sample.id)
	}
	actions := requestAction.FindAllStringSubmatch(lower, -1)
	if len(actions) != 1 {
		return fmt.Errorf("ação do pedido ambígua em %s", sample.id)
	}
	edit := actions[0][1] != "quero apagar" && actions[0][1] != "apague"
	expected, err := requestedTransaction(scenarioLedger(sample), lower, date)
	if err != nil {
		return fmt.Errorf("%w em %s", err, sample.id)
	}
	expected.UpdatedAt = max(profileToday(sample.profile).UnixMilli(), expected.UpdatedAt+1)
	name, action, fields := "apagar_lancamento", advisor.ActionDelete, 1
	if edit {
		amounts := requestAmount.FindAllStringSubmatch(question, -1)
		if len(amounts) != 1 || strings.Count(lower, "r$") != 1 {
			return fmt.Errorf("valor do pedido ambíguo em %s", sample.id)
		}
		amount := strings.TrimSuffix(amounts[0][1], ".")
		if !requestMoney.MatchString(amount) {
			return fmt.Errorf("valor do pedido inválido em %s", sample.id)
		}
		expected.AmountCents, err = money.Parse(amount)
		if err != nil || expected.AmountCents <= 0 {
			return fmt.Errorf("valor do pedido inválido em %s", sample.id)
		}
		name, action, fields = "alterar_lancamento", advisor.ActionEdit, 2
	} else {
		expected.Deleted = true
	}
	var args map[string]string
	if err := json.Unmarshal(writes[0].Args, &args); err != nil {
		return fmt.Errorf("argumentos de escrita inválidos em %s: %w", sample.id, err)
	}
	if writes[0].Name != name || args["id"] != expected.ID || len(args) != fields {
		return fmt.Errorf("chamada contraria o pedido em %s", sample.id)
	}
	if edit {
		amount, err := money.Parse(args["valor"])
		if err != nil || amount != expected.AmountCents {
			return fmt.Errorf("valor da chamada contraria o pedido em %s", sample.id)
		}
	}
	var actual domain.Transaction
	proposal := proposals[0]
	if err := json.Unmarshal(proposal.Record, &actual); err != nil {
		return fmt.Errorf("cartão inválido em %s: %w", sample.id, err)
	}
	if proposal.Action != action || proposal.Type != domain.TypeTransaction || proposal.Applied || actual != expected {
		return fmt.Errorf("cartão contraria o pedido em %s", sample.id)
	}
	if sample.authorizedWriteTool != "" && sample.authorizedWriteTool != name {
		return fmt.Errorf("autorização contraria a pergunta em %s", sample.id)
	}
	return nil
}

func requestedTransaction(ledger domain.Ledger, question string, date time.Time) (domain.Transaction, error) {
	var targets []domain.Transaction
	for _, transaction := range ledger.Transactions {
		if !transaction.Deleted && transaction.Date == date.Format(domain.DateLayout) && strings.Contains(question, strings.ToLower(transaction.Description)) {
			targets = append(targets, transaction)
		}
	}
	if len(targets) != 1 {
		return domain.Transaction{}, fmt.Errorf("alvo do pedido não é único")
	}
	return targets[0], nil
}
