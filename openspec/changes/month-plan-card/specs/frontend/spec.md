## ADDED Requirements

### Requirement: Dívidas mostra o plano do mês
A tela de Dívidas SHALL mostrar, quando há dívida em aberto, para onde vai a sobra do mês segundo
a ordem do dinheiro, com o motivo, a conta e os avisos, calculados pelas regras em Go.

#### Scenario: Mês sem renda registrada
- **WHEN** há dívida em aberto e nenhuma entrada no mês
- **THEN** o quadro pede o registro da renda e não sugere valores

#### Scenario: Sobra maior que a dívida
- **WHEN** a sobra passa do saldo estimado da dívida de maior juros
- **THEN** o quadro sugere só o que falta para quitar e informa quanto ainda sobra

#### Scenario: Mínimo que não cobre os juros
- **WHEN** o pagamento mínimo da dívida alvo não passa dos juros do mês
- **THEN** o quadro avisa que a dívida cresce enquanto só o mínimo for pago

#### Scenario: Levar o valor para a simulação
- **WHEN** a pessoa toca em simular com o extra sugerido
- **THEN** a simulação da tela usa esse valor
