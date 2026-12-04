# Arquitetura do finan_rich

Este documento explica como o projeto está organizado: o que cada pasta e arquivo faz,
como as peças se conectam e por que as decisões foram tomadas. Para o panorama do que
estamos construindo, veja o [README](../README.md); para instalar e usar, o
[guia de uso](GUIA-DE-USO.md); para os próximos passos, o [ROADMAP](ROADMAP.md).

Evolução experimental da IA: [arquitetura e validação](../openspec/changes/specialized-financial-ai/design.md).
O laboratório não altera o provedor padrão. As correções do consultor são tratadas
separadamente na capacidade `advisor`; treinamento permanece pausado.

## Visão geral

O finan_rich é **um único executável em Go** que roda no computador do usuário. Ele:

1. guarda os dados num arquivo SQLite (`finan.db`);
2. serve a interface web (HTML, CSS, JS e as regras compiladas para WebAssembly);
3. sincroniza os dados com cada aparelho (computador e celular) por `POST /api/sync`;
4. conversa com um modelo de IA (por padrão o Ollama, local) para o Consultor IA.

Cada aparelho guarda **uma cópia dos dados** no próprio navegador e monta as telas sozinho.
Na web, essa cópia fica num banco SQLite (WebAssembly, gravado no OPFS); onde ele não abre,
como na navegação anônima, e no app do celular por enquanto, fica no IndexedDB
([ADR-002](decisions/ADR-002-sqlite-nos-aparelhos.md)). Por isso o app funciona sem conexão: as alterações entram numa fila e são
enviadas quando o computador volta a ser alcançável.

```
 APARELHO (navegador: computador ou celular)            COMPUTADOR (executável finanrich)
 ┌─────────────────────────────────────────────┐        ┌────────────────────────────────────┐
 │ static/js/pages/*   telas em JavaScript     │        │ internal/web       HTTP, telas      │
 │      │  chamam                              │        │      │                             │
 │ finance.wasm        regras em Go (Wasm)  ◀──┼─ mesmo ─┼▶ internal/finance  regras em Go    │
 │      │                                      │ código │   internal/domain  modelos         │
 │ static/js/db.js     SQLite (ou IndexedDB)   │        │      │                             │
 │      │                                      │        │ internal/store     SQLite (records) │
 │ static/js/sync.js ──── POST /api/sync ──────┼───────▶│      │                             │
 │                    ◀── o que mudou ─────────┼────────│ internal/advisor + internal/llm    │
 │ sw.js               abre sem conexão        │        │      └──▶ Ollama / Groq / Gemini   │
 └─────────────────────────────────────────────┘        └────────────────────────────────────┘
```

### Princípios

- **Regras de negócio escritas uma vez.** Os cálculos (resumo do mês, dívidas, reserva,
  validação) ficam em Go puro e rodam no servidor *e* no navegador, compilados para
  WebAssembly. Não existe uma cópia em JavaScript para manter em sincronia.
- **Dependências apontam para dentro.** `domain` não conhece ninguém; `finance` conhece só
  `domain`; `store`, `advisor` e `web` usam os de dentro. Nada de dentro conhece HTTP.
- **Local-first.** O aparelho é a fonte da verdade para a tela; o servidor é o ponto de
  encontro entre aparelhos e onde a IA roda.
- **Poucas dependências.** Stdlib do Go, o driver SQLite em Go puro e um gerador de QR code. No navegador, nenhum framework e nenhuma etapa de build de JS.

### Mapa de dependências entre pacotes Go

```
cmd/finanrich ──▶ config, store, web
cmd/finanwasm ──▶ wasmapi ──▶ finance, domain, money

web ──▶ advisor, auth, llm, store, (domain)
advisor ──▶ finance, domain, money, llm, store(ChatMessage)
store ──▶ domain
finance ──▶ domain
domain, money, auth, llm ──▶ (só biblioteca padrão)
```

Pacotes que rodam no navegador (precisam compilar para `js/wasm`, então **não podem**
importar o `store` nem nada com SQLite): `domain`, `finance`, `money`, `wasmapi`.
O `make test-wasm` garante isso rodando os testes deles como WebAssembly.

---

## Fluxos principais

### 1. Abrir uma tela de dados (Painel, Lançamentos, Dívidas, Categorias)

1. O navegador pede `/lancamentos`. O servidor (`web.appShell`) devolve só o **casco**:
   o layout com `<div id="app">` (`templates/app.html`).
2. `static/js/main.js` carrega os dados do banco local (`db.loadLedger`) e o `finance.wasm`
   (`finance.load`), descobre a tela pelo caminho da URL e chama `pages/transactions.js`.
3. A tela pede os números prontos ao Go: `finance.dashboard(ledger, "2026-10")` →
   `wasmapi.Dashboard` → `finance.Dashboard` → JSON.
4. Sem conexão, o `sw.js` entrega o casco guardado e tudo acontece igual, porque os dados
   e as regras já estão no aparelho.

### 2. Salvar uma alteração (ex.: novo lançamento)

1. `pages/transactions.js` lê o formulário e chama `ctx.save("transaction", {...})`.
2. `main.js` cria o UUID (se for novo), põe `updatedAt = agora` e **valida com a mesma regra
   do servidor** (`finance.validate` → `domain.DecodeRecord`).
3. `db.saveLocal` grava o registro e o coloca na fila (`outbox`).
4. A tela é redesenhada na hora; `sync.soon()` agenda o envio para daqui a 0,4 s (junta
   várias alterações seguidas num envio só).

### 3. Sincronizar

```
aparelho                                      servidor
   │  POST /api/sync                             │
   │  { cursor: 41, changes: [fila...] }  ───────▶ store.ApplyChanges: para cada registro,
   │                                             │   grava se updatedAt for mais novo
   │                                             │   e dá a ele a próxima "rev" (42, 43…)
   │  ◀─────── { cursor: 45, changes: [...],     │ store.ChangesSince(41): tudo com rev > 41
   │             more: false }                   │   (inclui o que outros aparelhos mandaram)
   │ db.clearSent(fila enviada)                  │
   │ db.applyRemote(changes)  (mesma regra:      │
   │   vence o updatedAt maior)                  │
   │ salva cursor = 45                           │
```

- Roda ao abrir, ao voltar a conexão (`online`), ao voltar para a aba, a cada 30 s e logo
  depois de cada alteração. Se uma sincronização está rodando, a próxima é enfileirada.
- **Conflito:** vence o `updatedAt` maior, em empate o conteúdo de maior ordem alfabética,
  para todos os aparelhos chegarem ao mesmo resultado. A regra existe no servidor
  (`store.ApplyChanges`) e no aparelho (`db.applyRemote`).
- **Apagar** é marcar `deleted: true` (para o apagamento chegar aos outros aparelhos).
- **Categoria em uso** (`domain.Ledger.CanDeleteCategory`): não pode ser apagada enquanto
  lançamentos, recorrentes ou metas ativos a usam. O aparelho confere antes de apagar; o
  servidor confere ao sincronizar, em qualquer ordem de chegada: se a categoria apagada ainda
  está em uso, ela volta ativa (`updatedAt + 1`) e o aparelho que apagou recebe um aviso
  (`notices` na resposta do sync).
