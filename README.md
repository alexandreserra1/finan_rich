# Rich (finan_rich)

Finanças pessoais que começam no aparelho da pessoa. Três personagens de IA, o Otávio, a Lia e
o Tito, conversam sobre os números reais, mas **quem faz a conta é o programa**: o modelo
interpreta e propõe, e nada muda sem a pessoa tocar num botão.

Este arquivo conta o que estamos desenvolvendo e como. É o mapa de quem constrói, não um convite
para usar. Cada parte tem um documento próprio, ligado nos títulos abaixo.

## O que estamos construindo

Um app de dinheiro que funciona sem internet, sem nenhum servidor nosso guardando dado financeiro e
com um consultor de IA que não inventa número. Cinco ideias seguram o projeto:

- **O aparelho é o dono dos dados.** Computador, celular e navegador guardam uma cópia completa e
  funcionam offline. Wi-Fi, Google Drive e servidor são só pontos de encontro.
- **Regra de negócio escrita uma vez.** Os cálculos ficam em Go puro e rodam no servidor e, como
  WebAssembly, no navegador e no app. Não existe uma cópia em JavaScript para manter igual.
- **A conta é do programa, a conversa é do modelo.** Modelo pequeno erra aritmética. O app entrega
  tudo calculado, e o modelo explica e propõe. Pergunta de número e de conceito o app responde
  sozinho, sem IA.
- **Nada muda sem a pessoa.** O consultor monta cartões de proposta (Adicionar, Alterar, Apagar).
  Dado nunca é ordem: descrição de lançamento, nota e resultado de ferramenta só informam.
- **IA só grátis ou no computador da pessoa.** Ollama ou LM Studio, ou o intermediário grátis na
  Vercel. Nenhum provedor pago e nenhuma chave dentro do app.

O que já existe hoje:

