# Guia de uso do finan_rich

Controle financeiro pessoal que roda no seu computador: lançamentos, divisão do salário
(50/30/20 ou a sua), dívidas e um **consultor com IA grátis** que conversa sobre os seus
números reais. Seus dados ficam num arquivo no seu PC, sem conta e sem nuvem.

> Este guia é para quem já está testando o app: o que ele faz hoje e como instalar e usar. O que estamos desenvolvendo, a arquitetura e o jeito de trabalhar estão no [README](../README.md).

## O que o app faz hoje

- **Painel do mês**: entradas, saídas, saldo, quanto você guardou, divisão do salário
  (planejado x realizado), gastos por categoria e visão anual.
- **O time**: três personagens cuidam cada um de um assunto. Otávio (organização e
  dívidas, quem atende primeiro), Lia (hábitos e orçamento) e Tito (metas e reserva) assinam os avisos do sininho,
  contam no cartão "O que o time viu" o que acharam e conversam no Consultor, cada um do
  seu jeito. Avisos: dívida vencendo, dívida que cresce, grupo acima da meta do mês, gasto
  fora do padrão e meta atrasada ou atingida. O sininho, no alto de toda tela, mostra
  quantos avisos há; tocar num leva à tela dele, e "Limpar tudo" esvazia a lista em todos
  os aparelhos (o aviso volta se a situação mudar). Cada aviso e cada resumo do time tem
  "Perguntar para ...": abre o Consultor com quem avisou e a pergunta já escrita (as de
  vencimento, dívida, metas e gastos o app responde sozinho, sem IA). No app do celular, lembretes mesmo sem
  internet: Otávio antes de cada vencimento (dívidas e faturas), Lia toda segunda e, no dia do
  salário, o plano do mês (com dívida em aberto) ou o balanço das metas.
- **Vai dar até o próximo salário?** (Início): o saldo das contas hoje e, dia a dia, o que está
  registrado para entrar e sair antes do salário (recorrências, lançamentos futuros, parcelas e
  faturas). Diz o primeiro dia em que falta dinheiro ou quanto sobra por dia. Precisa da conta com
  saldo e do salário marcado em *Repetir todo mês*; o gasto do dia a dia não entra na lista.
- **Lançamentos** por categoria, com *Repetir todo mês* (salário, aluguel, assinaturas entram
  sozinhos, na conta escolhida; dá para trocar a conta em *Recorrências*), *Copiar do mês anterior* e busca com filtros (texto sem ligar para acento,
  categoria, tipo, faixa de valor, um mês ou todos) que soma o que achou.
- **Contas e cartões**: saldo de cada conta, fatura atual e próxima do cartão (pelo dia de
  fechamento e vencimento), compra parcelada (cada parcela cai na fatura do mês dela) e o
  patrimônio mês a mês (contas menos cartões em aberto e dívidas).
- **Orçamento por categoria**: um teto por mês em cada categoria, com barra no painel e
  aviso aos 80% e ao estourar.
- **Primeiro uso guiado**: na primeira vez, o painel mostra um passo a passo (quanto ganha,
  divisão do salário, dívidas e uma meta).
- **Metas** com valor e prazo: quanto já juntou e quanto guardar por mês para chegar lá.
- **Análise de gastos**: gastei onde (iFood, Uber, mercado…), ritmo do mês contra o mês
  passado com a projeção de como fecha, quanto ainda dá para gastar por dia, categorias
  contra a sua média, assinaturas com o custo anual e onde dá para economizar
  ([ANALISE.md](ANALISE.md)).
- **Gráficos** em todas as telas (Chart.js): rosca dos gastos por grupo, ano com entradas,
  saídas e saldo, ritmo do mês, plano das dívidas e patrimônio. Passe o dedo para ver o valor
  de cada mês ou dia; cada gráfico também abre em tabela.