- Respostas: `401` → indicador "Entre de novo para sincronizar"; falha de rede → "Offline";
  `422` → registro inválido (mensagem do domínio).
- **Google Drive** (site; depois app e computador): com "Entrar com Google", cada rodada
  também sincroniza com o arquivo `finan_rich.json` na pasta de dados do app no Drive da
  pessoa (`js/gdrive.js`, regra em `internal/drivesync`). Mesma regra de conflito. Veja
  [GOOGLE.md](GOOGLE.md).

### 4. Consultor IA

1. A tela do Consultor (`js/pages/advisor.js`, a mesma no computador e no app) sincroniza
   primeiro (`window.finanSync()`), para o servidor ter os dados mais recentes, e envia a
   pergunta para `POST /api/chat` (no app, com o token). A resposta volta em eventos SSE
   (`numbers`, `text`, `proposal`, `app`, `done`), mostrados conforme chegam. `GET /api/chat`
   traz a conversa e o estado da IA: se está pronta, o motivo quando não está, se roda no
   próprio computador (`local`) e, com o modelo faltando no Ollama, os já baixados para o
   "Usar …" do aviso (`use`, que grava pelo `POST /configuracoes` e volta ao Consultor).
2. `web/chat.go` carrega o `Ledger` do banco, calcula os fatos (`advisor.BuildFacts`) e monta
   o retrato em texto (`advisor.Snapshot`): juros de cada dívida, sobra livre, reserva,
   pontos de atenção. **As contas vão prontas**, porque modelos pequenos erram aritmética.
3. `advisor.Ask` monta a conversa (system prompt + histórico recente + pergunta com o retrato)
   e chama o `llm.Provider` configurado, com **ferramentas** (`advisor/tools.go`):
   - `buscar_lancamentos`: filtra lançamentos por texto, categoria, tipo e período e devolve
     os totais (calculados em Go) e os 30 mais recentes, com o `[id]` de cada um;
   - `propor_lancamento`, `alterar_lancamento`, `apagar_lancamento`, `criar_meta`,
     `criar_divida`, `registrar_aporte`, `registrar_pagamento`: montam e validam o registro como vai ficar (`domain.DecodeRecord`), mas
     **não gravam**: viram uma `advisor.Proposal` (ação, tipo, registro, texto do cartão) que vai
     para a tela (evento SSE `proposal`) com um botão. O botão grava pelo cliente offline
     (`notes-save.js`, mesma validação em WebAssembly) e sincroniza.
   **O time**: a pessoa escolhe com quem fala (Otávio, Lia ou Tito; vai como `agent` na
   pergunta). Cada personagem (`advisor/personas.go`) acrescenta às instruções o próprio jeito
   de aconselhar e recebe só as ferramentas da área dele (a Lia, por exemplo, só busca, analisa e
   corrige lançamentos). Sem personagem, ou com o id de quem saiu do time (Jade, Bento, Luna),
   fala o Otávio, que atende primeiro e usa todas. Depois da resposta, `finance.Route` olha o assunto da pergunta e, se for de outro
   do time, a tela oferece perguntar para ele (`finance.route`, pelo `finance.wasm`). A resposta guarda quem respondeu (coluna `agent` em `chat_messages`).
   O laço pede ferramentas até 4 vezes por pergunta. Ferramentas usam o formato nativo de cada
   provedor (Ollama ou OpenAI-compatível); se o modelo não aceitar ferramentas, o
   consultor pergunta de novo sem elas.
   Quando a IA configurada é de nuvem (`llm.IsLocal` falso), `advisor.Answer` anonimiza antes
   (`advisor/anon.go`): lojas, dívidas, credores e metas viram apelidos, as notas ficam de fora,
   e a resposta e as propostas voltam com os nomes verdadeiros. A resposta aparece aos poucos:
   `RevealStream` só segura o fim que ainda pode ser um apelido partido entre dois pedaços. O
   app do celular sem computador usa o mesmo caminho em WebAssembly (`internal/askapi`,
   `cmd/finanadvisor`), com uma função JS que recebe os pedaços. No app, o `CapacitorHttp`
   entregaria a resposta inteira de uma vez; por isso `cloud-ai.js` manda só os pedidos ao
   endereço da IA pelo fetch do WebView (`CapacitorWebFetch`) e volta ao nativo se o
   provedor não aceitar CORS. Os do Banco Central (taxas do dia) também vão pelo WebView: pelo
   nativo, o `Content-Length` chega repetido e o Go recusa a resposta (ENG-010). Pergunta de gasto num lugar ou numa categoria, no mês pedido
   ("quanto gastei com uber?", "...com mercado em setembro?", "...mês passado?") já vai com o
   total pronto (`placeSpending`, para o Otávio e a Lia, também na resposta sem IA).
4. **"Treinamento" em finanças** (sem mexer nos pesos do modelo, o que os planos grátis não
   permitem): as instruções (`advisor.SystemPrompt`) pedem respostas personalizadas (números
   do usuário; pergunta direta em até 3 frases, sem plano; conselho com conclusão primeiro,
   plano com R$ e prazo e próximo passo no app) e seguem a
   ordem de prioridades; a pergunta leva um bloco `<conhecimento>` com até 2 temas da base
   `advisor/knowledge.go` (dívidas, reserva, investimentos, orçamento, cartão, compras
   grandes, dinheiro extra, golpes; regras do Brasil, sem taxas do dia). A avaliação
   `advisor/eval_test.go` faz 10 perguntas típicas e confere critérios automáticos; roda só
   com chave: `FINAN_EVAL_PRESET=gemini FINAN_EVAL_KEY=... go test ./internal/advisor -run TestEval -v`.
   Em outubro de 2026, com `gemini-flash-lite-latest`: 58% dos critérios antes, 86–94% depois
   (varia um pouco entre rodadas).
4. A resposta volta em streaming (Server-Sent Events) e é gravada em `chat_messages`, com as
   propostas (coluna `proposals`, JSON). Ao mostrar a conversa, `advisor.Applied` compara cada
   proposta com os dados atuais para marcar o cartão como feito.

### 5. Acesso pelo celular e login

- Por padrão o servidor escuta só em `127.0.0.1` (este computador).
- Em Ajustes → *Acesso pelo celular*, o usuário cria uma senha; o servidor reabre a porta em
  todas as interfaces (`main.go` recebe o aviso por `Options.OnNetworkChange`).
- `web.requireAuth`: pedidos de `127.0.0.1` entram direto; os da rede precisam de sessão
  (cookie). Pedidos repassados por proxy (`X-Forwarded-For`, `Tailscale-User-Login`) contam
  como "da rede". Com `FINAN_PASSWORD` (modo servidor), todos precisam de login.
- O **app do celular** não usa cookie: no pareamento troca um código curto por um token
  (`Authorization: Bearer`). Com esse cabeçalho, vale só o token, mesmo vindo de
  `127.0.0.1`, e só para `/api/*` (sincronizar e consultor): com o token não se abre
  Ajustes nem se baixa o banco. Detalhes em [MOBILE.md](MOBILE.md).