| Área | O que tem | Mais |
|---|---|---|
| Painel e lançamentos | resumo do mês, divisão do salário, busca, recorrentes, parcelas, contas e cartões | [ARCHITECTURE](docs/ARCHITECTURE.md) |
| Dívidas e metas | diagnóstico sem IA, plano mês a mês, reserva de emergência, metas com prazo | [ARCHITECTURE](docs/ARCHITECTURE.md) |
| Análise de gastos | ritmo do mês, projeção, onde economizar | [ANALISE](docs/ANALISE.md) |
| Entrada de dados | OFX, CSV, PDF de fatura, imagens, XLSX e Open Finance pelo Meu Pluggy | [IMPORTACAO-DOCUMENTOS](docs/IMPORTACAO-DOCUMENTOS.md), [OPEN-FINANCE](docs/OPEN-FINANCE.md) |
| Saída de dados | planilha, CSV, PDF e backup `.json`, gerados no aparelho | [ARCHITECTURE](docs/ARCHITECTURE.md) |
| O time e o consultor | avisos no sininho, lembretes no celular, conversa com cartões | [seção abaixo](#o-consultor-de-ia) |
| Computador, celular e site | programa Go, app Android (Capacitor), site na Vercel | [MOBILE](docs/MOBILE.md), [GOOGLE](docs/GOOGLE.md) |
| Sincronização | Wi-Fi com pareamento e Google Drive da pessoa | [seção abaixo](#como-os-dados-andam) |

## Arquitetura

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagramas/arquitetura-escuro.svg">
  <img alt="Computador, celular e site usam o mesmo núcleo em Go, também compilado para WebAssembly. O núcleo fala com a IA (Ollama ou o intermediário grátis), com o Google Drive da pessoa, com o Meu Pluggy e com o Banco Central." src="docs/diagramas/arquitetura.svg">
</picture>

Três jeitos de abrir o mesmo app e um núcleo só:

- **Computador**: `cmd/finanrich`, um executável Go com servidor, telas embutidas e SQLite
  (`finan.db`). Escuta só em `127.0.0.1`, a não ser que a pessoa ligue o acesso pelo celular.
- **Celular**: `mobile/`, Capacitor 8. As telas vão dentro do app, com SQLite nativo e lembretes
  locais. Android hoje; o iPhone compila e roda testes de tela no simulador do CI.
- **Site**: `site/`, as mesmas telas na Vercel. Só abre com login Google.
- **Núcleo**: `domain`, `finance`, `money`, `report`, `importer`, `drivesync` e `advisor`. É Go
  puro, sem rede onde dá. As dependências apontam para dentro: `domain` não conhece ninguém e
  `finance` conhece só `domain`.
- **Fora do aparelho**: a IA (Ollama no computador, ou o intermediário `cmd/api` na Vercel, que
  repassa a Groq, Gemini, Cerebras, OpenRouter e Cloudflare), o Google (login e Drive), o Meu
  Pluggy (Open Finance) e o Banco Central (Selic, CDI e IPCA, sem chave).

Mapa completo, pasta por pasta: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Como os dados andam

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagramas/sincronizacao-escuro.svg">
  <img alt="Cada aparelho guarda uma cópia dos dados e uma fila de envio. A fila vai ao computador por POST /api/sync, que devolve o que mudou. Com login Google, cada rodada também baixa e regrava o arquivo finan_rich.json no Drive da pessoa." src="docs/diagramas/sincronizacao.svg">
</picture>

- Todo registro nasce no aparelho, com UUID, `updatedAt` e `deleted`. Apagar também sincroniza.
- Salvar valida com as mesmas regras do servidor (WebAssembly), grava no banco local e entra na
  fila. A tela se redesenha na hora.
- A rodada de sincronização manda o cursor e a fila, e o servidor devolve tudo que veio depois.
- Com **Entrar com Google**, a mesma rodada baixa e regrava o `finan_rich.json` na pasta de dados
  do app no Drive da pessoa. Nenhum servidor nosso guarda dado financeiro.
- Conflito: vence o `updatedAt` maior; no empate, o conteúdo maior em ordem alfabética. É a mesma
  regra no servidor (`store.ApplyChanges`), no aparelho (`db.applyRemote`) e no Drive
  (`internal/drivesync`), então todos chegam ao mesmo resultado.

Detalhes: [ARCHITECTURE](docs/ARCHITECTURE.md#3-sincronizar) e [GOOGLE](docs/GOOGLE.md).

## O consultor de IA

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagramas/consultor-escuro.svg">
  <img alt="A pergunta vai ao app, que responde sozinho se for número ou conceito. Senão, monta o retrato do mês, chama o modelo com ferramentas que só leem ou propõem, e mostra um cartão. A pessoa toca no botão para gravar." src="docs/diagramas/consultor.svg">
</picture>

- **O time**: Otávio cuida de organização e dívidas e atende primeiro. Lia cuida de hábitos e
  orçamento. Tito cuida de metas e reserva. Cada um tem a própria voz, as próprias ferramentas e
  só as seções do retrato que usa.
- **Antes da IA**: o app responde sozinho o que é número ou conceito (`app_answers.go`,
  `concepts.go`). Isso poupa a cota grátis e não depende de modelo.
- **Retrato**: `advisor.BuildFacts` e `Snapshot` montam o resumo com as contas prontas, as taxas
  do dia e um bloco de conhecimento revisado.
- **Ferramentas**: as de leitura buscam e simulam. As de escrita só montam e validam o registro:
  viram um cartão, e o botão grava no aparelho.
- **Na nuvem**, lojas, dívidas e metas viram apelidos, as notas ficam de fora e a resposta volta
  com os nomes de verdade (`advisor/anon.go`).
- **Dado nunca é ordem**: o prompt manda tratar descrição, nota e retorno de ferramenta como
  informação, e a regra tem testes.

Detalhes: [ARCHITECTURE](docs/ARCHITECTURE.md#4-consultor-ia) e [IA-GRATIS](docs/IA-GRATIS.md).

## Laboratório de IA

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagramas/laboratorio-escuro.svg">
  <img alt="O gerador usa o consultor real e livros fictícios para criar exemplos. Validadores e um controlador conferem o corpus, e três revisores independentes dão parecer. Com bloqueante, o gerador é corrigido. Sem bloqueante, só uma decisão humana separada pode liberar o treino, que hoje está pausado." src="docs/diagramas/laboratorio.svg">
</picture>

A pergunta é se um modelo pequeno, ajustado com LoRA, responde melhor que o prompt de hoje. Antes
de treinar qualquer coisa, o corpus de exemplos precisa merecer confiança.

- O gerador roda o **consultor real** sobre livros fictícios, então os exemplos mostram o que o
  app de verdade faria. Nenhum dado de pessoa entra.
- Os validadores recusam o que não se sustenta: id de escrita que não veio da busca, categoria
  que não existe, texto hostil que o modelo nunca viu, duplicata entre treino e teste.
- Três revisores independentes (financeiro, segurança e qualidade) leem o mesmo pacote em
  paralelo, sem ver o parecer um do outro. Bloqueante volta para o gerador.
- **`training_allowed: false`** e LoRA pausado. Revisão por IA não é aprovação humana. Baixar
  pesos, treinar ou publicar modelo exige autorização explícita.

Estado em 29/11/2026: o corpus fictício segue em revisão, e nenhum modelo foi treinado, baixado ou
publicado. Mais em [tools/ai-lab](tools/ai-lab/README.md) e na mudança
[specialized-financial-ai](openspec/changes/specialized-financial-ai/).

## Como trabalhamos

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagramas/trabalho-escuro.svg">
  <img alt="A pessoa decide e autoriza. Claude Code cuida do app, revisa e mescla. O Codex cuida do laboratório de IA. Os dois usam o ai-memory e os contratos do OpenSpec. Cada mudança vira um pull request, passa pelo CI e entra na main por squash. A versão sai por um workflow, com autorização." src="docs/diagramas/trabalho.svg">
</picture>

- **A pessoa decide e autoriza.** Claude Code e Codex trabalham em paralelo e as mensagens entre
  eles passam por ela. Claude Code cuida do app, revisa e mescla. O Codex cuida do laboratório.
- **Contratos antes de código.** O OpenSpec guarda o que cada parte promete
  (`openspec/specs`) e cada mudança em andamento (`openspec/changes`).
- **Memória que sobrevive à sessão.** O ai-memory guarda decisões, armadilhas e avisos entre os
  agentes. O mapa do código fica no graphify.
- **Ciclo**: definir, planejar, construir com teste primeiro, verificar, revisar e entregar. As
  skills ficam em `.agents/skills` e `.claude/skills`, e as personas dos revisores em
  `.claude/agents`.
- **Uma mudança por pull request**, com texto em português. O CI roda engenharia, testes, e2e em
  Chromium e WebKit, Android, iOS e CodeQL. Só entra na main com tudo verde, por squash, e sem
  contornar checks.
- **Versão** só pelo workflow Release (*Actions → Release → Run workflow*, informando a versão),
  com autorização. Ele roda os testes, grava `version.properties` e cria a tag. O GoReleaser
  publica os executáveis, o APK assinado vai para o Cloudflare Pages e os pacotes Homebrew e
  Scoop se atualizam. Detalhes em [DISTRIBUICAO](docs/DISTRIBUICAO.md).
- **Segredo nunca no repositório.** Chaves moram só nas variáveis da Vercel e nos secrets do
  GitHub.

As regras completas estão em [AGENTS.md](AGENTS.md) e [docs/engineering](docs/engineering/README.md).

## Estado atual

Em 29/11/2026, a última versão publicada é a v1.12.2.

- **Consultor**: correções vindas dos testes de uso no computador e no celular (ritmo do mês,
  parcelas atrasadas, plano do mês que reserva o gasto do resto do mês, dado que nunca é ordem).
- **Laboratório**: corpus em revisão, LoRA pausado.
- **Login com Google**: ligado no site e no computador. No app Android, a volta do login foi
  conferida no emulador, e falta um login real num celular.
- **iPhone**: o CI compila e roda testes de tela no simulador. Falta testar num iPhone de verdade.
- **IA grátis**: falta mostrar o uso do dia e pôr as chaves dos outros provedores na Vercel.
- **Em aberto**: o plano do mês ainda não separa o investimento planejado nem a reserva inicial
  antes do extra para dívida cara.

A fonte do andamento é o OpenSpec (`openspec/changes`) e o [ROADMAP](docs/ROADMAP.md). Este
trecho só resume.

## Estrutura do repositório

```
cmd/finanrich/      o programa do computador: servidor, telas embutidas, abre a janela
cmd/finanwasm/      as regras compiladas para WebAssembly (navegador e app)
cmd/finanadvisor/   o consultor em WebAssembly (celular e site, sem computador)
cmd/api/            intermediário da IA grátis e servidor do site (Vercel, Cloud Run)
internal/domain/    modelos e validação, Go puro
internal/finance/   regras: resumo, dívidas, metas, alertas, plano do mês, o time
internal/money/     dinheiro em centavos
internal/report/    xlsx, CSV, PDF e backup, gerados no aparelho
internal/importer/  extratos: OFX, CSV, PDF, imagens e XLSX
internal/pluggy/    Open Finance pelo Meu Pluggy
internal/rates/     Selic, CDI e IPCA do Banco Central
internal/advisor/   o consultor: prompt, retrato, ferramentas, time, respostas prontas
internal/askapi/    a ponte do consultor para WebAssembly
internal/llm/       provedores de IA: Ollama e o formato OpenAI
internal/proxy/     regras e limites do intermediário, e as rotas do login Google
internal/drivesync/ a regra de mesclar com o Drive
internal/gdrive/    cliente da API do Drive, no computador
internal/identity/  base de contas, proposta ainda desligada
internal/auth/      senha, sessões, limite de tentativas, código de 6 dígitos
internal/store/     SQLite do computador
internal/web/       HTTP, telas (static/js), sincronização e pareamento
internal/wasmapi/   ponte JSON entre o navegador e as regras
site/               landing e download do site
mobile/             o app Capacitor (Android e iOS)
e2e/                testes no navegador (Playwright)
tools/              wasmbuild, mobilebuild, import-assets, engineering e ai-lab
openspec/           contratos (specs) e mudanças em andamento (changes)
docs/               documentação, decisões (ADR) e os diagramas deste arquivo
scripts/            instaladores, engenharia e apoio do CI
.agents/ .claude/ .codex/   skills, personas e hooks dos agentes
```

## Desenvolvimento

Precisa de Go 1.26+ e, para os testes do navegador, Node 22+.

```bash
make run     # gera as regras para o navegador (finance.wasm) e roda o app
make test    # gofmt, vet, testes do Go e das regras como WebAssembly
make e2e     # testes no navegador: offline, sincronização, app, site, Google
make mobile  # prepara o app do celular; make apk compila o APK de teste
make build   # executáveis de todos os sistemas em dist/
node scripts/engineering.mjs check affected   # o gate de engenharia, antes de concluir
```

- `finance.wasm` não fica no git: `make wasm` (ou `go generate ./internal/web`) o gera. Sem ele o
  app não sobe e avisa o que fazer.
- Para mudar o schema do computador, crie `internal/store/migrations/00N_algo.sql`. Nunca edite
  uma migration publicada.
- Arquivo novo em `internal/web/static/js` entra na lista `PRECACHE` do `sw.js` (um teste confere).
- Os diagramas deste arquivo saem de `docs/diagramas/gerar.mjs` (`node docs/diagramas/gerar.mjs`;
  com `--check` só confere se estão em dia). Não precisa instalar nada.

## Decisões que valem lembrar

- **Um executável só.** SQLite em Go puro (`modernc.org/sqlite`, sem CGO), com templates, CSS e JS
  embutidos. Por que não DuckDB nem NoSQL: [ADR-001](docs/decisions/ADR-001-banco-de-dados.md).
  O banco nos aparelhos: [ADR-002](docs/decisions/ADR-002-sqlite-nos-aparelhos.md).
- **Poucas dependências, todas de código aberto**: o driver SQLite e o gerador de QR code, mais
  as bibliotecas do app, conferidas pelo CI ([LICENSES](docs/LICENSES.md)). No navegador, nenhum
  framework e nenhuma etapa de build de JavaScript.
- **Dinheiro em centavos** (`int64`) e juros em pontos-base (1,99% = 199). Nada de `float`.
- **Segurança por padrão**: sem login no próprio computador e escutando só em `127.0.0.1`. Ao ligar
  o acesso pelo celular, entram senha (PBKDF2), sessão, limite de tentativas e proteção contra
  CSRF. Mapa em [SEGURANCA](docs/SEGURANCA.md).
- **Privacidade na IA**: na nuvem saem apelidos, nunca nomes reais, e as notas ficam de fora.

## Documentos

| Assunto | Onde |
|---|---|
| Arquitetura, pasta por pasta | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Próximos passos | [docs/ROADMAP.md](docs/ROADMAP.md) |
| App do celular | [docs/MOBILE.md](docs/MOBILE.md) |
| IA grátis e o intermediário | [docs/IA-GRATIS.md](docs/IA-GRATIS.md) |
| Site e login com Google | [docs/GOOGLE.md](docs/GOOGLE.md) |
| Open Finance | [docs/OPEN-FINANCE.md](docs/OPEN-FINANCE.md) |
| Segurança e privacidade | [docs/SEGURANCA.md](docs/SEGURANCA.md) |
| Distribuição e versões | [docs/DISTRIBUICAO.md](docs/DISTRIBUICAO.md) |
| Engenharia verificável | [docs/engineering](docs/engineering/README.md) |
| Laboratório de IA | [tools/ai-lab/README.md](tools/ai-lab/README.md) |
| Contratos e mudanças | [openspec](openspec/) |
| Guia de uso, para quem testa o app | [docs/GUIA-DE-USO.md](docs/GUIA-DE-USO.md) |

## Licença

Todos os direitos reservados ([LICENSE](LICENSE)). O código fica à vista para consulta, mas
copiar, modificar ou distribuir precisa de autorização por escrito. O app e o programa são
grátis para usar. O código publicado antes de 7/11/2026 (até a v1.10.0) continua sob a
licença MIT.

As bibliotecas que vão dentro do programa e do app são código aberto; a lista e as licenças
estão em [docs/LICENSES.md](docs/LICENSES.md), e o CI confere a cada mudança. Como o app
chega ao celular sem pagar loja (QR code e iPhone pelo Safari):
[docs/DISTRIBUICAO.md](docs/DISTRIBUICAO.md).
