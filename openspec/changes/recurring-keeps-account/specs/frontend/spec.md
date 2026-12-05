## ADDED Requirements

### Requirement: Recorrência mantém a conta
O sistema SHALL gravar nos lançamentos gerados a conta definida na recorrência.

#### Scenario: Salário repetido numa conta
- **WHEN** a pessoa escolhe a conta e marca "Repetir todo mês"
- **THEN** os lançamentos deste mês e dos próximos entram nessa conta

#### Scenario: Recorrência antiga sem conta
- **WHEN** a pessoa escolhe a conta na lista de recorrências
- **THEN** os próximos lançamentos entram nela e os já gerados não mudam
