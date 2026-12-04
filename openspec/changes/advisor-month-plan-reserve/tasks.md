## Implementação
- [x] Escrever os testes de domínio e de retrato antes da regra (falhavam pelo comportamento).
- [x] `PlanMonth` recebe a reserva inicial e reparte a sobra; `StarterReserve` soma as metas de emergência.
- [x] A reserva inicial só se mede com mês fechado (`ClosedTotals` cai para o mês corrente na conta nova e subestimaria).
- [x] O retrato diz a ordem do mês, avisa o que o app não enxerga e explica o investimento planejado.
- [x] Atualizar `docs/ARCHITECTURE.md`.
- [x] Conferir com o modelo local já instalado, nos três perfis, antes e depois.
- [x] `make test` e `node scripts/engineering.mjs check affected` passam; 13 mutações da regra nova, todas pegas pelos testes.

## Depois do merge
- [ ] Codex: o texto do retrato mudou; gerar e revisar o corpus de novo (`training_allowed` segue falso).
- [ ] Pessoa: mostrar o plano do mês numa tela (cartão no Início ou nas Dívidas)? Não bloqueia.

## Ajustes depois da sétima revisão do corpus (03/12/2026)
- [x] Contar as metas "Reserva inicial" e "Colchão financeiro" ou "de segurança".
- [x] Não prometer a reserva logo depois da primeira dívida quando há outra de juros muito altos.
- [x] Fazer a seção da reserva de emergência seguir a mesma ordem.

## Média de gastos da reserva (03/12/2026)
- [x] Deixar a amortização extra de dívida fora do gasto médio, com teste.
- [x] Manter a reserva reconhecida quando o anonimizador troca o nome da meta (achado do Codex no #86).
- [x] Dizer que a base da simulação mantém o total dos mínimos (achado da oitava revisão do corpus).