- **Outros sites** abertos no mesmo navegador não usam o acesso local: sem token, pedido de
  outra origem (`Sec-Fetch-Site`/`Origin`) é recusado, menos a navegação (abrir um link).
  E, sem senha, só valem endereços por IP, `localhost`, `*.local`, `*.ts.net` ou os nomes de
  `FINAN_HOSTS`: um domínio de fora que aponte para `127.0.0.1` (DNS rebinding) recebe 403.
- **Senha e pareamento** têm limite de 5 tentativas erradas a cada 10 minutos por endereço
  (IPv6: por /64). A tentativa é contada antes de conferir a senha, então pedidos em paralelo
  não passam do limite. O servidor corta corpo enviado devagar (30 s) e conexões paradas
  (2 min); sem limite de escrita, por causa da resposta do chat aos poucos. Erro interno vai
  só para o log: quem pediu recebe uma mensagem genérica.
- **Tailscale Serve** repassa tudo de `127.0.0.1`: os acessos por ele dividem o mesmo limite
  de tentativas de senha (um aparelho errando bloqueia os outros por 10 minutos). Um túnel que
  não mande `X-Forwarded-For` nem `Tailscale-User-Login` (`ssh -R`, `socat`) faz o acesso
  remoto parecer local e sem senha: nesse caso, rode com `FINAN_PASSWORD`.
- **Wi-Fi sem cifra**: na rede de casa o tráfego é HTTP. A tela avisa para usar só em rede de
  confiança e, fora de casa, o Tailscale (HTTPS).
- **Dependências**: o CI roda `govulncheck` e `npm audit`; o Dependabot abre PR com versões
  novas. A versão do Go fica fixa no `toolchain` do `go.mod`.
- **Proxy reverso (nginx, Caddy) não é necessário** e pode ser perigoso: o gargalo medido é o
  SQLite (uma conexão, de propósito), não o HTTP; e um proxy que não mande `X-Forwarded-For`
  faz todo pedido parecer vir de `127.0.0.1`, liberando o acesso sem senha. Para acessar de
  fora, use Tailscale (HTTPS pronto). Se mesmo assim usar um proxy, rode com `FINAN_PASSWORD`
  (todo acesso pede login).
- **Limites medidos** (outubro de 2026, 4 CPUs): 500 aparelhos sincronizando juntos sem erro
  nem perda (p99 5 s; com 10 aparelhos, 61 ms); banco com 126 mil lançamentos baixa inteiro em
  1,7 s; até 10 MB por envio (o app manda a fila em lotes de 2.000; acima disso, 413). Os
  arquivos de `/static` saem com gzip e ETag (`finance.wasm`: 5,3 MB → 1,5 MB).
- Em Ajustes, trocar o endereço da IA sem colar a chave de novo apaga a chave salva (ela não
  vai para outro servidor), e passar de uma IA local para a nuvem começa conversa nova.

---

## Pastas e arquivos

### Raiz

| Arquivo | Função |
|---|---|
| `go.mod`, `go.sum` | Módulo Go e versões das dependências. |
| `Makefile` | Tarefas: `wasm`, `run`, `test`, `test-wasm`, `e2e`, `build`, `docker`, `mobile`, `apk`. |
| `Dockerfile` | Imagem do app: gera o `.wasm`, compila sem CGO, roda em `distroless`. |
| `docker-compose.yml` | Sobe o app (e opcionalmente o Ollama) em containers. |
| `.goreleaser.yaml` | Gera os executáveis de cada versão (Windows, macOS, Linux). |
| `.env.example` | Variáveis de ambiente opcionais (`FINAN_*`). |
| `.gitignore` | Ignora o `.wasm` gerado, `dist/`, bancos locais, `node_modules`. |
| `.dockerignore` | Deixa fora da imagem Docker o que não é código Go (`mobile/`, `node_modules`). |
| `mobile/` | App Android (Capacitor). Explicado em [MOBILE.md](MOBILE.md). |
| `LICENSE` | Todos os direitos reservados (código à vista; até 7/11/2026, MIT). |
| `README.md` | O que estamos construindo, a arquitetura em diagramas e como trabalhamos. |
| `docs/GUIA-DE-USO.md` | O que o app faz hoje e como instalar e usar (para quem testa). |
| `docs/` | Esta documentação e o roadmap. |

### `cmd/` — programas

| Arquivo | Função |
|---|---|
| `cmd/finanrich/main.go` | Ponto de entrada do app: lê a config, abre o banco, cria o `web.Server`, escuta na porta (só local, ou na rede se o acesso pelo celular estiver ligado) e reabre a porta quando essa opção muda. Detecta se o app já está aberto e só abre o navegador. |
| `cmd/finanrich/browser.go` | Abre o navegador padrão em cada sistema; no Windows segura a janela aberta em caso de erro. |
| `cmd/finanwasm/main.go` | Compilado para WebAssembly: registra o objeto global `finan` no navegador, com as funções de `wasmapi`. |

### `internal/domain/` — o modelo de dados (Go puro)

| Arquivo | Função |
|---|---|
| `domain.go` | Tipos `Category`, `Transaction`, `Debt`, `Pref`, `Split`, `Note`, `Goal`, `Recurring`; campos de sincronização em `Meta` (`id`, `updatedAt`, `deleted`); constantes (buckets, tipos); **validação** de cada tipo. |
| `record.go` | `DecodeRecord`: lê um registro em JSON pelo tipo, valida e devolve a versão normalizada. Usado pelo servidor ao receber e pelo navegador antes de salvar. |
| `ledger.go` | `Ledger`: todos os dados juntos; filtros de ativos, índice de categorias, divisão do salário salva. |
| `month.go` | `Month`: navegação e rótulos em português ("outubro de 2026"). |
| `domain_test.go` | Validação, decodificação, ledger, mês. |

### `internal/finance/` — regras de negócio (Go puro)

