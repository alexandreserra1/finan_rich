## Copiar resposta

Copia `m.content`, o texto que a IA mandou, e não o HTML desenhado. Usa
`navigator.clipboard.writeText`. Sem essa API, o botão não aparece. Isso acontece em página sem
contexto seguro, por exemplo o computador aberto pelo IP da rede de casa em http.
`document.execCommand("copy")` está obsoleto e não entra. O botão vira "Copiado" por alguns
segundos e o leitor de tela ouve o aviso pela região de status da primeira rodada.

## Parar a geração

| Caminho | Cancelamento | O que fica gravado |
|---|---|---|
| Navegador do computador (`/api/chat`) | `AbortController` no `fetch`. O servidor usa `r.Context()`. A chamada à IA (Ollama ou nuvem) é cancelada junto, e `answerOrFallback` devolve o erro de cancelamento sem cair na resposta do app | Nada: `AppendChatTurn` só roda no fim |
| App pareado ao computador (`/api/chat`) | Não funciona: o `CapacitorHttp` troca o `fetch` por HTTP nativo e ignora o `signal` | A resposta chega inteira e o servidor grava |
| Nuvem direto do celular (`window.finanAdvisor.ask`, Wasm) | Não existe sinal de cancelamento no contrato | A conversa é gravada pelo JS (`cloud.saveChat`) |

Por isso, só no navegador do computador o "Parar":

1. troca o botão de enviar por "Parar" enquanto responde;
2. cancela a requisição;
3. mostra o texto parcial com a nota "Interrompida. Não fica no histórico.";
4. devolve a pergunta para a caixa.

Esse texto parcial não entra em `chat.history` e some ao reabrir. A tela fica igual ao que o
servidor guardou.

"Enviar" e "Parar" ocupam o mesmo lugar. O segundo clique em menos de 500 ms, sem digitação no
meio, é ignorado, e a fileira de sugestões guarda o espaço enquanto a IA escreve. Sem isso, o
clique duplo em "Parar" caía numa sugestão que reaparecia e enviava outra pergunta.

Limite: se o cancelamento chegar depois que a IA terminou e antes de o fim da resposta chegar à
tela (milissegundos), o servidor já gravou. Ao recarregar, a resposta aparece no histórico.
Fechar essa janela exige mudança no servidor (Codex).

**Proposta para a nuvem (contrato do Wasm, do Codex):** `finanAdvisor.ask(req, onText, signal)`
ou uma função `finanAdvisor.cancel(id)`. No Go, o `fetch` do Wasm usa um `context` cancelável.
O JS não grava a pergunta interrompida. Até lá, o botão não aparece nesse caminho.

## Falta de IA: local ou nuvem

O cabeçalho e a nota da resposta do app passam a dizer "a IA deste computador" ou "a IA na
nuvem", com base em `chat.aiLocal` e `chat.cloud`, que já vêm do servidor e da configuração.

O motivo continua vindo do Go (`llm.Friendly`). Com o Ollama local parado no meio da conversa,
hoje ele diz "não deu para falar com a IA: confira a internet", o que está errado para IA
local. A correção é no Go: passar a saber se a IA é local. Ela fica como pedido ao Codex, sem
reescrever a frase no JS.

## Direção futura: respostas com dados estruturados (só avaliação)

Hoje a resposta chega por eventos SSE ou pelo Wasm:

- `numbers`: markdown pronto, feito pelo Go;
- `text`: prosa da IA;
- `proposal`: ação com confirmação;
- `app`: resposta sem IA.

A interface não deve tirar números do texto da IA. Para valores, indicadores e fontes, o
caminho é o Go mandar um campo tipado, desenhado com os componentes que já existem:

```
facts: { v: 1, items: [
  { kind: "valor", rotulo, centavos, periodo },
  { kind: "indicador", rotulo, valor_bp, referencia },
  { kind: "tabela", colunas, linhas },
  { kind: "fonte", id, titulo, url, vigencia }
] }
```

Regras para a interface:

- Dinheiro chega em centavos (`int64`) e é formatado pelo mesmo formatador do app.
- Item com `kind` desconhecido é ignorado.
- Sem `facts`, a tela fica como hoje.
- `fonte` só aparece quando vier da recuperação de conhecimento real, com URL `https` conferida
  no Go. Nunca fonte inventada pela IA.
- Fica recolhido como o cartão "Os números do app", acima da prosa.

**Dependências do Codex:**

- o campo no `advisor.Reply` e no evento SSE;
- o mesmo campo no Wasm do celular;
- onde guardar no histórico (hoje só `numbers` como texto).

Nenhuma dessas partes é implementada nesta mudança.
