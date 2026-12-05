## Context

Audit do lock anterior: cross-spawn 7.0.6, glob 14.0.3, minimatch 11.0.4 e tar 7.5.22.
O registro npm agrega os alertas em quatro pacotes; o GitHub lista vários advisories.
Não confundir essas contagens nem inferir exploração do app.

## Decisions

Overrides limitados ao Capacitor CLI 8.6.2: cross-spawn 7.1.2, glob 14.0.6,
minimatch 11.0.8 e tar 8.0.2. Não usar audit fix --force nem atualizar para Capacitor 9,
que ainda declara tar 7 e exigiria outra migração.

Tar 8 remove callbacks, streams Node e a opção sync; exige Node >=22, como o CI atual.
Foram inspecionados os dois consumidores no CLI: util/template e util/spm usam somente
`await extract({file,cwd})`, API preservada. O teste executa a função real do CLI em
todos os cinco arquivos de modelo Android/iOS/Cordova, não uma imitação de seu contrato.
Sync e builds nativos continuam necessários antes de declarar compatibilidade completa.

As licenças dos quatro pacotes permanecem iguais às anteriores: MIT e BlueOak-1.0.0,
somente desenvolvimento. Não há novos pacotes no runtime nem mudança da allowlist do
produto; a auditoria de licenças do produto continua separada da auditoria npm completa.

## Validation

Auditoria anterior reprovada e teste de versões vermelho antes da correção; depois,
auditoria completa sem achados, extração real e regressão do workflow. CI deve executar
Android/iOS e os gates existentes sem omitir dev ou ignorar falhas.

Fontes: [migração tar 8](https://github.com/isaacs/node-tar/releases/tag/v8.0.0),
[advisory cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) e metadados
e integridades do registro npm, registrados no lockfile.