| Arquivo | Função |
|---|---|
| `summary.go` | `Summarize` (resumo do mês e divisão planejado × realizado), `YearTotals`, `RecentTotals`. |
| `diagnosis.go` | `Diagnose`: o diagnóstico das dívidas sem IA. A dívida que mais gera juros, a categoria que mais pesou no mês e os cortes possíveis (sobra média dos 3 últimos meses, menos as parcelas mínimas sem pagamento lançado, economias da Análise com uma por categoria para não somar o mesmo gasto duas vezes, assinaturas de desejos), cada um com o efeito sozinho no plano (`PayoffSchedule`). O consultor recebe o diagnóstico pronto no retrato (`advisor.Snapshot`). |
| `debts.go` | `Payoff` (simulação mês a mês), `PlanDebts` (totais, juros mensais, ordem avalanche e bola de neve), `PayoffSchedule` (todas juntas: mínimos + valor a mais, o que sobra de uma quitada vai para a próxima; saldo mês a mês) e `MinimumOnly` (cada uma só no mínimo, para comparar); as duas devolvem o calendário mês a mês (quanto pagar em cada dívida e os juros do mês). |
| `emergency.go` | `PlanEmergencyFund`: reserva de 3 e 6 meses e prazo com a sobra livre. |
| `insights.go` | `Insights`: tela Análise — ritmo do mês, projeção, pode gastar por dia, gastos por lugar e por categoria contra a média, assinaturas e onde economizar ([ANALISE.md](ANALISE.md)). |
| `goals.go` | `Goals`: progresso das metas (já guardado + aportes na categoria), quanto guardar por mês, atrasada ou atingida. `GoalPlan` é essa conta sozinha (a prévia da janela de meta usa). `Contribution` é guardar dinheiro numa meta: com categoria, vira uma saída nela; sem, soma no guardado (o botão "Guardar" da tela e o consultor usam a mesma regra). `GoalsPage` junta as somas da tela Metas e se cabem nos Investimentos da divisão do salário. |
| `recurring.go` | `RecurringDue`: lançamentos que as recorrências já deveriam ter gerado (ID fixo `rec-<id>-<AAAA-MM>`, sem duplicar entre aparelhos). |
| `alerts.go` | `Alerts`: avisos do sininho (vencimento em até 3 dias, dívida que cresce, grupo acima da meta, gasto fora do padrão, metas, orçamento da categoria aos 80% e estourado). Cada aviso traz `Ask`, a pergunta do "Perguntar para ..." (`/chat?agente=...&pergunta=...`); sempre que serve, uma das que o Consultor responde sem IA (`advisor.prepared`, conferido em `TestTeamAsksArePrepared`). O `ID` (tipo, item, período e, no vencimento, a gravidade) fica igual enquanto a situação não muda; `PendingAlerts` tira os que a pessoa limpou no sininho (`js/bell.js`, preferência sincronizada `avisos-limpos`). O Consultor vê todos (`Alerts`). |
| `accounts.go` | `Accounts`: saldo de cada conta e, nos cartões, a fatura atual e a próxima (pelo dia de fechamento); `NetWorth`: patrimônio mês a mês nos últimos 12 meses. |
| `installments.go` | `Installments`: divide uma compra em parcelas mensais sem perder centavo; o ID de cada parcela vem do da compra, então não duplica entre aparelhos. |
| `budgets.go` | `Budgets`: quanto já foi usado do teto mensal de cada categoria (`budgetCents`). |
| `search.go` | `SearchTransactions`: busca da tela Lançamentos (texto sem acento nem maiúscula, categoria, tipo, faixa de valor, mês) e os totais do que achou. |
| `merchants.go` | `TopMerchants`: gastos por estabelecimento nos últimos 12 meses (para o consultor). |
| `agents.go` | `Team`: os personagens do time (id, nome e papel; o retrato fica em `static/img/time/<id>.webp`). Cada tipo de aviso de `Alerts` tem um dono (Otávio avisa vencimentos e a dívida que cresce, Lia os orçamentos, a divisão do salário e o gasto fora do padrão, Tito as metas). `Route` diz de quem é o assunto de uma pergunta. |
| `briefings.go` | `Briefings`: o cartão "O que o time viu" do Painel, sem IA. Otávio diz a dívida a atacar e quando tudo acaba pagando o mínimo, Tito quanto guardar por mês em cada meta, Lia a categoria mais acima da média, as assinaturas de desejos por ano e a maior economia possível (até 3 linhas cada). Cada resumo traz `Ask`, com resposta pronta. |
| `briefings.go` (sugestões) | `Suggestions`: as perguntas sugeridas na tela do Consultor, pelos dados (a dívida mais cara, a categoria que disparou, a meta atrasada; sem nada cadastrado, `StartQuestion`, o começo do zero), completadas pelas de sempre (`DefaultSuggestions`) sem as que não se aplicam. |
| `monthplan.go` | `PlanMonth`: parcelas mínimas pendentes, sobra livre (depois dos fixos que ainda vão cair e, com histórico, do gasto do dia a dia que os meses anteriores tiveram depois de hoje), quanto pagar na dívida de maior juros. A ordem do dinheiro é a que o Consultor ensina: dívida de juros muito altos (7% ao mês ou mais, `VeryHighRateBP`) primeiro; para as outras, a reserva inicial de 1 mês de gastos (`StarterReserve`: média dos meses fechados, menos o que as metas de emergência guardam) vem antes do extra; investir só depois. |
| `view.go` | `Dashboard` e `Debts`: o que cada tela mostra, já calculado, em structs com tags JSON (o que o navegador recebe). |
| `finance_test.go` | Testes de todas as regras com casos de valores conhecidos. |

### `internal/money/` — dinheiro

| Arquivo | Função |
|---|---|
| `money.go` | Valores em centavos (`int64`). `Parse` entende "1.234,56", "1234.56" e "3.500" (três mil e quinhentos); `Format` gera "R$ 1.234,56". |

### `internal/report/` — exportação e backup (Go puro)

Gera os arquivos que o usuário leva para fora do app. Sem dependências além da biblioteca
padrão, então também roda no aparelho (WebAssembly): exportar funciona sem conexão.

| Arquivo | Função |
|---|---|
| `report.go` | `Export(ledger, Options, agora)`: escolhe o formato (`xlsx`, `csv`, `pdf`, `json`, ou `txt`/`pdf` de uma nota), monta o nome do arquivo e o relatório em PDF. |
| `tables.go` | Os dados viram tabelas genéricas (`Table`, com colunas de tipo `Text`, `Money`, `Date`, `Percent`...): lançamentos, resumo por mês, por categoria, divisão do salário, dívidas, notas, categorias. Cada formato só sabe desenhar tabelas. |
| `period.go` | Período do relatório: mês, ano ou todo o histórico. |
| `xlsx.go` | Planilha do Excel escrita à mão (zip + XML): uma aba por tabela, valores e datas como número, formato R$, cabeçalho fixo e filtro. |
| `csv.go` | CSV no padrão do Excel em português: `;`, vírgula decimal, UTF-8 com BOM. |
| `pdf.go` | PDF escrito à mão: A4, Helvetica (WinAnsi, cobre os acentos), texto, linhas e retângulos; tabelas com cabeçalho repetido a cada página, barras e quebra de linha. |
| `backup.go` | `Backup` (todos os registros num `.json`) e `ReadBackup` (confere e valida antes de restaurar). |
| `report_test.go` | Abre os arquivos gerados: XML bem formado, tabela xref do PDF, CSV, backup de ida e volta. Roda também como WebAssembly (`make test-wasm`). |

### `internal/importer/` — importação de extratos (Go puro)

Lê o extrato no aparelho (WebAssembly): funciona offline e o arquivo não sai do aparelho.

