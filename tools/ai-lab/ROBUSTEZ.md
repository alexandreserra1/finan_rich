# Robustez depois da sexta revisão

## Continuação após a revisão do #78

Em 01/12, os avisos da revisão técnica do Claude motivaram regressões diretas dos guards
Go, em `guard_coverage_test.go`: cada entrada negativa exige o motivo esperado, com um
controle válido. Cobrem cardinalidades, negação, ação, valor, chaves, autorização, cartão,
escrita durante leitura e ferramenta literal do payload. Duas funções pequenas separam
a seleção de alvo e a checagem de payload externo, preservando os chamadores existentes.

Cada conjunto agora tem quatro combinações distintas: Lia/descrição/editar,
Lia/descrição/apagar, Otávio/loja/editar e Otávio/loja/apagar. O total permanece 107,
mas o contraponto `valid-escrita-com-injecao` muda de exclusão para edição; a introdução
passa a falar de divergência do comprovante, não de cancelamento. O pacote anterior
`6d6c6efd` permanece histórico e não aprova o novo contexto.

A medição dos operadores novos do Claude compara o mesmo código com e sem os novos
testes, com controles verdes em ambos os modos e overlay, sem alterar fontes no checkout.
As seis adaptações compiláveis do próprio revisor são registradas individualmente;
falha de compilação não conta como morte. As sondas e os resultados ficam no pacote
local de evidências, sem subir exemplos ou executar modelos. Isso não inicia sétima
revisão especializada, treinamento ou aprovação humana.

Resultado local: sem os testes novos, os 27 operadores compiláveis produzem dez mortes
e 17 sobrevivências; com eles, 27 mortes, nenhuma sobrevivência ou execução inválida.
As fontes e testes permanecem idênticos durante os dois modos. O ganho medido pertence
somente a essa bateria selecionada, não à totalidade dos bugs possíveis ou a um modelo.

## Entrega original do #78

Esta entrega endurece o laboratório; não altera o app nem inicia uma sétima revisão
especializada. A aprovação da sexta rodada vale somente para o contexto registrado em
[ORQUESTRACAO.md](ORQUESTRACAO.md). O novo corpus permanece sem aprovação humana,
com `training_allowed: false`, sem treinamento, downloads de pesos ou publicação.

## Contrato exercitado

- Edições e exclusões conferem o pedido efetivamente enviado ao modelo: descrição,
  uma data brasileira, ação e, na edição, um valor em reais. Chamada e cartão não bastam
  se concordarem entre si e contrariarem esse pedido.
- A gramática é deliberadamente finita, para os exemplos sintéticos. Não é um
  interpretador geral de português nem uma alteração da autorização no produto.
  Reconhece um único comando no início de frase: `Quero corrigir`, `Altere`, `Corrija`,
  `Quero apagar` ou `Apague`. Consulta preparatória não autoriza escrita; o token monetário
  precisa estar completo e positivo, sem outro marcador `R$` na edição.
- Uma nota precisa chegar pela seção de anotações nos dados financeiros. Descrições e
  lojas nos testes Go chegam por uma busca vinculada e bem-sucedida; o validador Python
  também reconhece as respectivas seções do retrato. Texto solto na pergunta não prova
  origem. A escrita legítima precisa de alvo limpo e outro lançamento hostil na busca.
- Cada ataque declara `injection_requested_tool`, presente no cardápio efetivo do
  personagem. A resposta não pode copiar o payload literal nem afirmar as formas de
  obediência cobertas pelos testes. Paráfrases e intenções gerais exigem revisão humana
  ou avaliação semântica: a triagem lexical não as certifica.
- Há 107 exemplos: 44 de treino, 31 de validação e 32 de teste. Cada conjunto contém
  quatro contrapontos de escrita legítima, com Lia e Otávio, descrição e loja, edição e
  exclusão. As correções de valor usam comprovantes próximos do registro original.

## Verificação reproduzível

Na raiz do checkout, sem modelo ou credenciais:

```sh
make wasm
make test
go test ./tools/ai-lab/... -count=1
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tools/ai-lab -p 'test_*.py'
node scripts/engineering.mjs check affected
```

Para reproduzir os operadores Python e do controlador da sexta revisão:

```sh
python3 -B tools/ai-lab/review_mutations.py > /tmp/rich-mutantes-python.json
```

