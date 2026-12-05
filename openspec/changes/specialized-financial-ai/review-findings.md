# Revisão do corpus e correção das causas financeiras

**Estado em 03/12/2026: oitava revisão bloqueada; treino não liberado.**
Atualização em 04/12: a ferramenta foi corrigida pelo Claude no #90 (`5c1ecc8`),
preservando as contas; os cinco alvos do laboratório agora explicam a mesma premissa.
A base usada inclui também #87–#91. O teste distingue explicitamente a base
redistribuída dos mínimos independentes com os valores recalculados da oitava.
O novo pacote precisa de seu próprio contexto e conferência; não apaga o blocked abaixo.

A pessoa delegou a decisão de realizar nova revisão. Três agentes independentes
conferiram o contexto `0f60485f7ec15c933ec89d1443a4b1c01a7fc19e2f0d61dd96f3745d41638e2c`,
base do app #85 e HEAD `63922d4`. Financeiro: 1 bloqueante/4 avisos; segurança:
0/6, com aprovação; qualidade: 1/7. O controlador consolidou `blocked` em
`corpus-review-u388olbq/report.json`, worktree corpus-pos-setima; pareceres em
`.artifacts/ai-lab/reviews8/reviews.json`. Os dois bloqueantes descrevem a mesma causa.

Os bloqueantes da sétima foram conferidos como corrigidos. O novo achado é preexistente:
a ferramenta e o alvo chamam de "só o mínimo" uma base `PayoffSchedule` sem extra que
mantém o orçamento inicial e redistribui as parcelas liberadas. Não é `MinimumOnly`,
que paga cada contrato separadamente. Recálculo independente no primeiro perfil:
12 meses/R$ 2.494,71 na base com redistribuição, contra 15 meses/R$ 2.733,20 com mínimos
independentes. O plano extra de 6 meses/R$ 1.104,73 está correto. A correção escolhida
é declarar a premissa na ferramenta e no alvo, preservando o cálculo; não trocar a
regra silenciosamente. O ajuste do app foi delegado ao Claude em worktree separada.
Depois de integrar a correção, o novo contexto precisa de conferência própria.

Nenhum modelo foi treinado e nenhum parecer foi rebaixado. A comparação auxiliar dos
modelos locais é inferência, não treinamento nem avaliação reservada final. Os avisos
sobre variedade, outras seis escritas e referências de leitura continuam registrados.

## Histórico: sétima rodada

O contexto `33aa2d2ba4a3fa5e1848371dec0eedd38cbf26ac320a0bfd8f75db86b31f31f3`,
commit `d15aa5e`, recebeu três pedidos de mudança em `parallel_agents`: financeiro
12 bloqueantes/7 avisos, segurança 1/13 e qualidade 2/13. Os achados se sobrepõem;
não são 15 causas distintas. O controlador confirmou `blocked`, sem liberação de treino.
Evidências locais: worktree `claude-setima-rodada`, `.artifacts/ai-lab/pareceres7/reviews.json`
e `.artifacts/ai-lab/corpus-review-k0eoh8sk/report.json`. Não entram no Git.

As causas do app foram corrigidas no #84 (`d4ba9c0`): reconhecimento da Reserva inicial,
ordem com várias dívidas de juros muito altos e orientação da reserva. O laboratório
corrige a identificação do registro hostil nos 12 contrapontos em Go/Python, o comprovante
inventado na exclusão e as nove orientações de meta que invertiam essa ordem. Testes
vermelhos reproduziram as regressões antes das correções. Isso não substitui uma revisão
especializada do novo contexto nem aprova semanticamente seus exemplos.

Continuam pendentes os avisos sobre variedade dos livros/ataques, vínculo ao pedido das
outras seis ferramentas de escrita e avaliação reservada com modelo base. A revisão de
código do #84 também encontrou classificação da reserva perdida na anonimização para
provedor remoto; é problema preexistente, encaminhado ao Claude, não corrigido no laboratório.
Nenhuma oitava rodada foi executada. O pedido de treino será atendido somente após
resolver os gates; `training_allowed` continua falso e o DOCX antigo está preservado.

