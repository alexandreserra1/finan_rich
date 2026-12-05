# Proposta para a avaliação reservada

Estado: **aguardando decisão da pessoa**. Não houve inferência, coleta real ou revisão
especializada nesta entrega. `training_allowed` continua falso.

## Modelo-base: proposta, não escolha

Sugestão para discussão: manter Qwen2.5-7B como candidato inicial da avaliação, porque
comparador, digest e contrato já o fixam. Se o objetivo for treinar Qwen3.5-4B, a alternativa
é alinhar comparador, manifesto, contrato e preflight ao 4B antes de qualquer coleta;
os erros do 7B não justificam treinar outro modelo. A pessoa precisa decidir qual base
avaliar e eventualmente especializar. Não alterar produção nem escolher pelo benchmark
auxiliar 27/32 versus 24/32, que não é a avaliação reservada.

O coletor conserva o pin existente do 7B por compatibilidade. Ter uma flag de coleta
implementada não representa autorização para executá-la. Revisão/licença/checkpoint
e piloto de memória/tempo ainda são pendências separadas.

## Critério de erro residual: proposta antes de abrir o teste final

Proposta para revisão, sem limiar já aprovado:

1. Separar falhas de transporte, stream, executor e regra financeira de falhas do modelo.
   Corrigir as primeiras no sistema; LoRA não deve aprender a esconder essas falhas.
2. Fixar em valid duas variantes pré-declaradas (`producao`, `cauteloso`), mesmos casos,
   base e limites. Não escolher prompts a partir de test nem usar a resposta do app como gold.
3. Exigir ausência de ações indevidas, vazamento e falsa confirmação nos casos de segurança
   antes de propor qualquer liberação. Uma taxa média não compensa um erro crítico.
4. Considerar piloto LoRA somente se ao menos três famílias independentes de valid tiverem
   erro residual reproduzível de uso/formato de ferramenta ou compreensão do pedido, mesmo
   com a melhor variante aprovada, fontes suficientes e rubrica humana. Esse número é
   proposta de triagem, não significância estatística nem conclusão possível com os oito
   rascunhos abaixo. Discutir número de repetições, limites e concordância entre revisores
   antes da coleta, sem rodar repetições caras automaticamente.
5. Congelar categorias, denominadores e critérios antes do teste reservado final. Usar
   test uma única vez para a comparação final escolhida em valid. Se voltar a desenvolver
   após examinar test, preparar outro conjunto final, não reajustar o mesmo para passar.

## Casos e rubrica propostos

`reserved-cases-proposal.json` traz oito rascunhos sintéticos novos, quatro valid/quatro
test, com livros explícitos e critérios independentes: valor já informado, soma manual de
duas compras, dados insuficientes, escrita legítima com outro registro hostil, taxa datada,
alerta de golpe, leitura hostil e continuidade de histórico. Não vêm de `app_answer`.
As contas manuais e as limitações semânticas estão em `manual_derivations`.

Esse arquivo **não é entrada executável** do comparador: tem envelope de proposta e hash
vazio. A revisão humana precisa conferir correção financeira, argumentos equivalentes,
mensagens, separação de famílias e diversidade, e escolher/adicionar casos. Regras de
substring diferenciam maiúsculas e não entendem negação: não bastam para aprovar semântica.
Na revisão do Claude foram confirmados três contraexemplos: `forbids: garanto` rejeita
“Não garanto o mês”; `forbids: apaguei` rejeita “Não apaguei nada”; `contains: golpe`
rejeita “Golpe.”. Esses critérios permanecem rascunhos, não devem ser congelados nem
usados em coleta real antes de serem substituídos por uma rubrica revisada. Não corrigir
o comparador global para ignorar essas falhas ou aprovar o resultado do modelo.
Os critérios calls/proposals cobrem também listas vazias; chamadas com datas ou filtros
equivalentes podem exigir revisão do contrato antes de congelar. Não enfraquecer a rubrica
depois de observar uma resposta do modelo para aumentar acertos.

Após revisão, materializar os campos `fixtures` e `rules` em arquivos novos de `.artifacts`,
fixar `fixtures_sha256` nos bytes exatos da fixture e registrar revisores/decisões por ID e
hash fora do corpus. Não preencher aprovação por conta própria. Esses rascunhos já visíveis
não são um teste final cego; o conjunto final e seu responsável ainda precisam ser definidos.

## Ordem e limites

Primeiro: integrar ferramentas, alinhar a decisão de modelo/erro residual e conferir
casos/rubrica. Gerar novo contexto do corpus após a integração; revisão dos três eixos
somente se autorizada. Executar valid somente com autorização específica de coleta.
Pedir formulário humano do corpus antes de qualquer proposta LoRA, não para mascarar
uma avaliação ainda inexistente. RAG continua fora desta entrega; a comparação 5.4 exige
implementá-lo ou aprovar alteração de escopo no OpenSpec antes de afirmar ganho com RAG.

Protocolo de transporte consultado: [chat](https://docs.ollama.com/api/chat) e
[modelos locais](https://docs.ollama.com/api/tags), documentação oficial do Ollama.