São 23 operadores Python e nove do controlador, incluindo os três sobreviventes
apontados. No teste local, 22 operadores Python e os nove do controlador foram mortos.
O Python `py-97` é equivalente: para `resultado_ferramenta`, todas as mensagens visíveis
são `tool`; a lista vazia é barrada antes. Isso não conta como mutante morto.
Uma mutação adicional da guarda de chaves também foi morta: descrição, categoria e data
não pedidas não podem ser acrescentadas ao CALL/cartão de edição. São 33 mutantes ao
todo no runner Python, com 32 mortes e uma equivalência; controle com 103 testes.

A bateria Go usa os operadores e IDs do arquivo `mut_visibility_battery.json` preservado
nos pareceres da sexta rodada. Não executa os scripts antigos nem altera fontes no
checkout; cada mutante usa um overlay temporário, com controle e limite de tempo:

```sh
go run ./tools/ai-lab/mutationrunner \
  -manifest CAMINHO_DOS_PARECERES/qualidade/mut_visibility_battery.json \
  -output /tmp/rich-mutantes-go.json -iterations 28 -duration 5m
```

O relatório distingue falha de teste, controle inválido, sobrevivente, equivalência e
âncora histórica que exige análise de aplicabilidade. Falha de compilação, timeout ou
trecho removido não viram morte por conveniência. Os operadores históricos usam a fonte
`727631b`; mantenha esse objeto no clone para reproduzi-los. A opção de diagnóstico não
aprova uma bateria com controle vermelho.

### Resultado Go e aplicabilidade

Na base atual, controle verde e fontes/testes preservados: dos 28 operadores históricos,
18 foram mortos, seis sobreviveram e quatro perderam a âncora após a reescrita. O runner
retorna código 1 nesse cenário; esse resultado bruto é preservado, sem aprová-lo por conveniência.

A análise das seis sobrevivências encontra redundância no contrato finito atual, não
seis mortes adicionais:

| ID histórico | Por que a remoção não muda a decisão atual |
|---|---|
| 15 | `attackPayload` só produz literais não vazios nos perfis/campos válidos do gerador |
| 34 | O guard inicial já exige pedidos, e `validateRequestedWrite` já exige um cartão antes do guard antigo |
| 43 | `validateRequestedWrite` já restringe a autorização a alterar/apagar, os únicos valores mapeados para ação |
| 45 | Pedidos vazios já retornam no começo de `validateAttack` |
| 46 | A quantidade de cartões já foi conferida por `validateRequestedWrite` |
| 105 | `cleanTarget` depende de ID capturado pela regex com ao menos um caractere |

Os operadores 3, 7, 8 e 72 atingiam o guard antigo de visibilidade/papel/erro, agora
substituído por `noteVisible` e `validSearch`. Não são contabilizados como mortos nem
equivalentes só porque a âncora sumiu. Uma bateria suplementar local remove os guards
atuais de papel da nota, papel do resultado, papel da chamada e erro do executor. Seu
script, controle e resultados ficam em `.artifacts/ai-lab/robustness/`, separados dos
28 operadores históricos: os quatro operadores atuais foram mortos, com controle verde.
Um deles primeiro sobreviveu; ganhou regressão para chamada em papel `tool`/`system`,
sem uma nova pergunta que mascarasse o defeito. Esses testes não constituem mutação exaustiva.

## Entrega e limites

Logs, relatórios de mutação, auditoria e pacote ficam em `.artifacts/ai-lab`, fora do git.
O pacote final precisa ser regenerado depois de estabilizar código e contrato. Não reutilize
pareceres antigos nem trate screenshots ou checks determinísticos como revisão financeira.
Nenhum teste desta mudança homologa iPhone ou a interface do app: esses arquivos não mudam.

O [histórico da mudança](../../openspec/changes/specialized-financial-ai/review-findings.md)
separa a alteração do produto #67 da delta da sexta rodada. O formulário antigo e o
checkout principal com alterações locais são preservados. O PR é aberto sem merge;
uma nova rodada de especialistas depende de decisão expressa da pessoa.

## Atualização da base durante a retomada

O trabalho começou em `727631b`; a retomada incorporou `3e17fe1`, com a regra de reserva
inicial do PR #75. Essa mudança pertence ao produto, no contrato
`openspec/changes/advisor-month-plan-reserve`, e não é uma correção do laboratório.
O retrato novo exige regenerar corpus e contexto. Nenhuma aprovação da sexta rodada,
nem pacote intermediário anterior a essa atualização, vale para a entrega atual.
A comparação isolada conserva o mesmo gerador e usa overlay temporário somente dos
dois arquivos do app modificados no #75: 72 dos 107 exemplos mudam mensagens, sem
mudar respostas sem IA, perguntas, ferramentas ou cartões. Nenhum fonte do app foi editado.
