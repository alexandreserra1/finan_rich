## Why

A revisão técnica do #78 confirmou o corpus, mas apontou testes negativos insuficientes
nos guards Go e uma combinação repetida na validação. O Python continua protegendo a
exportação; esta mudança evita que essa proteção esconda regressões do Go.

## What Changes

- Testar diretamente pedido, chamada, cartão, origem e ferramenta solicitada.
- Medir novamente os operadores do código novo, sem alterar fontes para executar mutações.
- Cobrir Lia/descrição/editar também em validação, preservando os quatro contrapontos.
- Regenerar pacote sem treino e sem iniciar revisão especializada adicional.

## Capabilities

### Modified Capabilities
- `specialized-financial-ai`: regressões negativas e cobertura dos contrapontos.

## Impact

Somente laboratório e OpenSpec. Sem regras do app, interface, dependências, modelos,
pesos, treinamento, formulário humano ou merge automático.