- **Importar extrato** do banco (OFX, CSV ou a fatura do cartão em PDF: Nubank, Itaú, BB,
  Bradesco, Inter, Caixa...):
  sugere a categoria de cada lançamento pelo seu histórico e pela descrição (iFood, Uber,
  Netflix...), aprende com as suas correções, não duplica o que já foi importado, avisa o
  que parece já lançado à mão e deixa de fora o pagamento da fatura do cartão. Para o que
  sobrar sem categoria, a IA pode sugerir (recebe só as descrições). Escolha de qual conta
  ou cartão é o arquivo: as compras entram na fatura, e o próximo extrato da mesma conta já
  vem com ela escolhida.
- **Dívidas**: primeiro o diagnóstico, feito só com os seus números (sem IA): a dívida mais
  cara, o que mais pesou no mês e onde dá para guardar (sobra dos últimos meses, compras
  frequentes como delivery, assinaturas), cada corte com quantos meses antes você sai e quanto
  de juros deixa de pagar. Marque os cortes e o plano se refaz. Depois, um plano numa frase (o que pagar primeiro, em quantos meses você sai das
  dívidas e quanto de juros economiza), com o valor que dá para pagar a mais por mês e um
  gráfico do plano contra pagar só o mínimo, e o calendário mês a mês de quanto pagar em
  cada dívida até a última acabar. Avisa quando o mínimo não cobre os juros e mostra
  as faturas abertas dos cartões.
- **Notas**: metas, combinados e ideias, com busca e notas fixadas. O consultor lê as mais
  recentes para entender seus planos.
- **Exportar**: planilha do Excel (.xlsx) com abas de resumo, lançamentos, categorias,
  divisão do salário, dívidas e notas; relatório em PDF; CSV; e cada nota em PDF ou texto.
  Os arquivos são gerados no próprio aparelho, mesmo sem internet.
