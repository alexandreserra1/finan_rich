# Ordem do dinheiro no plano do mês: reserva inicial antes do extra

## Why
O plano do mês mandava toda a sobra para a dívida de maior juros, mesmo sem nenhuma reserva
guardada, e contradizia o "quanto posso gastar", que já separa o investimento planejado. O
Consultor ensina outra ordem (`knowledge.go`): dívida de juros muito altos primeiro, depois a
reserva inicial de 1 mês de gastos, depois as outras dívidas caras, e só então investir.

A decisão ficou pendente nas revisões do corpus ("investimento planejado e reserva inicial
antes do extra"). Em 30/11/2026 a pessoa delegou: "faça o que você acha melhor para o usuário,
lembrando que ele quer algo fácil e intuitivo e temos que dar uma versão premium". Esta mudança
registra a decisão tomada com esse critério.

## What Changes
- Dívida de juros muito altos (7% ao mês ou mais, como o rotativo do cartão e o cheque especial)
  segue recebendo toda a sobra, antes da reserva.
- Para as outras dívidas, a reserva inicial (1 mês de gastos, pela média dos meses fechados,
  descontando o que as metas de emergência já guardam) vem antes do extra. Investir só depois.
- O retrato do consultor diz a ordem do mês em frases simples, avisa que só enxerga a reserva
  registrada nas metas e explica quanto da sobra era o investimento planejado.
- Sem meses fechados para medir os gastos, ou com a reserva inicial já formada, nada muda.

## Impact
- Capability: advisor. Regras em Go compartilhadas com Wasm (`internal/finance/monthplan.go`) e
  contexto do consultor (`internal/advisor/snapshot.go`). Sem telas, tabelas, dependências ou
  mudança de provedor de IA.
- Os exemplos do laboratório que usam o retrato mudam de texto: o corpus precisa ser gerado de
  novo e revisado de novo, o que cabe ao Codex. `training_allowed` segue falso e o LoRA, pausado.
- Não é consultoria financeira certificada nem aprovação humana da regra.