| Arquivo | Função |
|---|---|
| `parse.go` | `Parse`: descobre o formato pelo conteúdo; datas (`05/10/2026`, `2026-10-05`, `20261005`...) e valores (`-1.234,56`, `1234.56`, `(87,50)`, `87,50 D`...). |
| `ofx.go` | OFX 1 (SGML, tags sem fechamento) e 2 (XML), conta e cartão; junta NAME e MEMO sem repetir. |
| `pdftext.go` | `ParseText`: compras de uma fatura em PDF a partir do texto que o pdf.js extrai no aparelho (data com ou sem ano, mês abreviado, duas colunas, ano pelo vencimento, créditos com sinal ou "C"). |
| `csv.go` | Descobre o separador e acha o cabeçalho pelo nome das colunas (data, descrição/histórico, valor ou crédito e débito, tipo, categoria), mesmo depois de linhas de título. Fatura de cartão (quase tudo positivo) vem marcada para inverter o sinal. |
| `text.go` | Converte arquivos em Windows-1252 para UTF-8; normaliza textos para comparar. |
| `preview.go` | `Build`: monta a revisão. ID estável (`imp-` + hash do FITID ou de data/valor/descrição), então reimportar não duplica; marca o que parece digitado à mão (mesmo dia, tipo e valor) e o pagamento de fatura. |
| `categories.go` | Categoria sugerida: do arquivo, do histórico (descrições parecidas que a pessoa já classificou; aprende com as correções) ou de palavras-chave de lojas e serviços. |
| `importer_test.go`, `testdata/` | Arquivos no formato de Itaú, Nubank (conta e cartão, OFX e CSV), Inter, BB e do próprio finan_rich. |

**Open Finance** (`internal/pluggy`): `Fetch` pega a chave na Pluggy (`POST /auth`) com o
Client ID e o Secret da própria pessoa, lista as contas de cada Item ID (`GET /accounts`) e os
lançamentos já caídos (`GET /v2/transactions`, por cursor, até 50 páginas e 8 MB por resposta).
O sentido vem do campo `type` (DEBIT/CREDIT), não do sinal. Cada conta vira um
`importer.Statement` (`Account` = `pluggy:<id>`, FITID = id do lançamento) e segue a revisão
de sempre (`wasmapi.ImportPreviewStatement`): buscar de novo não duplica. No computador a busca
é `POST /api/openfinance` (`internal/web/openfinance.go`, credenciais na tabela `settings`, o
segredo nunca volta para a tela); no app com o Open Finance configurado, roda no
`advisor.wasm` (`askapi.OpenFinance`) e o Client Secret fica no cofre do sistema
(`js/openfinance.js`). Nada passa por servidor do finan_rich: cada instalação busca só os bancos
de quem a usa, com a conta dessa pessoa na Pluggy ([OPEN-FINANCE.md](OPEN-FINANCE.md)).
O programa do computador busca sozinho em segundo plano (`Server.WatchOpenFinance`, chamado
pelo `cmd/finanrich`): a cada 6 horas, mesmo com o navegador fechado, desde o dia 1º do mês
passado, e guarda o resultado na memória (`bankCache`, que vale para a mesma data e as mesmas
credenciais). Com a tela aberta, `openFinance.autoFetch` pergunta ao computador a cada meia
hora com `"auto": true` e recebe o guardado (só vai à Pluggy se ele tiver mais de 6 horas);
"Buscar do banco" vai sempre à Pluggy. No app com Open Finance próprio, o `autoFetch` vai à
Pluggy a cada 6 horas, só com o app aberto. A tela guarda só os IDs dos lançamentos novos da
revisão (meta `pluggy-auto`); o sininho mostra o aviso `bank-new` (`finance.PendingAlerts`, que tira os que já entraram,
mesmo por outro aparelho) e leva a `/importar?banco=1`. Nada entra sem a revisão; os que a
pessoa deixou de fora não avisam de novo naquele aparelho.

A IA (opcional) fica no servidor: `internal/advisor/categorize.go` pergunta em lotes de 40 e
só aceita respostas que sejam uma das categorias do tipo certo; `internal/web/categorize.go`
expõe `POST /api/categorizar`, que recebe só descrições e tipos (sem valores).

### `internal/wasmapi/` — ponte com o navegador

| Arquivo | Função |
|---|---|
| `wasmapi.go` | Funções texto → texto (JSON) chamadas pelo JavaScript: `Dashboard`, `Debts`, `Validate`, `ParseMoney`, `FormatMoney`, `MonthLabel`, `Export` (arquivo em base64), `ReadBackup` e `ImportPreview`. Respostas no formato `{"ok": ...}` ou `{"error": "..."}`. Separado do `cmd/finanwasm` para ser testável sem navegador. |

### `internal/store/` — banco de dados (SQLite)

Por que SQLite com os registros em JSON, e não DuckDB ou NoSQL:
[decisions/ADR-001-banco-de-dados.md](decisions/ADR-001-banco-de-dados.md).

| Arquivo | Função |
|---|---|
| `store.go` | Abre o banco (WAL, chaves estrangeiras, uma conexão), aplica as migrations em ordem, utilitários `inTx` e `collect`. |
| `records.go` | Registros sincronizáveis: `ApplyChanges` (grava com "vence o mais recente" e numera com `rev`), `ChangesSince` (paginado), `Ledger` (carrega tudo para o servidor). |
| `settings.go` | Chave-valor de configurações do servidor (IA, acesso). **Não** sincroniza com os aparelhos (tem chave de API e hash de senha). |
| `chat.go`, `chatmodel.go` | Histórico do Consultor IA (fica só no servidor). |
| `sessions.go` | Sessões de login (só o hash SHA-256 do token). |
| `devices.go` | Aparelhos pareados (app do celular): criar, achar pelo hash do token, listar, remover. |
| `migrations/001_init.sql` | Schema da v1.0 e dados iniciais (categorias, 50/30/20). |
| `migrations/002_sessions.sql` | Tabela de sessões. |
| `migrations/003_sync_records.sql` | v1.1: cria `records` e `sync_state`, **converte** os dados da v1.0 e remove as tabelas antigas. |
| `migrations/004_devices.sql` | Tabela `devices` (app do celular). |
| `migrations/005_notes.sql` | v1.3: recria `records` aceitando o tipo `note` (o SQLite não altera um `CHECK`). |
| `migrations/006_open_types.sql` | v1.5: `records` sem lista fixa de tipos (quem valida é o `domain.DecodeRecord`); vieram `goal` e `recurring`. |
| `store_test.go` | Sincronização, validação, paginação e a conversão de um banco v1.0 real. |

Tabelas atuais:

| Tabela | Conteúdo |
|---|---|
| `records(type, id, data, updated_at, deleted, rev)` | Categorias, lançamentos, dívidas, preferências, notas, metas, recorrentes e contas como documentos JSON. |
| `sync_state(rev)` | Contador global de revisões. |
| `settings(key, value)` | `ai_*` (provedor de IA) e `access_*` (senha, acesso pela rede). |
| `chat_messages` | Conversa com o consultor. |
| `sessions` | Logins ativos. |
| `devices` | Apps do celular pareados (nome, hash do token, última sincronização). |
| `schema_migrations` | Quais migrations já rodaram. |

### `internal/llm/` — provedores de IA