- **Consultor IA**: tire dúvidas sobre dívidas, cortes de gastos, metas e reserva de
  emergência; pergunte "quanto gastei com iFood este ano?"; salve respostas como nota.
  Ele busca lançamentos de qualquer período por conta própria e faz o que você pedir por
  mensagem: lançar ("lança 30 reais do cinema"), corrigir ("o Uber de ontem foi 32,50"),
  apagar, criar metas, cadastrar dívidas, guardar dinheiro numa meta ("guardei 500 na
  viagem") e pagar dívidas ("paguei 500 do cartão", que baixa o saldo e lança o gasto). Cada mudança vira um cartão com um botão
  (**Adicionar**, **Alterar**, **Apagar**): nada muda sem você tocar nele, e os cartões
  ficam na conversa. Também dentro do app do celular, inclusive **sem computador**: o
  celular chama uma IA na nuvem com plano grátis (Groq, Gemini) com os nomes de lojas,
  dívidas e metas trocados por apelidos antes de sair, e a chave guardada cifrada. Sem
  internet, o time responde com as contas do próprio app.
  Por padrão usa modelos abertos (Qwen, DeepSeek, Llama...) rodando no seu PC pelo Ollama.

## Como usar

### 1. Instale o finan_rich (um comando)

**Windows**: abra o **PowerShell** (menu Iniciar → digite *PowerShell*) e cole:

```powershell
irm https://raw.githubusercontent.com/alexandreserra1/finan_rich/main/scripts/install.ps1 | iex
```

**macOS e Linux**: abra o **Terminal** e cole:

```bash
curl -fsSL https://raw.githubusercontent.com/alexandreserra1/finan_rich/main/scripts/install.sh | sh
```

Pronto: o finan_rich aparece no menu Iniciar e na Área de Trabalho (Windows), em
Aplicativos e no Launchpad (macOS) ou no menu de aplicativos (Linux). Ele abre em janela
própria, como um programa (usa o Edge, Chrome, Brave ou Chromium que você tiver; sem
nenhum deles, abre no navegador padrão). Para fechar: **Ajustes → Fechar o finan_rich**.

- **Atualizar**: rode o mesmo comando de novo. Seus dados ficam onde estão. Quando sai
  versão nova, o finan_rich avisa no topo da tela, já com o comando. Para isso ele consulta
  uma vez por dia o endereço `github.com/.../releases/latest` (nenhum dado seu vai junto);
  `FINAN_UPDATE_CHECK=0` desliga.
- **Desinstalar** (os dados ficam): no Terminal,
  `curl -fsSL https://raw.githubusercontent.com/alexandreserra1/finan_rich/main/scripts/install.sh | sh -s -- --uninstall`;
  no PowerShell,
  `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/alexandreserra1/finan_rich/main/scripts/install.ps1))) -Uninstall`.
- **Prefere um gerenciador de pacotes?**
  - Homebrew (macOS e Linux):
    `brew tap alexandreserra1/finan_rich https://github.com/alexandreserra1/finan_rich && brew trust alexandreserra1/finan_rich && brew install --cask finan_rich`
    (atualiza com `brew upgrade`; pelo brew o programa abre pelo terminal, com `finanrich`).
  - Scoop (Windows):
    `scoop bucket add finan_rich https://github.com/alexandreserra1/finan_rich; scoop install finan_rich`
    (cria o atalho no menu Iniciar; atualiza com `scoop update finan_rich`).
- O instalador confere o arquivo baixado com o `checksums.txt` da versão antes de instalar.
  Instalando pelo terminal, o Windows e o macOS não mostram o aviso de "editor
  desconhecido" (que só aparece em arquivo baixado pelo navegador).
- Prefere baixar à mão? Os arquivos estão em
  [Releases](https://github.com/alexandreserra1/finan_rich/releases): extraia e abra o
  `finanrich` (`finanrich.exe` no Windows).

### 2. (Opcional) Ative o consultor com IA

A opção recomendada é grátis, sem cadastro e privada:

1. Instale o **Ollama**: https://ollama.com/download
2. No finan_rich, abra **Configurações** e clique em **Baixar modelo agora** (download único
   de ~6,6 GB do modelo `qwen3.5:9b`, da Alibaba).

Pronto. O resto do app funciona mesmo sem IA.

Qual modelo escolher no Ollama:

| Memória do PC | Modelo | Observação |
|---|---|---|
| 16 GB ou mais | `qwen3.5:9b` (padrão) | Raciocina melhor |
| 8 GB | `qwen3.5:4b` | Bom em português, mais leve |
| Pouca memória | `qwen3.5:2b` | Mais simples, mas roda em quase tudo |

Quer o mais inteligente sem pesar no PC? Escolha **Ollama Cloud** em Configurações: modelos
gigantes (Qwen3.5, Kimi, GLM) nos servidores do Ollama, grátis com uma conta e limite de
uso. Rode `ollama signin` uma vez para entrar.

**Como o consultor acerta as contas:** modelos pequenos entendem bem a situação, mas erram
aritmética. Por isso o app faz todas as contas (juros de cada dívida, sobra depois das
parcelas, reserva de emergência, prazo para quitar) e entrega prontas ao modelo, que só
interpreta e aconselha. Em testes com dados reais, isso levou o `qwen3.5:9b` de "erra quase
toda conta" para acertar prazos e valores. Planos de divisão livres, montados pelo próprio
modelo, ainda podem ter somas erradas: confira os números antes de seguir.

Não quer instalar nada? Em **Configurações** dá para usar uma IA na nuvem, sempre de graça
(a Rich não oferece IA paga):

| Provedor | Custo | Chave |
|---|---|---|
| Rich grátis | Grátis, com limite por dia | Não precisa |
| Groq | Plano grátis | Grátis em console.groq.com |
| Google Gemini | Plano grátis | Grátis em aistudio.google.com |
| OpenRouter | Modelos `:free` grátis | Grátis em openrouter.ai |
| Outro compatível com OpenAI | Grátis no seu computador | LM Studio, vLLM... |

Na nuvem, o resumo das suas finanças é enviado ao provedor junto com cada pergunta.

### 3. (Opcional) Traga os lançamentos direto do banco (Open Finance, grátis)

Pelo **Meu Pluggy**, o Open Finance oficial chega ao finan_rich sem custo. Cada pessoa usa a
própria conta, e os dados vão do banco para o seu computador ou celular sem passar por
servidor do finan_rich (por que é assim: [OPEN-FINANCE.md](OPEN-FINANCE.md)).

1. Crie uma conta grátis em [dashboard.pluggy.ai](https://dashboard.pluggy.ai), crie uma
   *Application* e copie o **Client ID** e o **Client Secret**.
2. Em [meu.pluggy.ai](https://meu.pluggy.ai), conecte seus bancos (a autorização é feita no
   app do banco).
3. No painel da Pluggy: sua Application → *Ir para Demo* → ⋮ → *Copiar Item ID* (um por banco).
4. Cole os três em **Ajustes → Open Finance** (no computador ou no app). Ele busca sozinho a
   cada 6 horas (o programa do computador, enquanto estiver aberto, mesmo com o navegador
   fechado; o app, com ele aberto) e avisa no sininho quantos lançamentos novos chegaram;
   para buscar na hora, use **Importar → Buscar do banco**. Os lançamentos passam
   pela mesma revisão da importação de arquivo (nada entra sem você conferir) e buscar de
   novo não duplica.

No **Android**, o app também lê as notificações dos apps de banco (compra aprovada, Pix
recebido): em **Importar → Notificações do banco**, autorize uma vez e cada aviso vira um
lançamento para você conferir. Tudo fica no celular.

Faça os passos 1 a 3 durante o período de teste da conta Pluggy (cerca de 15 dias): depois os
bancos já conectados continuam funcionando, mas não dá para conectar outros. A importação de
arquivo (OFX, CSV, PDF) continua sendo o caminho que funciona sempre.

### Sem internet (modo offline)

Cada aparelho (computador ou celular) guarda uma cópia dos seus dados. Sem conexão com o
computador onde o finan_rich roda, o app continua funcionando: você consulta, lança,
edita e apaga normalmente. As alterações ficam numa fila e são enviadas sozinhas quando a
conexão volta; o indicador no topo mostra *Sincronizado*, *Offline · N pendente(s)* etc.
Se o mesmo item for alterado em dois aparelhos, vale a alteração mais recente.

O que precisa do computador ligado: o **Consultor IA** (a IA roda nele) e os **Ajustes**.

- **No computador**, com o app instalado (botão *Instalar app*), ele abre mesmo com o
  finan_rich fechado.
- **No celular pelo Wi-Fi** (`http://192.168...`), os dados ficam no celular e o app aguenta
  a conexão cair enquanto estiver aberto. Para **abrir o app sem conexão** e sincronizar
  **de fora de casa**, use o Tailscale (grátis): veja *Ajustes → Usar no celular sem
  conexão*. Ele dá ao seu computador um endereço `https://` acessível só pelos seus aparelhos.

### No site, sem instalar nada

Abra **https://finan-rich-ia.vercel.app**. São as mesmas telas do app, e o site só funciona
com **Entrar com Google** (o computador de quem abre o site pode ser de outra pessoa). Os
dados ficam no navegador e no seu Google Drive (numa pasta que só o finan_rich usa) e aparecem
iguais em outros navegadores. Ao sair, eles saem do navegador e continuam no Drive; sem usar por
30 minutos, o site pede para entrar de novo. Nenhum servidor do finan_rich guarda seus dados.
Quem quer usar sem conta usa o programa do computador ou o app do celular. No programa do
computador, **Ajustes → Conta Google** liga a mesma conta, e os dados do site e do computador
ficam juntos. Detalhes em [GOOGLE.md](GOOGLE.md).

### No celular

**App Android**: abra **https://finan-rich-ia.vercel.app/baixar** no celular, ou aponte a câmera
para o QR code dessa página (ou dos Ajustes do programa do computador, em *App do celular*),
baixe e instale. Quando sai versão nova, o próprio app avisa. Para parear, no computador, vá
em **Ajustes → App do celular → Parear um celular**. Aponte a câmera para o QR code e
confirme no app. O app abre sem internet, guarda os dados no
celular e sincroniza com o computador pelo Wi-Fi. Detalhes em [MOBILE.md](MOBILE.md).

**Pelo navegador** (Android ou iPhone, sem instalar nada): o finan_rich roda no seu
computador, e o celular acessa pelo Wi-Fi de casa:

1. No computador, abra **Ajustes → Acesso pelo celular**, crie uma senha e clique em
   **Ligar acesso pelo celular**.
2. Aponte a câmera do celular para o **QR code** que aparece (ou digite o endereço,
   algo como `http://192.168.0.10:8080`) e entre com a senha.
3. Para ter o ícone na tela inicial: no Android (Chrome), menu ⋮ → *Adicionar à tela
   inicial*; no iPhone (Safari), Compartilhar → *Adicionar à Tela de Início*.

A interface se adapta ao celular (menu no rodapé, listas em cartões). Os dados e a IA
continuam no computador, que precisa ficar ligado com o finan_rich aberto. No computador
a senha não é pedida.

### Como aplicativo no computador

O instalador (passo 1) já cria o ícone e abre o finan_rich em janela própria. Se você
baixou à mão, dá para fazer o mesmo no Chrome ou no Edge: **Instalar app** no topo da
página (ou o ícone de instalar na barra de endereço).

### Seus dados e backup

Tudo fica no arquivo `finan.db`, cujo caminho aparece no terminal ao abrir o app:

- **Windows**: `%AppData%\finan_rich\finan.db`
- **macOS**: `~/Library/Application Support/finan_rich/finan.db`
- **Linux**: `~/.config/finan_rich/finan.db`

Para fazer backup, use **Exportar e backup** (no menu Ajustes ou em `/exportar`):

- **Backup (.json)**: todos os seus registros num arquivo, em qualquer aparelho, mesmo sem
  internet. *Restaurar backup* traz de volta tudo que estava nele (inclusive o que foi
  apagado depois) e mantém o que você criou depois; os outros aparelhos recebem na
  sincronização.
- **Banco completo (.db)**: só no computador, inclui também a configuração da IA e a conversa
  com o consultor. Para restaurar, feche o app e troque o arquivo `finan.db` por ele.

Para analisar no Python: `pd.read_excel("finan_rich_2026.xlsx", sheet_name="Lançamentos")`
ou `pd.read_csv("finan_rich_lancamentos_2026.csv", sep=";", decimal=",")`.

### Docker (alternativa)

```bash
docker compose up -d     # http://localhost:8080
```

O app procura o Ollama instalado no seu sistema. No Mac, prefira o Ollama nativo: dentro
do Docker ele não usa a GPU. Veja os comentários em `docker-compose.yml`.

### Num servidor (acesso de qualquer lugar)

Para usar fora de casa, rode o finan_rich num servidor (uma VPS, por exemplo) e **defina
uma senha** com `FINAN_PASSWORD`: com ela, todo acesso pede login, inclusive o local.

```bash
FINAN_PASSWORD='uma-senha-forte' docker compose up -d
```

Use HTTPS na frente (um proxy reverso como Caddy, ou o Tailscale para acessar só dos seus
aparelhos, sem expor nada na internet). Num servidor geralmente não há GPU para o Ollama:
use um provedor na nuvem (Ollama Cloud, Groq, OpenRouter...) em Ajustes.
