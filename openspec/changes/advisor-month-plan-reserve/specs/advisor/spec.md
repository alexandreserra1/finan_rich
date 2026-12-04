## ADDED Requirements

### Requirement: Plano mensal segue a ordem do dinheiro
O consultor SHALL mandar a sobra do mês primeiro para a dívida de juros muito altos e, para as
demais, SHALL separar a reserva inicial de 1 mês de gastos antes do extra na dívida de maior
juros, sem reservar investimento antes de dívida.

#### Scenario: Dívida menos cara e nenhuma reserva
- **WHEN** a dívida de maior juros cobra menos de 7% ao mês, faltam 280000 centavos para 1 mês de gastos e a sobra do mês é 380000 centavos
- **THEN** 280000 centavos vão para a reserva inicial e 100000 de extra para a dívida
- **AND** o retrato diz essa ordem e avisa que o app só enxerga a reserva registrada nas metas

#### Scenario: Dívida de juros muito altos
- **WHEN** a dívida de maior juros cobra 7% ao mês ou mais
- **THEN** toda a sobra segue para ela, como antes
- **AND** o retrato diz que a reserva inicial vem depois de quitá-la

#### Scenario: Sobra menor que o que falta da reserva
- **WHEN** a sobra do mês é menor que o que falta da reserva inicial
- **THEN** toda a sobra vai para a reserva e a dívida segue só no pagamento mínimo
- **AND** o retrato não traz simulação de quitação com extra zero

#### Scenario: Reserva formada ou sem base para medir
- **WHEN** as metas de emergência já guardam 1 mês de gastos, ou não há meses fechados para medir os gastos
- **THEN** o plano é o mesmo de antes e o retrato não manda formar a reserva

#### Scenario: Investimento planejado dentro da sobra
- **WHEN** a divisão do salário ainda reserva valor para investir e há dívida
- **THEN** o retrato informa quanto da sobra era esse valor
- **AND** diz que, com dívida, ele serve primeiro à reserva inicial e à dívida, e que investir vem depois

#### Scenario: Metas que não são a reserva de emergência
- **WHEN** existem metas como "Reserva do carro" ou "Viagem"
- **THEN** elas não contam como reserva inicial

#### Scenario: Mais de uma dívida de juros muito altos
- **WHEN** há duas ou mais dívidas cobrando 7% ao mês ou mais
- **THEN** o retrato manda a reserva inicial só depois de quitar as dívidas de juros muito altos
- **AND** a seção da reserva de emergência segue a mesma ordem, sem mandar juntar reserva antes delas

#### Scenario: Nomes da meta de reserva
- **WHEN** a meta se chama "Reserva inicial", "Colchão financeiro", "Colchão de segurança", "Reserva" ou contém "emergência"
- **THEN** o que está guardado nela conta para a reserva inicial
- **AND** metas como "Colchão novo" ou "Reserva do carro" não contam

#### Scenario: Amortização extra não infla a reserva
- **WHEN** um mês fechado tem pagamento de dívida acima da soma das parcelas mínimas das dívidas cadastradas em aberto
- **THEN** o que passa das parcelas não entra no gasto médio usado na reserva
- **AND** sem nenhuma dívida cadastrada, todo o pagamento continua contando como gasto

#### Scenario: Nomes trocados por apelidos
- **WHEN** o retrato é montado para uma IA de fora do aparelho, com os nomes das metas trocados por apelidos
- **THEN** o que está guardado na meta de reserva continua contando
- **AND** o nome real da meta não sai do aparelho

#### Scenario: Base da simulação com várias dívidas
- **WHEN** a simulação ou o resumo do time compara com seguir sem valor a mais e há duas ou mais dívidas
- **THEN** o texto diz que o total dos mínimos é mantido e que a parcela da dívida quitada passa para a próxima
- **AND** só chama de "só o mínimo" quando há uma dívida
