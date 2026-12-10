## ADDED Requirements

### Requirement: Ações da conversa do Consultor
O Consultor SHALL permitir copiar o texto original de uma resposta e SHALL confirmar "Nova
conversa" na janela do app, sem `confirm()` do navegador.

#### Scenario: Copiar resposta
- **WHEN** a pessoa toca em "Copiar resposta" num navegador com a API de área de transferência
- **THEN** o texto original da resposta vai para a área de transferência e a tela avisa "Copiado"

#### Scenario: Sem API de área de transferência
- **WHEN** o navegador não oferece `navigator.clipboard`
- **THEN** o botão "Copiar resposta" não aparece

#### Scenario: Nova conversa
- **WHEN** a pessoa pede "Nova conversa"
- **THEN** uma janela do app pergunta antes de apagar, Cancelar e Esc mantêm a conversa e o foco volta ao botão

### Requirement: Parar a geração pelo computador
No navegador do computador, o Consultor SHALL oferecer "Parar", cancelar a requisição
e mostrar o texto parcial marcado como fora do histórico.

#### Scenario: Parar uma resposta longa
- **WHEN** a pessoa toca em "Parar" enquanto a IA escreve
- **THEN** a requisição é cancelada, o texto parcial aparece como "Interrompida", nada novo fica no histórico e a pergunta volta para a caixa

#### Scenario: IA na nuvem direto do celular
- **WHEN** a IA roda pelo Wasm do celular
- **THEN** o botão "Parar" não aparece

#### Scenario: App pareado ao computador
- **WHEN** a pergunta vai do app ao computador, onde o `fetch` nativo ignora o cancelamento
- **THEN** o botão "Parar" não aparece

#### Scenario: Clique duplo
- **WHEN** a pessoa clica duas vezes seguidas em "Parar" ou em "Enviar"
- **THEN** o segundo clique não reenvia nem cancela a pergunta

### Requirement: Onde a IA falhou
Os avisos de falta de IA SHALL dizer se a IA é deste computador ou da nuvem.

#### Scenario: IA local fora do ar
- **WHEN** a IA configurada roda neste computador e não responde
- **THEN** a resposta do app diz que a IA deste computador não respondeu

### Requirement: Tabela que rola
Tabelas da resposta mais largas que a tela SHALL mostrar um sinal visual de que rolam de lado.

#### Scenario: Tabela larga no celular
- **WHEN** a tabela passa da largura da mensagem
- **THEN** uma sombra na borda indica que há mais conteúdo para o lado
