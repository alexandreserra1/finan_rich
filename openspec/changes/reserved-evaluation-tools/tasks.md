## 1. Implementação delimitada
- [x] 1.1 Converter exportação auditada com validação, proveniência e testes negativos.
- [x] 1.2 Preparar coletor opt-in e gate de stream, sem alterar o app.
- [x] 1.3 Testar transporte, erros, limites e replay somente com servidores falsos.
- [x] 1.4 Entregar proposta independente de casos/rubrica, modelo e erro residual.

## 2. Verificação e entrega
- [x] 2.1 Rodar Go/Python, make test, OpenSpec e affected; revisar segurança e qualidade.
  - 155 testes Python, Go/Wasm e race passaram. Três revisões independentes de engenharia
    aprovadas após regressões de gravação, erros recuperáveis e filtro de texto visível.
    Não representam revisão financeira do corpus ou aprovação humana da proposta.
- [x] 2.2 Abrir PR sem merge e enviar evidências ao Claude pelo Orca e ai-memory.
  - PR #98, sem merge; evidências e encaminhamento enviados. O CI deve validar o HEAD final.
- [x] 2.3 Ajustar orçamento de coleta e preservar diagnóstico de prazo com servidor falso lento.

## 3. Fora desta autorização
- [ ] 3.1 Revisão humana da rubrica e decisão do modelo/critério antes da coleta real.
- [ ] 3.2 Avaliação reservada real, revisão especializada e eventual decisão de treino.
