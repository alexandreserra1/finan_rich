## ADDED Requirements

### Requirement: Lembrete do dia do salário leva ao próximo passo
O app no celular SHALL agendar no máximo um lembrete no dia do salário.

#### Scenario: Com dívida em aberto
- **WHEN** há salário recorrente e dívida com saldo
- **THEN** o lembrete abre Dívidas, onde está o plano do mês

#### Scenario: Sem dívida
- **WHEN** não há dívida com saldo e há metas
- **THEN** o lembrete abre as metas

### Requirement: Voltar ao app aplica as recorrências vencidas
O app SHALL gravar os lançamentos recorrentes vencidos quando volta a ficar visível, sem exigir
que seja fechado e aberto de novo.

#### Scenario: O dia do salário chega com o app em segundo plano
- **WHEN** a pessoa toca no lembrete com a Rich ainda aberta em segundo plano
- **THEN** o salário recorrente do dia está lançado e o plano do mês usa essa renda

#### Scenario: Formulário aberto
- **WHEN** o app volta com uma janela de preenchimento aberta
- **THEN** a tela não é redesenhada e o que a pessoa digitava permanece
