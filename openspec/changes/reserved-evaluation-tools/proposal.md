# Ferramentas da avaliação reservada

Estado: ready-for-agent. Escopo confirmado pela pessoa em 05/12/2026.

## Why
O comparador reservado existe, mas faltam conversão auditável, coleta local com prova de
fim do stream e uma proposta de critérios independente das respostas do app. Não é
possível medir o erro residual nem justificar LoRA sem essas etapas.

## What Changes
- Converter exportações sintéticas para fixtures com proveniência e revisão pendente.
- Preparar coleta Ollama opt-in, com identidade local fixada, stream íntegro e replay.
- Testar somente com servidores/provedores falsos, sem executar modelos.
- Propor casos, rubrica, modelo-base e limiar de erro residual; não aprová-los pela pessoa.

## Capabilities
### Modified Capabilities
- `specialized-financial-ai`: preparação verificável da tarefa 5.2.6.

## Impact
Somente `tools/ai-lab` e contratos locais. Sem mudanças no app, banco, runtime de produção
ou dependências. O contexto anterior do corpus deixa de representar o laboratório novo.
Pacote de revisão só será gerado depois da integração. Não iniciar nova revisão, modelo,
coleta real, download, treino, publicação de modelo ou merge deste PR.
