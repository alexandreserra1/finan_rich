# RAG e banco vetorial no Rich

Texto curto para conversar sobre o assunto. Estado em 07/12/2026. Nada aqui foi decidido.

## Em uma frase

RAG é dar ao modelo, junto com a pergunta, só os trechos de texto que ajudam a responder. Banco vetorial é um jeito de achar esses trechos pelo sentido, e não pelas palavras.

## As três peças

| Peça | O que faz | Exemplo |
|---|---|---|
| Busca | Escolhe quais trechos entram na conversa | "dívida" puxa o texto sobre dívidas |
| Embedding | Transforma um texto em uma lista de números que representa o sentido | "estou devendo" e "tenho dívida" ficam perto |
| Banco vetorial | Guarda esses números e acha os mais próximos da pergunta | Acha o texto certo mesmo sem palavra em comum |

RAG é o desenho completo: buscar, colar os trechos no pedido e deixar o modelo responder com eles. O banco vetorial é só uma das formas de fazer a busca.

## O que o Rich faz hoje

O Rich já faz um RAG simples, sem banco vetorial. Em `internal/advisor/knowledge.go` há 9 temas (dívidas, reserva, investir, cartão, golpes e outros), com cerca de 9,5 KB no total. Cada tema tem uma lista de palavras. A pergunta é comparada com essas palavras e entram no máximo 2 temas. Sem nenhuma palavra, vai o tema "prioridades".

Pontos bons: é rápido, funciona offline, roda igual no computador e no celular, e é fácil de testar e de explicar. Ponto fraco: se a pessoa escreve de um jeito que a lista não prevê ("tô no vermelho"), o tema certo não entra.

Duas coisas ficam fora de qualquer RAG, de propósito:

- **Os números da pessoa** (saldo, parcelas, gastos) vêm das ferramentas em Go, que calculam exato. Buscar dinheiro por semelhança de sentido daria resposta aproximada, e dinheiro não pode ser aproximado.
- **Taxas que mudam** (Selic, CDI, inflação) não entram nos textos, para a IA não inventar número velho.

## Quando um banco vetorial ajudaria

- Quando a base de conhecimento crescer bastante (estimativa nossa, não medida: dezenas de temas em vez de 9), de modo que não dê para escolher por lista de palavras.
- Quando houver textos oficiais para citar (Banco Central, Receita) e a pergunta vier em palavras bem diferentes das do texto.
- Quando medirmos que o tema certo falha em muitas perguntas reais.

Hoje nenhum dos três acontece. Mandar todos os 9 temas de uma vez caberia, mas ocuparia cerca de um terço da janela de 8192 tokens e daria ao modelo pequeno muito texto sem relação com a pergunta.

## O que custa

- **Modelo de embeddings:** é um segundo modelo, local, para rodar na máquina da pessoa. No celular pesa em memória e bateria. A licença precisa ser aberta (regra da casa).
- **Offline-first:** o índice teria de ser gerado antes e viajar junto com o app, atualizado a cada versão.
- **Privacidade:** o índice só pode ter texto público do conhecimento. Perguntas e dados da pessoa não vão para um serviço externo para virar números.
- **Segurança:** texto recuperado vira parte do pedido. Se vier de fonte não confiável, é caminho para injeção de instruções. Hoje o texto é nosso e fixo.
- **Teste:** busca por semelhança não é exata, então o teste passa a medir "acertou o tema em quantos por cento", não "sim ou não".

## Caminho em degraus

1. **Hoje:** lista de palavras. Medir antes de mexer: separar perguntas em que o tema errado entrou ou nenhum entrou.
2. **Melhorar a lista:** mais sinônimos e gírias, pontuação por quantidade de palavras em vez de "primeira que bater". Barato, sem dependência nova.
3. **Busca por texto em Go (BM25 ou parecido):** ranqueia os trechos sem modelo e sem banco. Roda no computador, no navegador e no celular, porque é código Go.
4. **Embeddings e vetores:** só se os degraus 2 e 3 não bastarem e a base tiver crescido. Aí valem uma biblioteca simples de busca em memória (a base é pequena, não precisa de servidor) e um modelo local de embeddings com licença aberta.

## Recomendação

Não adicionar banco vetorial agora. O maior risco da IA no Rich hoje é o modelo usar mal as ferramentas e errar conta, e isso um RAG não resolve. Primeiro medir quantas perguntas pegam o tema errado; se for pouco, ficar no degrau 1 ou 2.

A comparação formal está prevista na especificação do laboratório (`openspec/changes/specialized-financial-ai`, tarefa 5.4): base contra base com RAG, em casos reservados, antes de afirmar qualquer ganho. RAG ainda não está implementado no sentido novo; o que existe é a lista de palavras.

## Perguntas para a conversa

1. Queremos que o consultor cite fonte (por exemplo, o link do Banco Central) nas respostas? Isso pesa a favor de RAG com textos oficiais.
2. Vamos ter muito mais temas (impostos, aposentadoria, MEI)? Isso decide se a lista de palavras ainda aguenta.
3. A busca deve funcionar no celular sem internet? Se sim, o índice e o modelo de embeddings precisam caber no aparelho.
4. Medimos primeiro quantas perguntas pegam o tema errado antes de investir?
