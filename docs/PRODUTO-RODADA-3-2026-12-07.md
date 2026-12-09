# Produto e interface, rodada 3 (7 dez 2026): parte 1

Só apresentação (`accounts` via CSS, `welcome.js`, `transactions.js`, `app.css`). Nada de Go, regras financeiras,
consultor, RAG, corpus ou arquivos cobertos pelos hashes. Fica local até haver autorização para publicar.

## Referências realmente consultadas
Abertas por navegador automatizado (Playwright), no celular (390 px) e no computador (1440 px), com captura:
Copilot Money, Monarch Money, Nubank, Linear, Transitions, React Bits, Awwwards, One Page Love, Mobbin e Apple HIG.
**Não consegui acessar** Revolut e Cleo (bloqueio 403 "Um momento…"): não entram como consultadas.
Vi com atenção Copilot, Nubank, Monarch, Linear e Transitions (as outras só carregaram, sem análise detalhada).

## Padrões adotados (adaptados, nada copiado, sem biblioteca nova)
- Copilot e Monarch: um título, uma ação principal e a interface real do produto à vista → no primeiro uso do Rich,
  "Começar agora" passa a ser a única ação em destaque; as outras ficam discretas.
- Nubank: pedir uma coisa de cada vez e revelar o resto depois → "Mais filtros" e "Ver mais achados" (rodada 2).
- Linear: tokens de movimento e espaçamento consistentes → o Rich já tem tokens (`--motion-*`) e
  `prefers-reduced-motion`; nada a mudar. Animação só onde ajuda.
- Cartões de conta (Revolut/Nubank como padrão geral de lista, sem ter aberto o Revolut): saldo à direita, nome e tipo
  à esquerda, uma linha por conta.

## O que mudou (celular)
- **Contas**: conta comum vira uma linha (ícone, nome e tipo, saldo); cartão ilustrado vira uma faixa baixa e a fatura,
  o vencimento e o valor em aberto vêm logo abaixo. Contas 3135 → 2755 px (320 px) e 3071 → ~2590 px (390 px).
- **Primeiro uso**: "Começar agora" primeiro e em amarelo cheio; "Importar" e "Registrar" com contorno; lista de passos
  mais compacta.
- **Valores grandes**: nos cartões de resumo, número enorme quebra de linha em vez de gerar rolagem lateral (achado no
  teste de estresse: R$ 9.876.545.104,18 e nome de conta com 70 caracteres, em 320 e 390 px; Movimentos e Metas tinham
  +31 px e +14 px de rolagem lateral).
- **Consistência**: o chip de filtro ativo reaproveita `.pill` em vez de criar classe nova.

## Achados sem mudança
- **Componentes parecidos com implementações divergentes** (candidatos a unificar, não unifiquei: risco visual alto
  para ganho pequeno): `.pill`, `.chip` (cartão escuro), `.tag` (definida 3 vezes em pontos diferentes do CSS),
  `.goal-chip`, `.mini-chip`, `.badge`, `.plan-badge`. Proposta: uma família única `.pill`/`.tag` com variantes de cor.
- **Onboarding**: o guia tem 4 passos (salário, divisão, dívida, meta). Não cadastra **conta** (saldo inicial) nem
  **despesas** fixas. Proposta para decisão: passos "Sua conta" e "Gastos fixos". Muda o fluxo e os testes (`budget.test`
  conta "Passo 4 de 4"), por isso não fiz sem autorização.
- **Landing e login**: capturas em 390 e 1440 px, claro e escuro, sem rolagem lateral; contraste já é medido pelo
  `site.test.mjs` (passa). A landing no celular tem ~13.700 px. No ambiente de teste o botão do Google fica oculto
  (sem credenciais): o login real com Google **não foi exercitado**.
- **Microinterações**: já há tokens, redução de movimento e feedback de toque; carregamento é só texto simples ("Baixando seus dados…").
  Possível melhoria futura: esqueleto de carregamento.

## Não verificado
iPhone real, APK no emulador e login real do Google. A landing foi percorrida inteira em 390, 768 e 1440 px, claro e
escuro (fatias de tela), mas olhei as imagens só do celular claro (7 fatias), do desktop claro (topo) e do celular
escuro (uma fatia); nos demais, o script mediu rolagem lateral (nenhuma) e erros de JavaScript (nenhum).

## Auditoria da landing (8 dez 2026)

Sem alteração de código. Proposta clara, identidade do Rich (cobalto, papel quente, amarelo, Manrope e DM Sans)
consistente com o app, avisos honestos ("exemplo", "visual ilustrativo", retratos gerados por IA, "a Rich não é banco"),
comparativo de confiança e botões de ação no topo, no meio e no fim. Alturas: 13.826 px (390), 13.054 (768), 8.762 (1440).

Para decisão do Alexandre (não mexi, porque envolve promessa pública):
- **Privacidade da IA.** A landing diz "Nenhum servidor da Rich guarda seus lançamentos" e "a IA pode rodar no seu
  computador ou com uma chave grátis sua". A página de privacidade explica que a "Rich grátis" já vem ligada: a
  pergunta passa por um intermediário na Vercel até o Groq, nos EUA, sem ser guardada. Resolvido no PR #102
  (separado desta rodada): FAQ "A IA vê os meus dados?" e página de privacidade conferidas contra o código.
- **Time no celular.** Os três retratos ocupam ~1.900 px. Um carrossel com rolagem lateral cortaria ~1.200 px, ao
  custo de esconder dois personagens; só vale se a conversão pedir.

## Tags de status (8 dez 2026)
"parece já lançado" (Importar) e "quitada" (Dívidas) usavam regras mortas (`--c` sem uso) e saíam com o estilo neutro.
Agora têm fundo e texto próprios, dos tokens de aviso e de positivo. A tag continua dizendo o significado por texto,
não só pela cor. Contraste medido no navegador (texto de 11 px, mínimo 4,5:1): claro de 4,97 a 6,02; escuro de 6,38
a 8,53. Ainda existem três definições de `.tag` no CSS; só as cores de status foram corrigidas.

## Validação do guia de seis passos
`e2e/budget.test.mjs` cobre: pular tudo, duplo clique (sem conta duplicada), saldo em centavos, rendas com a pergunta
"já está no saldo?", voltar e avançar, gasto fixo, divisão, dívida, meta, meses de início das recorrências,
recorrência com vencimento hoje (gera o lançamento de hoje), vencimento futuro (só cadastrada), conta adicionada sem
rede, usuário existente (não vê o guia de novo; reabrir não cria conta repetida) e os seis passos em 320 e 390 px.
Fica de fora: recorrência nos dias 29 a 31 em meses curtos (regra em Go, não alterada) e aparelho real.
