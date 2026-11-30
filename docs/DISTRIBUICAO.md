# Como o app chega ao celular (sem pagar loja)

| Onde | Custo | Atualiza | Situação |
|---|---|---|---|
| **QR code / página `/baixar` do site** (APK no Cloudflare Pages) | grátis | o app avisa e baixa a versão nova | ✅ no ar desde a v1.11.0 (19/11/2026) |
| iPhone pelo Safari (Tela de Início) | grátis | sim (é o site) | ✅ já funciona |
| Play Store | US$ 25 uma vez | sim | não planejado (sem gasto) |
| App Store / TestFlight | US$ 99 por ano | sim | não planejado (sem gasto) |

O código da Rich não é mais aberto (licença em [LICENSE](../LICENSE)), então o F-Droid e o
IzzyOnDroid, que só aceitam código aberto, saíram. Decisão e alternativas em
[ADR-003](decisions/ADR-003-download-por-qr-code.md).

## Android: QR code e página de download

1. A pessoa aponta a câmera do celular para o QR code. Ele aparece na página
   `https://finan-rich-ia.vercel.app/baixar` (aberta no computador) e nos Ajustes do programa
   do computador (*App do celular*). O QR abre a mesma página no celular.
2. No celular, **Baixar o app** busca o APK (`/baixar/android` redireciona para o Cloudflare Pages).
3. O Android pede, uma vez, para permitir instalar apps do navegador. Depois, **Instalar**.

**Versões novas:** cada release publica o APK e o `android/latest.json` no Cloudflare Pages, de uma vez só.
Ao abrir, o app confere `/baixar/versao` e, se houver versão nova, avisa e mostra em Ajustes
o botão **Baixar a versão X**, que abre o download no navegador. O Android instala por cima
(mesma chave de assinatura) e os dados ficam.

Código: `site/baixar.html` (a página), `site/download.go` (rotas `/baixar/android`,
`/baixar/versao` e `/baixar/qr.png`), `newVersion` em `js/native.js` (o aviso no app) e o job
`android` de `.github/workflows/release.yml` (publica no Pages).

### Ligar o Cloudflare Pages (uma vez, grátis, sem cartão)

O plano grátis do Pages não pede cartão, não tem limite de tráfego e aceita arquivos de até
25 MB. O CI barra o APK a partir de 19 MiB (19 × 1024 × 1024 bytes). O limite era 18 MiB e
subiu em 30/11/2026, quando a main já estava a 2 KB dele (18.430 KB; o da v1.11.0 tem
18.802.755 bytes). Entre o novo limite e o teto do Pages restam uns 6 MB, e o app ainda
carrega uns 14 KB comprimidos de código que só o site usa (a landing): a próxima subida deve
vir depois de uma dieta do APK, não antes. Fica separado da Vercel: um pico de
downloads não gasta a cota do site nem da IA grátis. O R2 da Cloudflare pede cartão e a
Vercel divide 100 GB por mês entre todos os projetos (ADR-003).

1. Crie uma conta grátis em <https://dash.cloudflare.com>.
2. Copie o **Account ID**: em **Workers & Pages**, ele aparece na coluna da direita (ou no
   endereço da página, logo depois de `dash.cloudflare.com/`).
3. Em **My Profile → API Tokens → Create Token → Create Custom Token**, dê um nome
   (`finan_rich release`) e, em **Permissions**, escolha **Account → Cloudflare Pages →
   Edit**. Em **Account Resources**, deixe só a sua conta. Crie e copie o token (ele só
   aparece uma vez; a chave nunca no chat).
4. No GitHub, **Settings → Secrets and variables → Actions**, crie os secrets
   `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN`.

