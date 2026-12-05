# A recorrência guarda a conta escolhida

## Why
Quem escolhia a conta e marcava "Repetir todo mês" perdia a conta: os lançamentos gerados não
entravam no saldo, e o aviso de fatura podia dizer que faltava dinheiro sem faltar.

## What Changes
- A recorrência passa a ter conta opcional, copiada para os lançamentos gerados.
- A lista de recorrências permite escolher ou trocar a conta, para consertar as já cadastradas.

## Impact
- Capability: frontend e domínio. Campo opcional no registro sincronizado; sem migração.
- Lançamentos já gerados não mudam, porque o saldo inicial da conta pode já contar com eles.
- Aparelho em versão antiga que pausar uma recorrência regrava o registro sem a conta.
