# Critérios de qualidade visual

Preserve a identidade existente: cobalto, papel quente, amarelo, fontes locais Manrope e
DM Sans, tokens em app.css e padrões de movimento já implementados. Não instale React,
outro design system ou biblioteca de efeitos para cumprir esta revisão.

Para cada tela alterada, abra o site local com dados fictícios, nos tamanhos 390, 768,
1440 e 1920 pixels. Examine temas claro e escuro quando a tela os suporta. Registre:

- Hierarquia clara, valores legíveis, alinhamento e espaço entre texto, cartão e ações.
- Ausência de overflow, corte, sobreposição e saltos de layout.
- Navegação, formulários, menus, modal e estados vazio, erro, carregando e sucesso.
- Teclado, foco visível, labels, contraste, área de toque e movimento reduzido.
- Console, requests com falha e persistência após navegação ou recarga.
- Peso e tempo de carregamento medidos quando houver mudança relevante; não invente LCP,
  CLS, INP ou cobertura de acessibilidade com base apenas em screenshots.

O E2E existente `site.test.mjs` exercita abas da demonstração, contraste, separação da
legenda do cartão e capturas nas quatro larguras e dois temas. Os demais E2E verificam
o app por dentro. A prova MCP abre a landing real, captura DOM, rede e console e verifica
overflow; ela não substitui todos esses fluxos.

O `a11y.test.mjs` passa por todas as telas do programa do computador (instalação vazia e com
dados de teste, com as janelas de criar abertas e uma conversa no Consultor), nos temas claro e
escuro, em 1100 e 390 pixels, e confere: contraste de todo texto visível (4,5 para 1; 3 para 1 no
texto grande; sobre degradê linear vale o ponto mais claro), inclusive o texto de exemplo dos
campos; estados ARIA (`aria-checked`, `aria-pressed`, `aria-expanded`, `aria-selected`) nunca
vazios, porque o `html` do app apaga o `false` e "" vale como "sem estado"; nome para botões,
links e campos; nenhuma rolagem para o lado. No computador, e só no Chromium (no Safari o Tab não
para em links e botões sem um ajuste do usuário), ele também anda pela tela com Tab: cada parada
precisa ter tamanho visível (um botão só para leitor de tela, com 1 px, deixaria o teclado parado
num lugar invisível) e o foco precisa aparecer. Onde não há o anel padrão, ou um elemento em volta
com `overflow` pode cortá-lo (o bloco "Entradas e Saídas" do Painel cortava), ele compara os
pixels com e sem foco e exige uma mudança que se veja (40 pixels ou mais, com diferença de cor
de 30 ou mais em 765). Quando uma sincronização traz dados, o app refaz a tela e o foco se perde
(isso derrubou o CI em 30/11/2026, na busca de Lançamentos, com a mensagem "não aparece nada
quando o foco chega…" seguida de "o teclado perdeu o lugar…"): a caminhada percebe que o controle
em foco saiu do documento, recarrega a rota e recomeça, até 3 vezes, e a linha do teste diz
"recomeçou Nx". Antes de andar, ela espera a sincronização de abertura da tela terminar (é a que
mais refaz a tela, e caía justo na primeira parada de Lançamentos em máquina lenta), para o
recomeço ser exceção. Se a tela continuar sendo refeita nas 3, isso é problema do app e é relatado. Um
autoteste força o redesenho no meio da caminhada de Lançamentos e exige exatamente 1 recomeço.
A volta do Tab ao começo se detecta pela identidade do controle (uma marca no elemento na primeira
passagem), não por "caminho, texto e posição": a lista de caixas iguais de Dívidas ficava no mesmo
lugar da tela depois da rolagem, a caminhada achava que o 4º era repetição e parava em 27 paradas
sem avisar, escondendo o deslizante sem anel de foco até o pixel mudar, em 01/12/2026. Chegar a 250
paradas sem sair da página nem voltar ao começo é relatado como teclado preso, não como fim.
Não cobre tamanho da área de toque nem leitor de tela de verdade. Texto sobre foto ou sobre
degradê que não seja linear fica fora da medição e aparece na contagem de cada tela.

A medição de contraste, ARIA, nomes e rolagem mora em `e2e/a11y-audit.mjs`, e o `site.test.mjs` a
aplica também à landing, em seis larguras e nos dois temas. Detalhes que evitam falso alarme: o
fundo de cada texto é calculado em cinco pontos da parte que aparece, contando só quem cobre aquele
ponto (o mês embaixo de uma barra do gráfico não está sobre a barra), o fundo de quem rola vale
para o que passa pela janela dele, e texto que entra e sai pelas pontas da faixa azul só conta na
parte visível. Os `<details>` fechados são abertos durante a medição e fechados de volta, para o
texto de dentro (o calendário das dívidas, a lista de bancos) também ser conferido. Texto apagado
com `opacity` quase sempre reprova: use uma cor própria que passe em 4,5 para 1.

O hero da landing tem enfeites (entrada em sequência, a planilha de fundo que acende perto do
mouse, a cena em camadas, a faixa azul que corre). Regras: o texto existe e aparece sem eles; com
"menos movimento" nada se anima; no toque a grade fica parada; nenhum texto fica direto sobre a
foto, e o selo "mais vida fora da planilha" leva fundo próprio, com contraste de pelo menos 4,5
para 1. O `site.test.mjs` mede o contraste do selo em todas as larguras e temas e confere os três
modos do hero (mouse, menos movimento, toque).

Ainda não há baselines de pixels aprovados por uma pessoa. Não gere e aprove um snapshot
na mesma tarefa para afirmar ausência de regressão. Primeiro entregue capturas para
aprovação; só então adote comparação de pixels com ambiente, fontes e tolerância fixos.
Avaliação estética subjetiva deve ser relatada com evidência e limitação, não como garantia.