**Estado em 19/11/2026: no ar.** A v1.11.0 foi a primeira publicação no Pages. A v1.10.1,
de 10/11, tinha caído ao mandar o APK: o token estava com uma quebra de linha ("invalid
header value"). O nome `finan-rich-app` estava livre, então o endereço é
`https://finan-rich-app.pages.dev`, já gravado no `apkBase` (`site/download.go`). Conferido
depois da publicação:

- o `android/latest.json` diz 1.11.0;
- a soma SHA-256 do APK baixado bate com a do `latest.json`;
- o certificado da assinatura é `CN=finan_rich`.

O SHA-256 do certificado, como o `apksigner verify --print-certs` mostra, é
`32b2dc8e12713a743e617386a297353732aabdebd6210630cd3403d3ad7b0342`. Confira esse valor a
cada publicação: com outro certificado, o app não instala por cima e a pessoa perde a
atualização.

Antes de publicar, rode **Actions → Diagnóstico do Cloudflare → Run workflow**. Ele
aponta secrets ausentes, espaços, quebras de linha e caracteres invisíveis, sem mostrar
os valores. Depois consulta os projetos Pages, sem criar nem publicar nada. Uma lista
vazia é normal antes da primeira publicação. Essa consulta confirma acesso de leitura,
não a permissão de escrita. A Release faz a mesma checagem antes de compilar ou criar tag.

A primeira Release cria o projeto `finan-rich-app` e mostra no log o endereço
(`https://finan-rich-app.pages.dev`, ou outro, se o nome estiver ocupado). Esse endereço vai
em `apkBase` (`site/download.go`); só então `/baixar/android` passa a baixar. Sem os
secrets, a Release falha na etapa do APK (para não publicar pela metade). Com domínio próprio
no Cloudflare, dá para usar `download.<domínio>` no lugar do `pages.dev`.

### A verificação de desenvolvedor do Google

Desde 30/09/2026, no Brasil, o Android passou a exigir desenvolvedor verificado para apps
de lojas participantes; em 2027 a regra chega a todos os apps em celulares certificados.
Sem a verificação (US$ 25 e documento com foto, no Android Developer Console), quem instalar
o APK pode cair num "fluxo avançado": ligar o modo desenvolvedor, reiniciar o celular e
esperar 24 horas. A escolha foi não gastar (ADR-003). Caminhos grátis quando isso valer:
o site pelo navegador, que vira ícone na tela inicial e não passa por essa regra, e a conta
grátis de distribuição limitada (até 20 aparelhos, para testes).

## Computador: Homebrew, Scoop e winget

Todos gratuitos. Este repositório serve de *tap* do Homebrew
(`Casks/`) e de *bucket* do Scoop (`bucket/`): o GoReleaser atualiza os dois a cada release
e o workflow **Pacotes** instala, abre e desinstala nos três sistemas para conferir.

**winget** (o gerenciador que já vem no Windows 10/11): os pacotes ficam no repositório
`microsoft/winget-pkgs`, e cada versão nova vira um pedido (pull request) revisado pela
Microsoft, de graça. Para o GoReleaser abrir esse pedido sozinho:

1. Faça um fork de <https://github.com/microsoft/winget-pkgs> na sua conta.
2. Crie um token em GitHub → Settings → Developer settings → *Fine-grained tokens*, com
   acesso ao fork (`Contents` e `Pull requests`: leitura e escrita).
3. Cadastre o token como secret `WINGET_GITHUB_TOKEN` neste repositório.

Na release seguinte, o pedido é aberto; depois de aprovado, funciona
`winget install alexandreserra1.finan_rich`. Sem o secret, essa etapa é pulada.

## iPhone sem App Store

A Apple não deixa instalar apps de fora da App Store sem a conta paga. O caminho grátis é
usar o finan_rich pelo **Safari**, que vira um ícone na tela de início, com a cara de um
app.

**Para os clientes (recomendado):**

1. No computador, em Ajustes, ligue o acesso pela rede (com senha).
2. No iPhone, leia com a câmera o QR code dos Ajustes (ou abra o endereço no Safari).
   A página de pareamento reconhece o iPhone e mostra os passos.
3. Entre com a senha e toque em **Compartilhar → Adicionar à Tela de Início**.

Pelo Wi-Fi de casa (endereço `http://`), o app funciona enquanto o computador está
ligado e na mesma rede. Para **abrir sem internet e sincronizar de qualquer lugar**, o
iPhone precisa de um endereço `https://`, e o jeito grátis é o **Tailscale** (no
computador: Ajustes → *Usar no celular sem conexão e fora de casa*).

O que muda em relação ao app nativo: os lembretes de vencimento (notificações agendadas)
não existem no Safari; o resto (lançamentos, importação, metas, dívidas, notas,
exportação e consultor) é igual.

**Para você testar o app nativo no seu iPhone, sem pagar:**

- **Xcode com Apple ID grátis** (precisa de um Mac): `make mobile`, depois
  `cd mobile && npx cap open ios`, escolha sua conta em *Signing & Capabilities* e rode
  no iPhone ligado no cabo. O app vale 7 dias; depois é só rodar de novo.
- **SideStore / AltStore** (código aberto, Apple ID grátis): instalam um `.ipa` e renovam
  a assinatura a cada 7 dias (no máximo 3 apps). Serve para alguns testadores, mas é
  trabalhoso demais para clientes.

**TestFlight** (convite por link, até 10 mil testadores) e App Store exigem a conta de
desenvolvedor (US$ 99 por ano). O projeto iOS já compila no CI, então quando a conta
existir falta só configurar a assinatura.
