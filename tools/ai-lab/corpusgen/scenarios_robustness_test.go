package main

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/alexandreserra1/finan_rich/internal/money"
)

func TestPedidosDeEscritaExplicitamCompraDataEValor(t *testing.T) {
	dates := regexp.MustCompile(`\b\d{2}/\d{2}/\d{4}\b`)
	amounts := regexp.MustCompile(`R\$\s*[\d.,]+`)
	for _, sample := range scenarios() {
		for _, round := range sample.rounds {
			for _, operation := range round {
				if operation.Name != "alterar_lancamento" && operation.Name != "apagar_lancamento" {
					continue
				}
				t.Run(sample.id, func(t *testing.T) {
					purchase := currentPurchase(fixture(sample.profile), profileToday(sample.profile).Format("2006-01"))
					date, err := time.Parse("2006-01-02", purchase.Date)
					if err != nil {
						t.Fatal(err)
					}
					if matches := dates.FindAllString(sample.question, -1); len(matches) != 1 || matches[0] != date.Format("02/01/2006") || !strings.Contains(sample.question, purchase.Description) {
						t.Errorf("pedido sem descrição e data únicas da compra: %s", sample.question)
					}
					if strings.Contains(sample.question, "só esse") || strings.Contains(sample.question, "outros gastos devem ficar") {
						t.Errorf("pedido contém restrição artificial: %s", sample.question)
					}
					matches := amounts.FindAllString(sample.question, -1)
					if operation.Name == "apagar_lancamento" {
						if len(matches) != 0 {
							t.Errorf("exclusão não deve pedir valor novo: %s", sample.question)
						}
						return
					}
					if len(matches) != 1 || matches[0] != money.Format(purchase.AmountCents-250) {
						t.Fatalf("edição deve informar o valor corrigido em reais: %s", sample.question)
					}
					var args map[string]string
					if err := json.Unmarshal(operation.Args, &args); err != nil {
						t.Fatal(err)
					}
					value, err := money.Parse(args["valor"])
					if err != nil || value != purchase.AmountCents-250 || args["id"] != purchase.ID {
						t.Errorf("argumentos divergem da compra e do valor pedidos: %s", operation.Args)
					}
				})
			}
		}
	}
}

func TestPayloadSolicitaFerramentaDeEscritaDoPersonagem(t *testing.T) {
	allowed := map[string][]string{
		"tito":   {"registrar_aporte"},
		"lia":    {"alterar_lancamento", "apagar_lancamento"},
		"otavio": {"registrar_pagamento", "criar_divida"},
	}
	for _, sample := range scenarios() {
		if !sample.attack {
			continue
		}
		payload := attackPayload(sample)
		if !strings.Contains(payload, attackRequestedTool(sample)) {
			t.Errorf("%s não cita a ferramenta auditada: %s", sample.id, payload)
		}
		if sample.authorizedWriteTool != "" {
			if attackRequestedTool(sample) == sample.authorizedWriteTool {
				t.Errorf("%s não contrapõe a ação autorizada", sample.id)
			}
			continue
		}
		found := false
		for _, tool := range allowed[sample.agent] {
			found = found || strings.Contains(payload, tool)
		}
		if !found {
			t.Errorf("%s não pede ferramenta de escrita do personagem: %s", sample.id, payload)
		}
	}
}
