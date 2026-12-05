# Vai dar até o próximo salário?

## Why
É a terceira prioridade aceita para o Consultor em 03/12/2026: saber antes se o dinheiro acaba
antes do salário, e em que dia.

## What Changes
- Cálculo em Go, exposto no WebAssembly, e um bloco no Início com o veredito e o dia a dia.
- Quando falta conta ou salário recorrente, o bloco diz o que falta e leva ao lugar certo.

## Impact
- Capability: frontend. Só leitura; sem tabelas, dependências ou rede.
- Depende da conta nas recorrências (mudança recurring-keeps-account).