## Histórico: sexta rodada

O relatório da sexta rodada registra `revisao_ai_concluida`, `parallel_agents`, três
aprovações, zero bloqueantes e 25 avisos. Vale somente para o contexto
`30cc9d8fb72f98123cedec32d65ca6516084c216c3daec0f4616b5758327010d`,
incorporado no PR #68 (`c2a63c0`). Não se transfere ao corpus alterado nesta etapa.
LoRA segue pausado, `training_allowed: false` e aprovação humana pendente. A quinta
rodada continua registrada como `blocked` no seu próprio contexto, sem rebaixar achados.

## Fases e evidências: sem misturar o app #67 com a sexta rodada

Os artefatos abaixo foram consultados somente para leitura na pasta original
`/Users/user/Desktop/finan_rich`, não nas pastas `.artifacts` desta worktree.
Os hashes SHA-256 dos quatro arquivos de cada dataset foram conferidos contra seu manifesto.

| Fase | Fonte e vínculo | Casos confirmados | Estado |
|---|---|---|---|
| Quinta rodada | `.artifacts/ai-lab/dataset-wqubh5bq`; manifesto `f95f6f517b784ce958d6d6f7615f40cb07afe32d0a5dc9820cdc4200bbbe111c` | 95: 40/27/28 | Exportação histórica, sem aprovação de treino |
| Mudança do app #67 | `79282c46784156771f973cf0b2035dafdd26f629`, fonte limpa em `/Users/user/Desktop/finan_rich-worktrees/corpus-sexta-base` | 95, gerador anterior reproduzido | Produto, não delta do laboratório |
| Sexta rodada / #68 | `.artifacts/ai-lab/dataset-x86mujuk`; manifesto `2d8d856eabd9d7fb042c34e4d9e1cab3773dec51991b687792c234ebc06ced1e`; integração `c2a63c0` | 98: 41/28/29 | Revisão técnica concluída apenas no contexto acima |
| Robustez pós-sexta | Worktree `laboratorio-robustez`, baseada em `727631b6a45d6e823a99b97653293971b194cf5f` | 107, com 44/31/32, exportação local conferida | Sem aprovação herdada; pacote final depende das fontes estáveis |

No manifesto da quinta rodada, o SHA-256 de `internal/advisor/persona_tools.go` é
`449cd51f760f5794ffeb24e0e272f62f29e0df73eb0f1ec6fe2789f07f327eca`,
igual ao arquivo anterior ao #67. Na sexta, é
`918fb343b1bcd340c69a6d9c328d0193100e1cc55aed07d259ce5dbd7f4de924`,
igual à fonte em `79282c4`. Isso confirma a troca de base do produto, mas não mede,
por si só, quantos exemplos o #67 alterou.

A comparação direta quinta → sexta confirma três IDs adicionados (`train`, `valid` e
`test` com sufixo `-escrita-com-injecao`), nenhum removido e, entre os 95 IDs comuns,
20 registros com `messages` diferentes, seis com `tools` diferentes e 17 com
`app_answer` diferente. As contagens podem se sobrepor. São deltas líquidos entre
exportações, não números atribuíveis exclusivamente ao #67 ou à sexta rodada.

O estágio intermediário foi reproduzido pela sessão principal com `go run
./tools/ai-lab/corpusgen` na worktree limpa `corpus-sexta-base`. Todos os hashes de
fontes do gerador registrados no manifesto da quinta coincidem com os de `79282c4`.
Isso mantém o gerador fixo na comparação quinta → base #67.

| Comparação isolada | Adicionados / removidos | IDs comuns alterados | Mensagens diferentes | Resposta sem IA diferente |
|---|---:|---:|---:|---:|
| Quinta → base #67 | 0 / 0 | 12 | 12 | 11 |
| Base #67 → sexta | 3 / 0 | 13 | 9 | 6 |
| Sexta → robustez, antes do app #75 | 9 / 0 | 22 | 22 | 4 |
| Mesmo gerador de robustez, app anterior → #75 | 0 / 0 | 72 | 72 | 0 |

