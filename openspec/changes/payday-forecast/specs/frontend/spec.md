## ADDED Requirements

### Requirement: Previsão até o próximo salário
O Início SHALL mostrar, no mês atual, se o saldo das contas cobre o que está registrado até o
próximo salário.

#### Scenario: Falta dinheiro
- **WHEN** o saldo previsto fica negativo em algum dia
- **THEN** o bloco diz o primeiro desses dias e quanto falta no pior dia, com o dia a dia aberto

#### Scenario: Dá para chegar
- **WHEN** o saldo previsto não fica negativo
- **THEN** o bloco diz o menor saldo previsto e o valor por dia para o que não está na lista

#### Scenario: Falta informação
- **WHEN** não há conta ou salário recorrente
- **THEN** o bloco diz o que falta e oferece o caminho, sem inventar uma previsão
