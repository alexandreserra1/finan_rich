## ADDED Requirements

### Requirement: Conversão preserva o estado inicial auditado
O conversor MUST verificar o manifesto e preservar somente casos sintéticos de valid/test,
com campos explícitos e proveniência, sem usar respostas como gabarito.

#### Scenario: Histórico não exportado explicitamente
- **WHEN** a auditoria contém conversa anterior mas não fornece histórico inicial explícito
- **THEN** o conversor recusa o caso e pede nova exportação ou revisão do histórico
- **AND** não reconstrói histórico, dinheiro ou datas a partir do transcript

#### Scenario: Exportação íntegra sem histórico
- **WHEN** os casos selecionados têm estado inicial explícito e fontes íntegras
- **THEN** a saída nova contém fixtures, hashes de origem e revisão humana pendente
- **AND** nenhum item de treino é movido ao conjunto reservado

### Requirement: Coleta local exige fim íntegro e autorização distinta
O coletor MUST exigir opt-in próprio, verificar modelo/digest/origem local e bloquear
proxy, redirecionamento e rotas de download. Testes desta entrega MUST usar servidor falso.

#### Scenario: EOF ou limite de geração
- **WHEN** o stream termina sem done verdadeiro, informa length, erro ou conteúdo após o fim
- **THEN** a rodada é incompleta e não aprova texto parcial nem fallback como resposta do modelo

#### Scenario: Rodadas reais do consultor
- **WHEN** o consultor chama ferramentas ou tenta novamente dentro dos limites
- **THEN** a coleta preserva hashes dos pedidos após wrapper e todas as rodadas para replay
- **AND** não aplica propostas nem grava o livro

#### Scenario: Orçamento de coleta e diagnóstico de interrupção
- **WHEN** a coleta possui muitos casos ou vence o prazo global
- **THEN** seus padrões e tetos são distintos dos modos app/replay e consideram o tamanho do split
- **AND** diagnóstico parcial é salvo como incompleto e reprovado somente se fontes e reservado permanecerem íntegros
- **AND** a interrupção não inicia novas chamadas de modelo nem reduz o denominador

### Requirement: Critérios e modelo permanecem propostas até revisão
O laboratório MUST distinguir infraestrutura testada de avaliação executada e não
preencher aprovação humana, liberar treinamento ou escolher automaticamente modelo-base.

#### Scenario: Entrega das ferramentas sem inferência
- **WHEN** os testes com servidor falso passam
- **THEN** casos, rubrica, modelo-base e critérios de erro residual continuam propostas
- **AND** training_allowed permanece falso e o teste reservado final não é executado
