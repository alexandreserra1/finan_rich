## Why

A pessoa quer uma IA própria da Rich, especializada em ajudar com gastos e finanças,
aproveitando modelos do Hugging Face, RAG e possível treinamento posterior. Pediu uma
documentação de arquitetura e execução antes de implementar.

Hoje existem conhecimento por assunto, ferramentas financeiras em Go, provedores locais
e de nuvem, anonimização e avaliações. Falta um experimento reproduzível que compare
essa base com recuperação documental e ajuste de modelo.

## What Changes

- Documentar o estado atual, os limites de confiança e uma arquitetura incremental.
- Propor modelos candidatos, preparação dos dados, avaliações, RAG e possível LoRA.
- Definir critérios de aprovação, tarefas e decisões ainda abertas.
- A etapa documental não instalou bibliotecas nem alterou o produto. O laboratório
  posterior avaliou o candidato e expôs defeitos no consultor. A implementação também
  alterou regras e textos do produto (plano mensal, recorrências, contexto e simulações).
  Essas correções foram separadas na mudança `advisor-month-plan-fixes`, capability
  `advisor`, PR #52. Não são requisitos da capacidade de laboratório.

Estado: **laboratório local autorizado**, demais etapas em proposta. Depois da entrega
documental, a pessoa autorizou preparar o laboratório e avaliar o Qwen3.5-4B. Isso não
autoriza a adoção definitiva do modelo, publicação, RAG em produção ou infraestrutura.

Depois do piloto, a pessoa autorizou preparar os exemplos supervisionados fictícios e
os conjuntos separados para um futuro ajuste LoRA. Essa etapa gera um corpus inicial
auditável, ainda sujeito a revisão humana e validação do runtime antes de treinar pesos.

Historicamente, em 26/11/2026, a terceira rodada independente no mesmo contexto da segunda terminou
`blocked`: 11 bloqueantes e 40 avisos, em `parallel_agents`. Ela substitui o parecer
sequencial anterior como resultado vigente. O treino LoRA está pausado por decisão da
pessoa: sem baixar pesos, treinar, publicar modelos ou subir dados. `training_allowed`
continua falso. Naquela etapa, a regeneração dependia das correções do Claude na main
e do aviso da pessoa antes da quarta revisão independente.

Em 30/11/2026, o resultado confirmado da sexta rodada, incorporada no PR #68 (`c2a63c0`),
é `revisao_ai_concluida`: três aprovações, zero bloqueantes e 25 avisos em `parallel_agents`,
somente para `30cc9d8fb72f98123cedec32d65ca6516084c216c3daec0f4616b5758327010d`.
O pacote revisado tem 98 casos (41/28/29). Isso não libera treinamento, não é aprovação
humana e não se transfere ao corpus agora modificado.

A pessoa autorizou robustez posterior no laboratório e OpenSpec, não uma sétima rodada
de especialistas. O recorte está em `openspec/changes/harden-financial-corpus/`: vínculo
finito do pedido de escrita à descrição/data brasileira/ação e único valor com `R$` na
edição; origem real do payload, compatibilidade com ferramenta oferecida, regressões e
mutantes. B passa de um para quatro casos por conjunto; o total previsto é 107 (44/31/32),
ainda sem nova exportação confirmada nesta subtarefa. Não se trata de NLP universal ou
prova de resistência de um LLM; detecção lexical e provedor roteirizado têm limites.

A mudança do produto #67 (`79282c4`) é anterior à delta da sexta rodada e deve ser
medida separadamente. Manifestos, contagens confirmadas e comparação intermediária
pendente estão em [review-findings.md](review-findings.md#fases-e-evidências-sem-misturar-o-app-67-com-a-sexta-rodada).
PR, CI e pacote ficam com a sessão principal após estabilizar os arquivos. Não alterar
skills, app, raiz ou DOCX antigo, nem executar modelos, treinamento ou revisão especializada
nesta subtarefa documental. A conferência é local, sem necessidade de navegador do app.

## Capabilities

### New Capabilities
- specialized-financial-ai: experimentação e validação da IA financeira, com isolamento
  de dados, rastreabilidade e integração às fronteiras existentes.

## Impact

Além da documentação, o laboratório isolado fica em `tools/ai-lab`, reutilizando os
testes do consultor sem trocar o provedor padrão. O histórico inclui correções no produto,
agora separadas na capacidade `advisor`; os demais defeitos do app cabem ao Claude.
Este recorte mantém ferramentas locais e contratos de dados/avaliação. Não pressupõe
migração de banco, serviço Python obrigatório nem adoção do candidato.

## Fora do escopo proposto

Treinar do zero; aprender automaticamente com conversas; compartilhar dados privados;
movimentar dinheiro; executar operações bancárias; recomendar compra e venda de ativos;
substituir as regras Go por respostas probabilísticas; prometer inferência gratuita ilimitada.