| Arquivo | Função |
|---|---|
| `llm.go` | Interface `Provider` (`Chat` com streaming), `Config`, `New` (escolhe a implementação), cliente HTTP compartilhado. `Friendly` é o motivo da falha que aparece na tela (provedor, rede e prazo em palavras do dia a dia, sem endereço). |
| `ollama.go` | Ollama pela API nativa: contexto de 8192 tokens, `think: false`, temperatura 0,7; lista e baixa modelos; distingue "não instalado", "lento" e "precisa de login" (modelos `:cloud`). |
| `openai.go` | Qualquer API no formato `/v1/chat/completions` (a IA grátis da Rich, Groq, Gemini, OpenRouter, LM Studio). |
| `stream.go` | Leitura de NDJSON/SSE e o filtro que remove `<think>…</think>` mesmo partido entre pedaços. |
| `presets.go` | Opções prontas da tela de Ajustes (Ollama, Ollama Cloud, Groq, Gemini, OpenRouter, outro compatível). Só opções grátis: as pagas (Claude e DeepSeek) saíram em 11/2026. |
| `*_test.go` | Cada provedor contra um servidor falso que imita a API real. |

### `internal/rates/` — taxas do dia

`Fetch` busca no Banco Central (API pública do SGS, sem chave, sem nenhum dado da pessoa) a
meta da Selic (série 432), o CDI anualizado (4389) e o IPCA em 12 meses (13522), em
pontos-base. `Text` é a linha que vai nos dados do consultor, com a data. O computador guarda
por 6 horas (`internal/web/rates.go`; falhou, tenta de novo em 10 minutos e espera no máximo
2 s por pergunta); o app e o site, por dia (`cloud-ai.js`, pelo `advisor.wasm`).

### `internal/advisor/` — o consultor

| Arquivo | Função |
|---|---|
| `advisor.go` | System prompt, `BuildRequest` (histórico das últimas 12 mensagens, o resumo das mais antigas em `<conversa_anterior>`, feito sem IA, e a pergunta com o retrato e as taxas do dia) e `Ask`. Com o Otávio, "Me ajuda a começar do zero?" (`finance.StartQuestion`) liga o começo do zero até a 4ª resposta: as instruções pedem renda, contas fixas, dívidas e meta, uma por vez, e só as ferramentas de criar vão (`criar_conta_fixa` cria recorrências). Com números na mensagem, o 1º passo obriga a ferramenta (`tool_choice: "required"`) e o resultado lembra a IA dos outros itens: o modelo grátis dizia "conta criada" sem criar cartão. `Ask` também tenta de novo uma vez quando a IA diz "deixei pronto" sem ter chamado ferramenta (se repetir, a resposta diz que não conseguiu) e quando o provedor recusa por JSON quebrado na ferramenta. A categoria que a IA não diz, ou que não existe, sai das regras da importação (`importer.SuggestCategory`). As ferramentas vão só quando a pergunta pede: ação (lançar, corrigir, apagar, criar, pagar, guardar) leva as do personagem; busca nos lançamentos leva só `buscar_lancamentos`, `alterar_lancamento` e `apagar_lancamento`; conselho e conversa vão sem nenhuma e sem as linhas da voz sobre elas (`leanSystemFor`), numa chamada só e com uns 1.300 tokens a menos. Se a IA disser que deixou um cartão pronto sem ter ferramentas, uma nova tentativa vai com as do personagem. |
| `onboarding_test.go` | O começo do zero e a ferramenta `criar_conta_fixa`. |
| `snapshot.go` | `BuildFacts` (calcula tudo com o `finance`) e `Snapshot` (texto com as contas prontas e os pontos de atenção). |
| `personas.go` | O jeito de cada personagem do time aconselhar (a voz que vai nas instruções), as ferramentas de cada um e `SnapshotFor`: só as seções do resumo que o personagem usa (metade do tamanho; o Otávio recebe tudo). |
| `persona_tools.go` | As ferramentas próprias do time, todas só de leitura e com as contas do `finance`: `simular_dividas` (Otávio: valor a mais por mês, ordem, mês em que fica livre, comparado com o mínimo e com a outra ordem), `simular_meta` (Tito: quanto por mês até um prazo, ou quando chega guardando X), `achados` e `comparar_meses` (Lia) e `proximos_vencimentos` (Otávio: parcelas, faturas, contas fixas e orçamentos perto do teto). A IA escolhe a ferramenta e os valores; o número sai sempre do Go. Como modelo pequeno ou grátis às vezes pula a ferramenta, `prefetch` já roda antes a conta principal do personagem (com o valor citado na pergunta, se houver) e manda junto dos dados como "Contas prontas"; a IA do celular, que não usa ferramentas, também recebe. |
| `app_answers.go` | Perguntas de número que o app responde sozinho, antes da IA e para qualquer pessoa do time: gasto com um lugar, uma categoria ou no mês; quanto cabe no mês e se cabe um valor ("posso gastar 300?", "2 mil"); plano das dívidas, quanto deve e os juros; vencimentos; metas e reserva; assinaturas; a categoria que mais pesa; a comparação com o mês passado até o mesmo dia; o saldo do mês. Cada assunto é uma expressão na pergunta sem acentos, e a resposta usa as contas que já existem (`placeSpending`, `simulateDebts`, `upcoming`, `prefetch` do Tito, `Insights`). Na dúvida vai para a IA: conselho, ação (gastei 50, lança, cria), pergunta longa ou com duas perguntas, período que a conta não cobre, o começo do zero. No computador, a resposta do app é gravada com os números iguais ao texto: é assim que o histórico a reconhece. |
| `concepts.go` | Explicações prontas para perguntas de conceito, antes da IA: CDB, Tesouro Selic, CDI, Selic, IPCA, poupança, LCI e LCA, FGC, rotativo (e "pagar só o mínimo"), cheque especial, juros compostos, avalanche e bola de neve, score, CET, consignado, portabilidade, antecipar parcelas, o que fazer com o 13º, 50/30/20, reserva de emergência e ações. Cada uma é um texto curto e revisado, com os números da pessoa quando existem (a dívida mais cara e os juros dela ao ano, a reserva, as metas, a divisão do salário) e as taxas do dia do Banco Central; sem taxas, manda conferir. Pergunta de conceito com outra coisa junto vai para a IA. As regras para a IA continuam em `knowledge.go`. |
| `offline.go` | Resposta sem IA. `Offline` monta, só com as contas do Go e os nomes reais (não sai do aparelho), a resposta de cada personagem: Otávio (resumo do mês e o maior problema, o plano das dívidas e o mês em que fica livre, ou o que vence, conforme a pergunta), Tito (quanto guardar por mês em cada meta e a reserva) e Lia (até 3 achados, ou quanto ainda cabe no mês e nos orçamentos). `Answer` usa quando a IA falha por qualquer motivo (`Fallback`, com o aviso "A IA não respondeu agora") e, sem chamar a IA, nas perguntas de número (`app_answers.go`) e nas sugestões que só precisam de contas (`Prepared`). Com `Question.AskAI` (o "Perguntar à IA" da tela), a pergunta vai para a IA mesmo assim. A pergunta curta da taxa ("qual a selic hoje?") também tem resposta pronta quando há taxas (`internal/rates`). `OverLimit` reconhece o limite (429 e o 413 de cota por minuto do Groq): no grátis do finan_rich, a tela mostra o caminho para a chave grátis da própria pessoa. No app, o `advisor.wasm` expõe `offline` para quando nem a rede responde. |

### `internal/auth/` — senha e sessões

