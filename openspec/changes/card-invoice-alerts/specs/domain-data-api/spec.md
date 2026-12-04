## ADDED Requirements

### Requirement: Fatura do cartão avisa antes de vencer
O app SHALL avisar a fatura que vence em até 5 dias com o valor que falta pagar e, havendo conta
cadastrada, se o saldo registrado cobre as faturas até aquele dia.

#### Scenario: Saldo não cobre
- **WHEN** falta pagar mais do que o saldo registrado nas contas
- **THEN** o aviso é grave, diz quanto falta e alerta que pagar uma parte leva o resto ao rotativo

#### Scenario: Fatura paga
- **WHEN** as transferências registradas cobrem a fatura
- **THEN** não há aviso nem a fatura aparece na resposta do que vence

#### Scenario: Venceu sem pagamento completo
- **WHEN** a fatura venceu e falta pagamento registrado
- **THEN** o aviso diz quanto falta registrar

### Requirement: Celular lembra o vencimento de cada cartão
O app no celular SHALL agendar um lembrete mensal dois dias antes do vencimento de cada cartão.

#### Scenario: Cartão cadastrado
- **WHEN** os lembretes estão ligados e há cartão com dia de vencimento
- **THEN** há um lembrete que abre Contas e cartões
