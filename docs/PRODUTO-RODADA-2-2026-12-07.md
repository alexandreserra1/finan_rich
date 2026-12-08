# Produto e interface, rodada 2 (7 dez 2026)

Só apresentação: JS das telas (`dashboard.js`, `transactions.js`) e `app.css`. Nenhuma regra financeira, nenhum
valor e nenhum indicador mudou de significado. Nada de Go, consultor, RAG, corpus ou arquivos cobertos pelos hashes.

## O que mudou (celular, até 720 px)
- **Início**: Entradas e Saídas lado a lado; cartão "Estimativa de orçamento" sem estimativa fica compacto (a nota
  genérica só aparece quando existe estimativa, pois o motivo já explica); "Como calculamos" vira uma linha de 44 px;
  dos achados, só o primeiro fica à vista e o botão "Ver mais N achados" mostra o resto (nada foi removido).
- **Movimentos**: só a busca fica à vista; Tipo, Categoria, valores e "Todo histórico" ficam em "Mais filtros"
  (abre sozinho se houver filtro ativo). Filtros ativos viram chips; tocar no chip tira aquele filtro.
  No computador nada muda (filtros sempre à mostra).
- **Contas e Metas**: o cartão ilustrativo, a arte das metas e os estados vazios ficam menores; os dados vêm antes.

## Medido (dados fictícios, 390 px, claro e escuro; antes → depois)
| Tela | Altura |
|---|---|
| Início | 3898 → 3008 px (−23%) |
| Movimentos | 1575 → 1435 px |
| Contas | 3174 → 3071 px |
| Metas | 1826 → 1752 px |

Sem rolagem horizontal, 0 falhas de contraste. Toda informação financeira continua alcançável: o que sumiu da
primeira tela está atrás de um botão ou de um toque, nunca removido.

## Não verificado / limites
- iPhone real, APK no emulador e WebKit local (o CI cobre WebKit no PR).
- "Mais filtros" decide aberto/fechado pela largura na hora de desenhar; girar o aparelho com a tela aberta não reabre.
- Contas: os cartões de conta continuam altos (~270 px cada); proposta para depois.
- Conferido depois de juntar com o #100 (rodada 1): conflito só no fim de `app.css`, resolvido mantendo os dois blocos. Altura do Início no celular combinado: 3190 px (3008 sem a rodada 1, que aumentou os alvos de toque para ~44 px).