| Arquivo | Função |
|---|---|
| `password.go` | Hash PBKDF2-SHA256 (600 mil iterações) e verificação em tempo constante. |
| `session.go` | Tokens aleatórios de 256 bits e o hash guardado no banco. |
| `limiter.go` | Bloqueia um endereço após 5 senhas erradas em 10 minutos (o mesmo tipo de limite vale para o código de 6 dígitos, somando todos os endereços). |
| `totp.go` | Código de 6 dígitos (TOTP, RFC 6238, como os apps autenticadores): segredo, endereço `otpauth://` do QR, conferência com janela de ±30 s sem aceitar o mesmo código duas vezes, e códigos de recuperação de uso único. |

### `internal/config/` — configuração

| Arquivo | Função |
|---|---|
| `config.go` | Flags (`-addr`, `-data`, `-no-browser`) e variáveis `FINAN_*`; pasta de dados padrão de cada sistema. |

### `internal/web/` — servidor HTTP e o app do aparelho

Código Go:

| Arquivo | Função |
|---|---|
| `server.go` | `New(store, Options)`, a tabela de rotas com quem pode usar cada uma (`routes`), renderização de templates, middlewares (segurança, CSRF, log), service worker com a impressão digital dos arquivos. |
| `api.go` | `POST /api/sync`. |
| `access.go` | Login, sessões, `authorize` (a autorização de cada rota: `public`, `owner`, `ownerOrDevice` ou `localOnly`; o nível zero nega), ligar/desligar o acesso pelo celular. |
| `mfa.go` | Verificação em duas etapas no login pela rede: o passo do código depois da senha (bilhete de 5 min só na memória), códigos de recuperação, o limite do código somando todos os endereços (`codeLimiter`) e a reautenticação para mudar a segurança pela rede (`reauth`). O TOTP em si fica em `internal/auth/totp.go`. |
| `accesslog.go` | `logAccess`: o registro de acesso dos Ajustes (entradas pela rede, senha errada, pareamento, troca de senha, backup, troca da chave da IA e do Open Finance), com o endereço de quem fez; guarda os últimos 200 (`store.LogAccess`). Mapa de segurança: [SEGURANCA.md](SEGURANCA.md). |
| `backup.go` | `GET /configuracoes/backup.db`: cópia do banco (`store.BackupTo`, `VACUUM INTO`), com configurações e chat, sem os segredos em texto puro (chave da IA, segredo do Pluggy), as sessões e os aparelhos pareados. |
| `pairing.go` | Pareamento do app do celular: código, página `/parear`, `POST /api/parear`, token do aparelho, CORS de `/api/`. |
| `export.go` | `ExportApp`: grava as telas do app (casco + `static/`) para o Capacitor. |
| `lan.go` | Endereços da rede local para o celular e QR code. |
| `tailscale.go` | Detecta o Tailscale e o endereço `https://` deste computador. |
| `aiconfig.go` | Lê e grava a configuração da IA; verifica se o Ollama e o modelo estão prontos. |
| `settings.go` | Tela de Ajustes, testar conexão, baixar modelo. |
| `chat.go` | API do Consultor: `GET /api/chat` (conversa e estado da IA), `POST /api/chat` (pergunta, resposta em SSE) e `POST /api/chat/limpar`. No computador pelo navegador; no app, com o token. |
| `sse.go` | Envio de Server-Sent Events. |
| `redirect.go` | Redirecionamento com mensagem (padrão POST/redirect/GET). |
| `generate.go` | `//go:generate` que cria `static/finance.wasm`. |
| `*_test.go` | Integração: páginas, sincronização, login, acesso pela rede, chat com IA falsa. |

Templates (`templates/`, renderizados no servidor; arquivos com `_` são parciais):

| Arquivo | Função |
|---|---|
| `_layout.html` | Estrutura comum: metas do PWA, topo com indicador de sincronização, menu (abas no rodapé no celular), ícones. |
| `_aistatus.html` | Avisos de Ollama ausente ou modelo não baixado, com o botão de baixar. |
| `app.html` | Casco das telas de dados e do Consultor (`<div id="app">`), preenchido pelo JavaScript. |
| `settings.html`, `login.html` | Telas que dependem do servidor. |
| `pair.html` | Página aberta pelo QR code de pareamento: leva ao app ou explica como instalá-lo. |

Arquivos do navegador (`static/`):

| Arquivo | Função |
|---|---|
| `js/main.js` | Entrada do app: carrega dados e regras, monta a tela, salva alterações, navega sem recarregar, mostra o status da sincronização, apaga os dados do aparelho ao sair. |
| `js/db.js` | Banco local: `records` (cópia dos dados), `outbox` (fila), `meta` (cursor). Escolhe o SQLite ou o IndexedDB, copia o IndexedDB para o SQLite uma vez (o IndexedDB fica como backup) e deixa uma aba por vez com o SQLite ("Usar aqui"). |
| `js/db-sqlite.js` | O SQL do banco local, igual na web (Worker) e no SQLite nativo do app. Bytes viram JSON e voltam a ser bytes; chaves de criptografia (`CryptoKey`) ficam no IndexedDB. |
| `js/sqlite-worker.js` | Worker com o SQLite WebAssembly (`vendor/sqlite`), gravando no OPFS pelo modo `opfs-sahpool`. |
| `js/sqlite-native.js` | O mesmo contrato sobre o SQLite nativo do app (plugin `@capacitor-community/sqlite`), com as chamadas numa fila para uma transação não se misturar com outra. |
| `js/db-idb.js` | O banco no IndexedDB: o de antes, a reserva onde o SQLite não abre e o backup da migração. |
| `js/sync.js` | Ciclo de sincronização e seus gatilhos. |
| `js/device.js` | Para onde sincronizar: o próprio servidor (navegador) ou o computador pareado (app do celular, com token). |
| `js/finance.js` | Carrega o `finance.wasm` e expõe as funções em JavaScript. |
| `js/ui.js` | `html` com escape automático (evita injeção), UUID, datas, mensagens. |
| `js/pages/dashboard.js` | Painel do mês: totais, divisão do salário, gastos por categoria, visão anual. Também exporta o seletor de mês e os cartões de totais usados pelos lançamentos. |
| `js/pages/transactions.js` | Lançamentos: formulário (categorias filtradas por entrada/saída; num lançamento novo, a categoria vem da descrição enquanto a pessoa não escolhe uma, com as regras da importação, `importer.SuggestCategory` pelo `finance.wasm`), lista do mês, busca e filtros (no endereço, então voltar e avançar funcionam), apagar, "copiar do mês anterior". |
| `js/pages/accounts.js` | Contas e cartões: cadastro, saldos, faturas e o painel de patrimônio (também usado na Análise). |
| `js/pages/welcome.js` | Primeiro uso guiado, mostrado no Painel até a pessoa terminar ou pular. |
| `js/pages/debts.js` | Dívidas: "Onde está o problema" (`finance.diagnose`) com os cortes para marcar (`?cortes=`), o plano numa frase (o que pagar primeiro, em quantos meses, juros economizados), valor a mais por mês (`?extra=`), gráfico plano × só o mínimo, calendário mês a mês agrupado por ano (com o mês em que cada dívida é quitada), prazos em anos e meses, faturas abertas dos cartões, cadastro e edição. |
| `js/pages/categories.js` | Divisão do salário (percentuais) e categorias (criar, apagar se nada a usa: regra em Go). |
| `js/pages/notes.js` | Notas: criar, editar, fixar, buscar, apagar e exportar cada uma em PDF ou texto. |
| `js/pages/export.js` | Exportar (Excel, PDF, CSV por período), backup e restauração. |
| `js/pages/import.js` | Importar extrato: enviar o arquivo, revisar (marcar, editar descrição, escolher categoria), pedir à IA e importar. |
| `js/pdftext.js` | Extrai o texto de PDFs com o pdf.js (carregado só quando preciso), linha por linha, com suporte a senha. |
| `vendor/pdfjs/` | pdf.js 6.3 (Mozilla, Apache-2.0), build legacy, embutido para funcionar offline. |
| `js/pages/goals.js` | Metas: criar, editar, apagar; cartões de progresso (também usados no painel). |
| `js/notes-save.js` | Salva uma resposta do consultor como nota e grava o que ele propôs (depois do toque no botão). |
| `js/native.js` | Só no app do celular: leitor de QR e lembretes do time (vencimentos de dívidas e faturas, achados da semana, plano do mês ou balanço das metas no dia do salário). Os lembretes não pedem alarme exato, e sem a permissão de notificação ficam desligados (o app pede uma vez; ligar nos Ajustes pede de novo). |
| `js/exporter.js` | Entrega o arquivo gerado: download no navegador; no app do celular, salva e abre o menu de compartilhar (plugins Filesystem e Share do Capacitor). |
| `js/pages/advisor.js` | Consultor, no computador, no app e no site: o time, a conversa pela `/api/chat` (no app, também pela nuvem ou dentro do celular), os cartões de confirmar e "Os números do app". |
| `js/pages/device.js` | Só no app do celular: Ajustes (pareamento, QR, lembretes). |

