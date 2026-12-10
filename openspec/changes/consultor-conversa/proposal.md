## Why

A primeira rodada (PR #104) deixou as respostas do Consultor legíveis. Ainda faltam quatro
pontos da conversa:

- não dá para copiar uma resposta;
- a tabela larga do celular não mostra que rola;
- "Nova conversa" usa o `confirm()` do navegador, fora do padrão do app;
- quando a IA falha, a tela não diz se o problema está na IA deste computador ou na nuvem.

Também não há como parar uma resposta longa.

## What Changes

- Botão "Copiar resposta" com o texto original da resposta, pela API de área de
  transferência do navegador. Some onde ela não existe.
- Sombra discreta nas bordas da tabela que rola de lado, só em CSS.
- "Nova conversa" pede confirmação na janela do app (`.modal` com `openModal`). A operação
  continua a mesma: apaga a conversa inteira.
- A falta de IA diz onde a IA roda: neste computador, ou na nuvem.
- "Parar" durante a geração, só no caminho que passa pelo computador (`/api/chat`). Ali,
  cancelar a requisição já cancela a IA, e o servidor não grava a pergunta nem a resposta.
  Na IA pela nuvem direto do celular (`advisor.wasm`), não há como cancelar sem mudar o
  contrato do Wasm: fica como proposta.

## Capabilities

### Modified Capabilities
- frontend: ações da conversa do Consultor e estados de indisponibilidade da IA.

## Impact

Só `internal/web/static/js/pages/advisor.js`, `internal/web/static/app.css` e
`e2e/consultor.test.mjs`. Não muda Go, prompts, dados enviados à IA, histórico salvo,
regras financeiras nem o antifraude. `training_allowed=false`.
