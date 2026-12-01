## Context

O #78 foi integrado em 2616347. A conferência do Claude reproduziu corpus e checks,
mas encontrou 17 sobreviventes entre 27 operadores novos e repetição em `valid`.

## Decisions

Os testes chamam o guard específico e verificam o motivo da rejeição, sem depender da
triagem Python nem de outro guard que rejeite a mesma entrada por acidente. A seleção
única de lançamento ganha uma função pequena para testar livros com alvos ambíguos.
A checagem de injeção permite testar um payload externo mantendo o cardápio constante;
a entrada normal continua usando o gerador existente. Não se muda a regra de aceitação.

Cada split mantém quatro combinações distintas de personagem, local e ação. A correção
do exemplo de validação muda seu alvo e invalida o contexto antigo; pareceres anteriores
permanecem históricos. Os operadores são dados de teste, nunca comandos recuperados
da memória. Mutações usam cópias temporárias/overlay e limites explícitos.

## Non-goals

Não é sétima revisão especializada, aprovação humana, medida de qualidade de modelo,
autorização de treino ou alteração de regras financeiras do produto.