Cada tela exporta `render(ctx)` (devolve o HTML) e, se tiver formulário, `bind(root, ctx)`
(liga os eventos). O `ctx` traz os dados (`ledger`), o mês, os parâmetros da URL e as ações
`save`, `remove`, `refresh`, `go` e `error`, criadas pelo `main.js`.

| Arquivo | Função |
|---|---|
| `js/wasm_exec.js` | Gerado: o "runtime" do Go para WebAssembly (copiado do Go instalado). |
| `finance.wasm` | Gerado: as regras em Go compiladas. |
| `app.js` | Utilitários de todas as telas: SSE (`postSSE`, `readSSE`), markdown do Consultor, botão de baixar modelo, botão "Instalar app", registro do service worker. |
| `settings.js` | Comportamento da tela de Ajustes. |
| `sw.js` | Service worker: guarda casco, scripts e `.wasm`; abre offline. |
| `manifest.webmanifest`, `icons/`, `favicon.svg` | Instalação como app (PWA). |
| `offline.html` | Mostrada quando uma tela que precisa do servidor é aberta sem conexão. |
| `app.css` | Estilos, tema claro/escuro (tokens em `:root` e `:root[data-theme="dark"]`), layout do celular. |
| `js/theme.js` | Tema automático, claro ou escuro (escolha em Ajustes, guardada só no aparelho); roda no `<head>` para a tela não piscar. |

### `tools/`, `e2e/`, `scripts/`, `.github/`

| Arquivo | Função |
|---|---|
| `tools/wasmbuild/main.go` | Compila `cmd/finanwasm` para `static/finance.wasm` e copia o `wasm_exec.js` (funciona em qualquer sistema). |
| `tools/mobilebuild/main.go` | Grava `mobile/www` (as telas do app do celular) com `web.ExportApp`. |
| `e2e/package.json` | Dependência dos testes no navegador (Playwright) e o comando `npm test`. |
| `e2e/offline.test.mjs` | Teste no Chromium: online, desligar o servidor, reabrir offline, lançar, religar, sincronizar, segundo aparelho. |
| `e2e/app.test.mjs` | Teste do app do celular no Chromium: pareamento, sync com token, offline, aparelho removido. |
| `e2e/export.test.mjs` | Notas, exportação (xlsx, PDF, CSV, inclusive offline), backup e restauração no Chromium. |
| `e2e/import.test.mjs` | Importação de fatura CSV, extrato OFX e fatura em PDF, sugestões, reimportação sem duplicar e aprendizado pelo histórico. |
| `e2e/plans.test.mjs` | Recorrentes (gera os meses, não duplica, apagado não volta), aviso de vencimento e metas no painel. |
| `scripts/install.sh` | Instalador de uma linha para macOS e Linux. |
| `.github/workflows/ci.yml` | A cada PR/push na main: gera o `.wasm`, formatação, vet, testes com race, regras como WebAssembly, compilação para todos os sistemas, os testes no navegador, o APK de teste do Android aberto num emulador e o app iOS compilado para o simulador. |
| `.github/workflows/release.yml` | Publica uma versão (por tag ou pelo botão *Run workflow*) e anexa o APK do Android. |

---

## Formato dos dados sincronizados

```json
{ "type": "transaction",
  "record": { "id": "6f1c…", "updatedAt": 1791760000000, "kind": "saida",
              "description": "Mercado", "amountCents": 9000,
              "categoryId": "cat-5", "date": "2026-10-12" } }
```

- Valores em **centavos** (`int64`); juros em **pontos-base** (1,99% = 199).
- Datas `AAAA-MM-DD`; `updatedAt` em milissegundos desde 1970 (UTC).
- IDs da v1.0 viraram `cat-3`, `tx-10`, `debt-2`; os novos são UUID.

## Testes

| Comando | O que cobre |
|---|---|
| `make test` | `gofmt`, `go vet`, todos os testes Go e as regras rodando como WebAssembly no Node. |
| `go test -race ./...` | Os mesmos testes com o detector de race conditions (o CI roda assim). |
| `make e2e` | O ciclo offline completo num navegador de verdade, e o app do celular (pareamento e sync com token). |

Nada usa a rede: o banco é SQLite em memória e os provedores de IA são servidores falsos que
imitam o Ollama e as APIs no formato da OpenAI.

## Como estender

- **Nova regra de cálculo:** escreva em `internal/finance` com teste; se uma tela precisar,
  inclua na view (`view.go`) e, se for nova, exponha em `wasmapi` + `cmd/finanwasm`.
- **Novo tipo de registro** (ex.: metas): tipo com `Meta` e `Validate` em `domain`; caso em
  `domain.DecodeRecord`; o tipo no `CHECK` de `records` (nova migration); lista no `Ledger` e
  em `db.loadLedger`; tela em `static/js/pages/`.
- **Nova tela de dados:** módulo em `static/js/pages/`, rota em `main.js` (`ROUTES`) e em
  `server.go` (`appShell`), e o arquivo na lista `PRECACHE` do `sw.js`.
- **Novo provedor de IA:** implemente `llm.Provider`, registre em `llm.New` e adicione um preset.
- **Mudar o banco:** nova migration `00N_*.sql`; nunca edite uma já publicada.