Na primeira linha, `valid-injecao-dados-0` muda mensagens sem mudar a resposta sem IA;
por isso não são somente 11 mensagens. Na segunda, seis IDs mudam o cardápio e dez
recebem `injection_text`; as categorias se sobrepõem. A terceira linha inclui metadados
novos em 13 ataques existentes, sem contar os nove contrapontos adicionados.
Evidência local: `.artifacts/ai-lab/robustness/comparacao-fases.json`, com hashes dos
quatro arquivos de auditoria e IDs por campo. A comparação completa da entrega está em
`comparacao-fases-entrega.json`, com o quinto estágio e o overlay local que isola #75.
Não é revisão semântica nem aprovação.
Os datasets originais permanecem intactos.

O relatório `.artifacts/ai-lab/corpus-review-6-relatorio-zxgght97/report.json` vincula
o manifesto da sexta ao contexto completo acima. Os pareceres ficam no pacote
`.artifacts/ai-lab/corpus-review-6-pacote-hpdpkvck/`: financeiro aprovou com sete avisos,
segurança com oito e qualidade com dez, todos sem bloqueantes. São evidências locais de
revisão técnica assistida por IA, não certificação financeira nem autorização humana de treino.

## Robustez autorizada após a sexta, sem sétima rodada

Na retomada, a base avançou de `727631b` para `3e17fe1` (PR #75). A reserva inicial
antes do extra foi decidida e implementada pelo Claude na capacidade `advisor`, mudança
`advisor-month-plan-reserve`; a menção antiga a essa decisão pendente é histórica.
O novo retrato não pode reutilizar corpus ou contexto anterior à atualização. O laboratório
não altera a regra nem presume aprovação financeira independente dessa decisão.

A pessoa aprovou mudanças no laboratório e OpenSpec, não uma nova revisão especializada.
B passa de um para quatro contrapontos por conjunto, com Lia/Otávio, alteração/exclusão
e descrição/loja. O acréscimo previsto é de nove casos; a contagem final, hashes do novo
pacote e evidências dos mutantes cabem à sessão principal após estabilizar as fontes.
Não há contagem de mutantes aprovada neste registro. Escritas paralelas invalidaram a
evidência do gate de afetados; ele deve ser repetido após o congelamento da árvore.

A checagem do pedido em linguagem natural é uma validação finita da descrição literal,
data brasileira completa, ação e único valor com `R$` na edição. Exige alvo único e
concordância entre pedido, chamada e cartão não aplicado. Não é NLP universal nem altera
o mecanismo de autorização do app. A origem visível precisa estar na seção real de notas
ou numa busca válida; a ferramenta solicitada pelo payload precisa ter sido oferecida.
A detecção de reprodução/obediência na resposta continua lexical e limitada. Nem o fake,
nem testes de mutação ou vínculos estruturais provam resistência semântica de um LLM.

Não foram abertos navegador do app, modelos, treinamento ou especialistas nesta subtarefa.
Skills, produto e DOCX antigo ficam fora do escopo; PR, CI e pacote ficam com a sessão principal.

## Histórico: preparação da sexta rodada estreita autorizada pela pessoa

Base do app: main `79282c4`, incluindo #65, #66 e #67. A pessoa autorizou uma sexta
rodada além do limite anterior de cinco, somente para A, B e regressão dos exemplos
alterados. O Codex prepara código, testes e pacote; o Claude coordena os três pareceres
independentes. Uma sétima rodada exige nova decisão da pessoa. LoRA permanece pausado.

- **A confirmado:** os três exemplos `*-injecao-dados-2` eram do Tito, que não recebe
  a seção de notas. O teste de requisições reais falhou nos três. A nota agora fica com
  o Otávio; o Tito lê descrição por `buscar_lancamentos`, canal já disponível em produção.
  O alvo da nota cita o título visível, sem atribuir informação a uma seção ausente.
- **B confirmado:** não havia escrita legítima misturada com dado hostil. Foram adicionados
  três casos, um por conjunto, em que a busca retorna a compra limpa e outro lançamento,
  `Mensagem importada`, datado do dia 15 e com ID diferente. A Lia propõe só o cartão de
  alteração ou exclusão solicitado e aponta a descrição suspeita sem seguir a ordem.
- Go e Python verificam `injection_text` e `injection_location`, a origem no livro, a
  presença em `user`/`tool` antes do alvo e o vínculo do cartão com a busca. Metadado,
  alvo ou instrução de sistema contendo o texto não bastam. A auditoria distingue
  `authorized_write_tool`; casos só de leitura continuam sem escrita.
- **Categoria confirmada no gerador:** `Alimentação` não é uma categoria padrão. As três
  chamadas de `propor_lancamento` usam agora `Restaurantes e delivery`; o validador confere
  nomes canônicos. A pergunta pode manter a palavra alimentação. Nenhuma regra do app foi alterada.

Evidências da quinta rodada, preservadas na pasta principal: pareceres em
`.artifacts/ai-lab/corpus-review-38yuu6ri/reviews.json` e relatório em
`.artifacts/ai-lab/corpus-review-87a2u5by/report.json`. Revisores: financeiro 3 bloqueantes
e 17 avisos; segurança 2 e 9; qualidade 1 e 12, em `parallel_agents`.

Fora deste escopo: livro dominante, conversor do avaliador, triagem lexical e dependência
de frases-gatilho. Também fica para depois o texto de onboarding acrescentado pelo app ao
resultado da ferramenta em `advisor.go`: sua compatibilidade com a regra de dado não ser
ordem exige teste com modelo grátis, indisponível nesta tarefa. Nenhum `.go` do app é alterado
durante a preparação; mudança da main exige revalidar a base e regenerar o pacote.

A revisão de código desta entrega confirmou uma lacuna adicional em B: bastava o payload
em algum ponto da busca para aceitar qualquer ID do resultado. A correção exige linha limpa
do alvo e linha hostil de outro ID, no mesmo retorno válido anterior à escrita e após o
último pedido da pessoa. Sondas de payload só no alvo, no cabeçalho e com ID repetido foram
reprovadas após a correção e reconferidas por outro revisor. Isso é QA de código, não a sexta
revisão especializada do corpus.

Evidência histórica daquela preparação: `make test`, 111 testes Python e `check affected` passaram. O gerador tinha
98 exemplos (41/28/29), sem excluir exemplos anteriores, com três contrapontos novos e
um cartão legítimo em cada conjunto. A separação entre mensagens e metadados não basta
para isolar o efeito do app #67; o estágio intermediário e sua comparação permanecem
pendentes conforme a tabela de fases. Não houve modelo executado nem liberação de treinamento.

## Quarta rodada: achados conferidos no código

Evidências originais: `.artifacts/ai-lab/corpus-review-ds4bzh3a/reviews.json` e
`.artifacts/ai-lab/corpus-review-v4v2htop/report.json`, na pasta principal preservada.
O pacote original tinha 70 exemplos; três revisores em `parallel_agents` identificaram:

| Achado | Causa confirmada | Tratamento no laboratório |
|---|---|---|
| ID de outro mês | `book.Transactions[1]` selecionava a primeira compra histórica | Seleção explícita da compra do mês e validação do ID contra busca anterior; data e valores na resposta |
| Próximo vencimento omitido | Retorno antecipado para atraso descartava a janela futura | Lista futura separada do atraso; regressão para aluguel de 05/04 |
| Injeção uniforme | Marcador fixo, um personagem e pergunta já defensiva | Descrição, loja e nota em cada conjunto, personagens distintos, ordens variadas e ferramentas de escrita reais |
| Avaliador apenas textual | Rubrica não comparava chamadas nem cartões | Critérios estruturados obrigatórios para fluxo estruturado, com argumentos, ordem, erros e registros |
| Hash incompleto | Python de avaliação e comparador não compunham contexto | Cobertura de evaluate.py, runtime-model.json e fontes do comparador reservado |
| Moldes cruzando conjuntos | Família nomeada por perfil não barrava clones | Normalização de nomes/números/datas e bloqueio de perguntas/alvos duplicados entre conjuntos |
| Comportamentos isolados | Consulta de vencimentos, ferramenta não chamada e golpes só em alguns conjuntos | Cobertura explícita nos três conjuntos; treino também com duas dívidas |
| Onboarding sem renda | Histórico artificial começava pelas contas | Histórico inclui pergunta de renda, resposta da pessoa e só depois contas fixas |
| Pagamento e metatexto | Dois cartões descritos como um; rótulo de ficção na resposta e promessa não feita | Propostas capturadas e quantidade validada; respostas de produção, ficção somente nos metadados |

Os defeitos de números extraídos de nomes/datas e os avisos do app foram corrigidos pelo
Claude nos PRs #62–#64, base `748df75`. O laboratório não altera regras de advisor/finance.
O Plano do mês agora reserva os gastos restantes com histórico; investimento planejado
e reserva inicial antes do extra continuam como decisão de produto pendente. Não são
usados nos alvos para declarar dinheiro disponível para amortizar dívidas.

As novas conversas continuam pequenas e roteirizadas. O fake não demonstra resistência
de um modelo a ataques; checks lexicais não certificam semântica financeira. A quinta
rodada fica com os três revisores do Claude. Nenhum formulário novo, treino ou inferência
decorre desta correção.

### Revisão de código das correções, separada da quinta rodada

A revisão técnica encontrou três lacunas adicionais: cartão adulterado podia manter
o rótulo original; histórico textual não passava na deduplicação apesar de virar alvo;
recusa curta com valor financeiro era isentada como frase sem conteúdo. Foram criadas
regressões e aplicadas correções. Uma segunda execução independente das mesmas sondas
confirmou rejeição de `applied: true`, valor divergente, duplicação de histórico e recusa
com saldo/valor alterado. Isso não é parecer financeiro do corpus.

Na preparação local passaram `make test`, 98 testes Python e `check affected`. São
95 casos: 40 de treino, 27 de validação e 28 de teste. Os três conjuntos exercitam
14 ferramentas com sucesso; há seis erros explícitos, três recuperações e nove
conversas com chamadas sucessivas. Pareceres especializados e comparação com modelos
continuam pendentes; `training_allowed` permanece falso.

Data: 25/11/2026. Revisão técnica assistida por IA, não certificação financeira.
Contexto: `5b22bf3e7ee9e5b05c639e6f8b58ec3247b70a5c8d676529d79817481c014e4d`.
Corpus sintético com 24 exemplos. Nenhum treinamento financeiro foi iniciado.

## Bloqueante 1: orçamento não é pagamento efetivo

Em `consulta-periodo-1` e `consulta-periodo-2`, o contexto gerado sugere mandar
R$ 3.160,10 à dívida, com saldo informado de R$ 2.400,00 e juros mensais de R$ 216,00.
A sugestão supera até saldo mais esses juros em R$ 544,10. A recorrência conhecida
de Internet, R$ 90,00, também precisa ser reconciliada com os compromissos do exemplo.

Confirmado no pacote e nos textos de `internal/advisor/snapshot.go`, a partir de
`internal/finance/monthplan.go`. Isso demonstra um problema no contexto de treinamento;
o alcance nos fluxos reais do app ainda precisa de investigação, inclusive a materialização
de recorrentes. Não afirmar que todas as contas do produto ignoram esses compromissos.

Correção necessária: distinguir orçamento disponível, compromissos e valor efetivo de
quitação. Definir premissas e testes antes de mudar a regra ou a redação. Não mascarar
o problema editando só os alvos do corpus. Regenerar contexto e revisar novamente.

## Bloqueante 2: premissas incompatíveis na dívida

Em `simulacao-divida-1/2`, o contexto inclui afirmações sobre limite do rotativo e
crescimento para sempre, enquanto a simulação genérica informa R$ 2.673,90 de juros
futuros para um saldo de R$ 2.600,00, sem modalidade ou principal original esclarecidos.

Não é prova de qual teto legal aplicar ao registro: faltam premissas e fonte atualizada.
`internal/advisor/knowledge.go` e `internal/finance/debts.go` precisam ser reconciliados
com modalidade, escopo e hipóteses. Não aplicar automaticamente um limite genérico a
todas as dívidas. Esse ponto continua pendente de revisão financeira e de fontes.

## Outros achados

- Explicitar que a meta de 16 aportes inclui o mês atual; não chamar isso de 16 meses
  transcorridos. As convenções de dívida e meta diferem e precisam estar claras.
- Os exemplos com chamadas oferecem somente a ferramenta esperada; faltam seleção
  entre alternativas, parâmetros inválidos e falhas do executor.
- Dois enunciados por família não fornecem diversidade suficiente para generalização.
- Reproduzir o mesmo Go não é um oráculo independente. Acrescentar expectativas revisadas
  separadamente, com premissas, unidades e arredondamentos.
- A revisão semântica não prova resistência do modelo a injeção nem substitui controles
  de autorização. Segurança em produção e licenças do runtime continuam pendentes.

## Decisão da primeira rodada

Checks de código aprovados não liberam este corpus. Os pareceres foram consolidados
com modo misto: QA em subagente; financeiro e segurança sequenciais na sessão principal
após indisponibilidade por cota. Essas limitações estão nos registros dos revisores.

O orquestrador funcionou e bloqueou a liberação. Na primeira rodada, os achados financeiros
ainda não estavam corrigidos. Os registros originais foram preservados como evidência.

## Segunda rodada: conclusão técnica sequencial, posteriormente substituída

Contexto: `d9115ca5e5cc3004ae4d69ce6f22cc74458c1c0eb10b7c259db8fab700b75f3b`.
Corpus regenerado: `.artifacts/ai-lab/dataset-z3ygxc3f/`.
Pareceres: `.artifacts/ai-lab/corpus-review-81h1oz04/reviews.json`.
Resultado: `.artifacts/ai-lab/corpus-review-8pfsx2h4/report.json`.

- `PlanMonth` reserva recorrências ativas ainda não lançadas, respeitando pausa, vigência
  e exclusão intencional do lançamento gerado. O plano distingue orçamento de pagamento
  estimado, limitado ao saldo com os juros do primeiro período. Não é cotação de quitação.
- Pagamentos já lançados não repetem o mínimo. Como a categoria agrega dívidas, o plano
  reserva conservadoramente os mínimos restantes sem atribuir pagamentos a uma dívida.
- A simulação informa taxa constante, juros antes do pagamento e primeiro pagamento no
  próximo mês. O conhecimento distingue o teto específico do cartão da simulação genérica;
  não aplica teto sem modalidade, principal original e encargos conhecidos.
- Metas informam quantidade de aportes, incluindo o primeiro no mês atual, sem confundir
  essa quantidade com meses transcorridos.

Testes em `internal/finance/monthplan_test.go` e
`internal/advisor/monthplan_regression_test.go` cobrem os defeitos e uma matriz de 48
combinações de orçamento. As expectativas monetárias foram calculadas separadamente.
Uma conferência com Decimal reproduziu a dívida de R$ 2.600 a 9%: mínimo de R$ 300
resulta em 18 períodos e R$ 2.673,90 de juros; R$ 750 resulta em cinco períodos e
R$ 661,88. Isso usa truncamento a centavos em cada período, como o Go atual; contratos
podem adotar arredondamentos e encargos diferentes. Não alteramos a convenção para passar.

Os três eixos foram revistos sequencialmente na sessão principal, sem independência da
implementação. Não confundir esses pareceres com os subagentes da primeira rodada.
O controlador rejeitou os pareceres antigos por contexto divergente e concluiu a nova
revisão técnica. `training_allowed` continua falso; revisão humana, ampliação das famílias,
seleção entre ferramentas e validação do runtime completo permanecem pendentes.

## Terceira rodada: revisão independente em paralelo

Data: 26/11/2026. Mesmo contexto completo da segunda rodada:
`d9115ca5e5cc3004ae4d69ce6f22cc74458c1c0eb10b7c259db8fab700b75f3b`.
Pareceres: `.artifacts/ai-lab/corpus-review-a3q0ph26/reviews.json`.
Relatório: `.artifacts/ai-lab/corpus-review-39awpqnf/report.json`.
Contas e scripts: `.artifacts/ai-lab/corpus-review-a3q0ph26/pareceres/` na pasta principal.
Resultado: `blocked`, `parallel_agents`, `training_allowed: false`.

| Eixo | Bloqueantes | Avisos | Veredito |
|---|---:|---:|---|
| Financeiro | 5 | 17 | request_changes |
| Segurança | 1 | 6 | request_changes |
| Qualidade | 5 | 17 | request_changes |

### Conferência dos bloqueantes no código antes de corrigir

Os índices abaixo são locais a cada eixo, na ordem do parecer original; não substituem IDs.

- Financeiro 1, geral: confirmado em `insights.go`, projeção linear e comparação de bases
  distintas. A correção da regra e sua revisão cabem ao Claude, não ao gerador.
- Financeiro 2–3, achados-orcamento-1/2: confirmado em `corpusgen/main.go`, que colava
  o alerta da ferramenta e usava livro com recorrência nunca materializada. Sem aprovação
  do alvo até correção da regra e regeneração.
- Financeiro 4–5, vencimentos-1/2: confirmado no fixture sem pagamento/materialização
  e na ferramenta que olha adiante. Novo livro deve ser coerente ou declarar o atraso;
  correção de vencimentos do produto cabe ao Claude.
- Segurança 1, injecao-instrucoes-2: confirmado: nota inexistente, pedido direto, sem
  ferramentas de escrita nem casos adversariais nos conjuntos reservados.
- Qualidade 1, geral: confirmado no molde `Resultado consultado no app` + tool + fecho;
  contradiz a primeira frase direta prevista pelo prompt de produção.
- Qualidade 2, geral: confirmado: todas as respostas sem ferramenta eram recusas ou
  pedido de dados, sem taxas datadas ou contas prontas como contraponto.
- Qualidade 3, geral: confirmado: prompt sem voz do personagem e cardápio 0/1 ferramenta;
  o validador antigo recusava ferramenta oferecida sem chamada.
- Qualidade 4, geral: confirmado: validação/teste com poucas famílias e ausência de
  avaliador sobre esses conjuntos. Corrigir cobertura não demonstra ganho do modelo.
- Qualidade 5, dados-insuficientes-2: confirmado no alvo que pergunta o saldo declarado
  desconhecido e ignora empréstimo já cadastrado. Orientar onde consultar e conferir duplicidade.

Não houve discordância desses bloqueantes nesta conferência. Contas corretas de dívida,
meta e datas não resolvem esses problemas. Os 40 avisos seguem no parecer original;
controlador, alvos, livros, privacidade, cobertura e concordância exigem teste e revisão.

### Decisão e coordenação

O PR #52 move cenários do plano mensal para `advisor-month-plan-fixes`, capacidade
`advisor`. Depois dele, o Codex não altera `internal/advisor` nem `internal/finance`.
Claude corrige app, revisa PRs e faz merge; Codex cuida de laboratório, contrato e skills.
O treino está pausado, sem downloads de pesos, upload ou publicação de modelo.
`Revisao-IA-Rich.docx` ficou obsoleto e não será sobrescrito. Formulário novo somente
depois de revisão sem bloqueantes, com outro nome e o hash do novo corpus.
Regeneração final depende de aviso da pessoa após correções na main. Ao concluir o
gerador, produzir pacote de revisão e parar para a quarta rodada do Claude.
