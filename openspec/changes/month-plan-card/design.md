# Desenho

- `finance.CurrentMonthPlan` monta o plano de hoje; `finance.PlanCard` transforma em texto para a
  tela. O JavaScript só desenha: nenhuma conta nova nele.
- O extra mostrado é o que passa do mínimo ainda não pago e nunca mais que o saldo estimado com os
  juros do mês; o resto aparece como sobra.
- Sem renda registrada no mês, o quadro pede a renda e não mostra valores.
- A conta fica em um `details`, para a primeira leitura ser só a frase e o motivo.
