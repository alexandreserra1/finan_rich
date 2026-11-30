# Desenho

## A regra
O plano do mês parte da sobra livre de sempre (entradas menos saídas lançadas, fixos que ainda
vão cair, parcelas mínimas pendentes e o gasto do dia a dia que ainda deve vir) e a reparte
nesta ordem, a mesma que o Consultor ensina em `knowledge.go` e no prompt:

1. Dívida de **juros muito altos** (`VeryHighRateBP`, 7% ao mês ou mais: o rotativo do cartão
   e o cheque especial) recebe toda a sobra, como antes. A reserva vem depois de quitá-la.
2. Para as outras dívidas, a **reserva inicial** (1 mês de gastos) vem antes do extra:
   `min(sobra, o que falta)` vai para ela e o resto, para a dívida de maior juros.
3. Reserva já formada, ou sem meses fechados para medir os gastos: o plano é o de antes.
4. **Investir** não é separado antes de dívida. O "quanto posso gastar" (`Insights`) já separa o
   investimento planejado; o retrato agora diz quanto da sobra do plano era esse valor, para o
   Consultor não dar dois números de "livre" sem explicar.

## Por que sequência e não divisão
"Primeiro a reserva inicial, depois a dívida" cabe em uma frase e a pessoa entende o que fazer
com o dinheiro deste mês. Dividir (metade e metade) obriga a explicar um percentual que ninguém
pediu. O custo de esperar é pequeno: adiar R$ 1.000 de extra numa dívida a 4% ao mês custa
cerca de R$ 40 de juros por mês, e o colchão evita voltar ao rotativo no primeiro imprevisto.

## Limiar de 7% ao mês
O app não sabe a modalidade da dívida, só a taxa. 7% pega o cheque especial (limitado pelo Banco
Central a 8%), o rotativo (acima de 12%) e empréstimos predatórios, e deixa de fora crédito
pessoal comum, consignado e financiamento (em geral, de 1,5% a 6%). É uma constante em um lugar só.

## Reserva inicial
- Meta: `AvgMonthlyOutCents` dos meses fechados (gastos sem o que foi para investimentos),
  o mesmo número do bloco "Reserva de emergência" do retrato.
- Guardado: soma do progresso das metas cujo nome é "reserva" ou contém "emerg" ("Reserva de
  emergência", "Fundo de emergência"). "Reserva do carro" e "Viagem" não contam.
- O app só enxerga o que está nas metas. O retrato avisa e pede para sugerir registrar na meta
  "Reserva de emergência", em vez de afirmar que a pessoa não tem reserva.
- Limite: meses fechados com poucos lançamentos subestimam o mês de gastos. Sem mês fechado, o
  passo não existe.

## O que o retrato diz
Linhas simples, sem jargão: a reserva (meta, guardado, falta), por que ela vem antes (a taxa da
dívida, abaixo dos juros muito altos do rotativo e do cheque especial), a ordem do mês em reais
e, com juros muito altos, que a dívida vem antes. Quando toda a sobra vai para a reserva, o
retrato não traz a simulação de quitação com extra zero.

## Verificação
Testes de domínio (`monthplan_test.go`) e de retrato (`monthplan_regression_test.go`) cobrem os
cinco casos. Uma conferência com o modelo local `qwen2.5:7b-instruct` (já instalado, dados
fictícios, uma resposta por caso) mostrou o efeito: com dívida a 4% e sem reserva, a resposta
passou a falar em reservar R$ 2.800,00 e usar R$ 1.000,00 na dívida, os números do plano; com juros
muito altos e com reserva formada, ficou como antes. Um modelo de 7 bilhões de parâmetros erra
números e abre com "Primeiro, pague a dívida" por imitar o exemplo do prompt; isso não representa
o modelo grátis de produção e uma resposta por caso não é medida.

## Fora desta mudança
- Uma tela ou cartão visível do "plano do mês": hoje o plano só alimenta o Consultor. Fica como
  proposta para a pessoa decidir.
- Reserva fora do app (poupança, CDB) e reservas por categoria sem meta.
- Regenerar e revisar o corpus do laboratório (Codex).
