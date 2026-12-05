## Why

O mobile tem alertas em quatro ferramentas transitivas de desenvolvimento. O CI usa
`--omit=dev` e, portanto, não as audita. Elas não fazem parte do runtime financeiro,
mas participam da cadeia de build e precisam de correção verificável.

## What Changes

- Fixar versões corrigidas somente na árvore do Capacitor CLI, sem atualizar o Capacitor.
- Auditar também dependências dev e testar a extração real dos modelos do CLI.
- Preservar versões do app, licenças do produto, dados e limites existentes de CI.

## Capabilities

### Modified Capabilities
- `security-performance`: auditoria da cadeia de build mobile.

## Impact

Manifestos npm, testes de ferramentas e CI. Sem alteração do runtime, credenciais,
versão publicada, arquivos gerados do Capacitor, modelo de IA ou infraestrutura.
