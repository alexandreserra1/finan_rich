# Auditoria visual: celular e computador (07/12/2026)

Primeira rodada da frente de produto e interface. Olhei as 11 telas principais com dados
fictícios, em 390 px (celular) e 1440 px (computador), nos temas claro e escuro (44
capturas). Medi contraste, tamanho de texto e tamanho dos alvos de toque em cada tela.
Nada aqui mexe em `.go`, regras financeiras, consultor, laboratório de IA ou corpus.

## O que já estava bom

- Identidade clara e igual nos dois temas; títulos e cartões consistentes.
- Contraste: 0 falhas nas 44 telas pelo medidor (limite WCAG AA). Limite do medidor: não
  avalia fundos com degradê ou imagem nem cores montadas com `color-mix`.
- Nenhuma tela passou da largura do celular (sem rolagem horizontal).

## O que corrigi nesta rodada (só CSS, `internal/web/static/app.css`)

| Problema medido | Antes | Depois |
|---|---|---|
| Textos funcionais com menos de 12 px (datas, rótulos pequenos, "VENCIMENTO") | 41 trechos, 15 abaixo de 11 px | 13 trechos, o menor com 10,6 px (código) |
| Alvos de toque no celular com menos de 32 px de altura | 39 | 2 (só caixas de seleção) |
| Links e botões de texto com 18 a 21 px de altura ("Perguntar para Otávio", "Ver todos", "Como calculamos") | 18 a 21 px | cerca de 44 px |

Sobraram 11 px em rótulos decorativos em caixa alta e nos números de passo, e 10,6 px em dois
trechos de código. Não mexi nos textos de 8 a 9 px da ilustração do cartão e da landing. O botão de
apagar passou de 30 para 36 px (não passei de 36 para não aproximar "editar" de "apagar").

Duas regressões minhas apareceram nas capturas e foram corrigidas antes de fechar: o espaço
antes do ícone ↗ sumiu quando o link virou `inline-flex`, e o valor da linha "Próximos 7
dias" saiu da borda direita. O logotipo foi conferido igual ao anterior.

## O que encontrei e não mexi (ordem de prioridade)

1. **Início longo no celular (cerca de 3.900 px, 9 seções).** O cartão "Estimativa de
   orçamento" ocupa uma tela inteira para dizer "sem estimativa". A resposta "Vai dar até o
   próximo salário?" fica abaixo dele. Os achados ficam em cartão dentro de cartão. Precisa
   de decisão de produto: o que sobe, o que vira linha única.
2. **Movimentos no celular:** os filtros ocupam metade da primeira tela antes da lista.
   Esconder atrás de um botão "Filtrar" exige mexer em `transactions.js` e nos testes.
3. **Contas e Metas:** ilustração grande por item (cerca de 230 px e 110 px no celular).
   Reduzir no celular dá mais itens por tela.
4. **Análise:** o primeiro cartão ("Referência de orçamento por dia: Indisponível") repete o
   aviso do Início.
5. **Ruído no console:** toda abertura faz `POST /api/openfinance` e recebe 400 quando o
   Open Finance não está configurado, e repete a cada 20 minutos. Corrigir é no Go
   (`internal/web/openfinance.go`): responder "não configurado" sem erro. Fica de fora porque
   `.go` entra no contexto do corpus; combinar com o Codex.
6. **Landing (`.lp-*`):** vários textos de 10 a 11 px. Não mexi.
7. **Valores negativos em dois formatos:** `-R$ 2.199,85` (patrimônio) e `− R$ 482,30`
   (listas). Vem do formatador em Go; baixa prioridade.
8. **Fontes do RAG:** planejamento. Quando o consultor citar fonte, o cartão de resposta
   precisa de um lugar para "Fonte: nome, data de validade, link". Ainda não existe.

## Evidências e limites

- Capturas antes e depois, medidas e o script: `.artifacts/auditoria-visual/` na worktree
  `claude-ux` (fora do Git). Dados fictícios, banco novo.
- `node scripts/engineering.mjs check affected` aprovou (`make test` e `make e2e` no Chromium).
- Não verificado: WebKit local, iPhone real e APK no emulador; só a CI cobre o WebKit.
  Não revisei a landing nem o fluxo de login. As capturas são de página inteira, então a barra
  de baixo aparece sobre o conteúdo; não representam a rolagem real.
