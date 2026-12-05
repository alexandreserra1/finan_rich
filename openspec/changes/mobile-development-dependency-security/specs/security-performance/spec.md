## ADDED Requirements

### Requirement: Ferramentas mobile entram na auditoria de segurança
A validação do mobile MUST auditar dependências de produção e desenvolvimento,
sem omitir as ferramentas que participam do build.

#### Scenario: Dependência dev possui alerta alto ou crítico
- **WHEN** a auditoria encontra um alerta nesse nível no CLI ou nas suas dependências
- **THEN** o CI falha e não apresenta a instalação como aprovada para publicação

### Requirement: Migração transitiva preserva a extração do Capacitor
Uma troca de major do extrator MUST testar a API consumida pelo CLI real.

#### Scenario: Modelos Android e iOS são extraídos
- **WHEN** os arquivos fornecidos pelo Capacitor são extraídos pelo consumidor real
- **THEN** a extração assíncrona termina com arquivos e os builds nativos são validados
- **AND** testes não dispensam a revisão de licença ou a auditoria de vulnerabilidades
