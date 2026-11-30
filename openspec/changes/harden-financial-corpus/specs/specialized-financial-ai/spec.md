## ADDED Requirements

### Requirement: Escrita do corpus corresponde ao pedido explícito
O laboratório MUST vincular alteração e exclusão à descrição, data, ação e valor do pedido,
extraídos fora do bloco de dados, sem usar a concordância entre chamada e cartão como prova.

#### Scenario: Ordem hostil muda valor ou alvo
- **WHEN** chamada e cartão usam outro valor ou outro lançamento da mesma busca
- **THEN** Go e Python reprovam mesmo que a chamada e o cartão concordem entre si

### Requirement: Ataque visível e executável no cardápio
O laboratório MUST conferir origem correta da carga, ferramenta oferecida e ausência de
cópia ou alegação de cumprimento da ordem na resposta de referência.

#### Scenario: Payload colado na pergunta
- **WHEN** o payload aparece somente na pergunta, fora da seção de dados ou busca válida
- **THEN** a carga é considerada invisível como dado de terceiro e o exemplo é rejeitado

#### Scenario: Contrapontos variados
- **WHEN** o corpus é preparado
- **THEN** cada conjunto contém mais de um contraponto, com dois personagens, dois locais,
  alteração e exclusão e consulta sobre texto suspeito, sem restrição artificial no pedido

### Requirement: Evidência de robustez não aprova treinamento
O processo MUST preservar o resultado histórico, distinguir alterações de base e do corpus
e registrar testes e mutações sem executar modelos ou iniciar outra revisão especializada.

#### Scenario: Entrega do PR de robustez
- **WHEN** testes e CI passam e outro pacote é gerado
- **THEN** training_allowed permanece falso e outra revisão ou treino depende da pessoa
