# Plano do mês visível na tela de Dívidas

## Why
O plano do mês (reserva inicial, extra na dívida de maior juros e sobra) só aparecia no contexto
enviado ao Consultor. Quem não usa o Consultor não via a ordem do dinheiro. A pessoa aprovou o
cartão em 03/12/2026.

## What Changes
- Dívidas ganha o quadro "Plano de <mês>": uma frase com o que fazer, o motivo, a conta recolhida
  e os avisos. Só aparece com dívida em aberto.
- Um botão leva o extra sugerido para a simulação.
- O Início, quando não há estimativa por causa de dívida, leva a esse quadro.
- A composição do plano sai do consultor para `internal/finance`, usada pelos dois.

## Impact
- Capability: frontend. Regra em Go compartilhada com Wasm. Sem tabelas, dependências ou rede.
- O contexto do consultor não muda com este quadro.
- É estimativa com os registros; não é consultoria financeira certificada.
