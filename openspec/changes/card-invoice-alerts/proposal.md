# Aviso da fatura do cartão antes do vencimento

## Why
A fatura aparecia nos vencimentos do Início, mas não no sininho nem nos lembretes do celular, que
só cobriam dívidas cadastradas. O cartão é a dívida mais comum no Brasil, e um aviso ajuda mais
quando vem na hora e com o que fazer. A pessoa concordou com a proposta em 03/12/2026, depois de
uma pesquisa.

## What Changes
- Sininho: fatura que vence em até 5 dias, com o que falta pagar e se o saldo registrado nas
  contas cobre; se não cobre, quanto falta e o alerta do rotativo.
- Sininho: fatura vencida sem o pagamento completo registrado.
- Celular: lembrete mensal dois dias antes do vencimento de cada cartão.
- "O que vence esta semana?" mostra o que falta pagar, não o total de fatura já paga.

## Impact
- Regras em Go compartilhadas com Wasm (`internal/finance`), consultor e lembretes locais. Sem
  tabelas, dependências, rede ou movimentação de dinheiro.
- O saldo é o registrado pela pessoa. A comparação não conta parcelas e contas fixas do período.
