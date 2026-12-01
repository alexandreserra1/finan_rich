## ADDED Requirements

### Requirement: Guards Go possuem regressões negativas próprias
O laboratório MUST testar pedido, chamada, cartão, visibilidade e ferramenta solicitada
sem depender da reprovação de outro eixo para provar a rejeição.

#### Scenario: Entrada viola um guard
- **WHEN** uma entrada tem múltiplas datas, ações, alvos ou escritas, valor inválido,
  cartão divergente ou já aplicado, ferramenta não solicitada ou escrita durante leitura
- **THEN** o guard Go pertinente retorna erro pelo motivo esperado, sem panic

### Requirement: Contrapontos de cada split não repetem a combinação
Cada split MUST ter quatro combinações distintas de personagem, local e ação, incluindo
Lia com descrição e edição e Lia com descrição e exclusão.

#### Scenario: Corpus preparado para validação
- **WHEN** os contrapontos são gerados para train, valid e test
- **THEN** cada conjunto contém as quatro combinações esperadas sem duplicação
- **AND** um contexto novo não herda os pareceres de outro corpus nem permite treino
