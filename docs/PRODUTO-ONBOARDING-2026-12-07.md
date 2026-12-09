# Onboarding em seis passos (7 dez 2026)

Mudança só de telas (`welcome.js`, `app.css`, testes e2e). Nenhuma regra financeira em Go foi
alterada: cada passo grava com o mesmo `ctx.save` das outras telas, que valida pelas regras em
Go.

## Sequência

1. **Sua conta**: nome, tipo (corrente, poupança ou carteira) e saldo de hoje. Cartão fica em
   Contas, porque tem fechamento e vencimento.
2. **Sua renda**: descrição, valor, dia e conta de recebimento (`accountId` das recorrências,
   do PR #95). Mais de uma fonte (CLT, PJ, outras datas) entra uma de cada vez, em "Adicionar outra
   renda".
3. **Gastos fixos**: descrição, valor, vencimento, categoria e conta. Nada é cadastrado sem a
   pessoa pedir.
4. **Orçamento**: a divisão do salário que já existia (50/30/20).
5. **Dívidas** e 6. **Objetivos**: como eram.

Ao terminar, a pessoa vai para o Painel com um aviso que conta o que ficou montado ("Pronto!
Seu painel está montado: 1 conta, 2 rendas, 1 gasto fixo, 1 meta.").

## Decisões

- **Tudo opcional.** Cada passo tem "Pular este passo" e "Pular tudo"; quem pula tudo não
  cadastra nada. O guia só abre sozinho para quem não tem lançamento, recorrência nem a
  preferência `primeiro-uso`, então quem já usa o app não vê o guia de novo.
- **Sem duplicar.** Cada formulário recebe um ID por desenho da tela; clique duplo, reenvio ou
  recarregar gravam o mesmo registro. O botão fica desligado enquanto grava. Ao voltar a um passo,
  o que já existe aparece numa lista, com "Continuar" em destaque e o formulário recolhido em
  "Adicionar outro".
- **Sem contar duas vezes.** A recorrência gera o lançamento do mês de `start` para as datas
  até hoje. Se o dia de pagamento (ou vencimento) já passou neste mês e há conta escolhida, o guia
  pergunta se o valor "já está no saldo". Se sim, `start` vira o mês seguinte (campo que já
  existia); se não, o lançamento deste mês é gerado agora. Dia que ainda vai chegar não pergunta
  nada. Isso usa só o comportamento atual de `RecurringDue`; não há regra nova.
- **Previsão não é pagamento.** O texto diz que o app "lança no dia". Uma recorrência vencida
  vira lançamento real pelo gerador de sempre; o guia não marca nada como pago por conta própria.
- **Foco.** Ao abrir um passo, o foco vai para o título (`tabindex="-1"`, sem anel), como pede a
  navegação por teclado e leitor de tela. No celular, a barra de progresso e o "Passo N de 6"
  substituem o rótulo do passo, que quebrava em uma coluna estreita.
- **Linguagem.** Perguntas curtas e diretas ("Onde fica o seu dinheiro?", "Quanto entra por
  mês?", "O que você paga todo mês?"), com a explicação do saldo inicial ao lado do campo.
- **Categoria padrão** do gasto fixo: as essenciais vêm primeiro (onde moram aluguel e contas).

## Referências usadas para esta etapa

Mantidas as da rodada 3 (veja `PRODUTO-RODADA-3-2026-12-07.md`): da pesquisa anterior, o
princípio de "uma pergunta clara por tela" e a barra de progresso discreta (Copilot Money,
Nubank, Linear) e a linguagem humana (Nubank). Cleo e Revolut não abriram (403) e não foram
consultadas. Esta etapa não repetiu a pesquisa.

## Testes

`e2e/budget.test.mjs` e `e2e/app.test.mjs` foram adaptados para o guia de 6 passos (a evolução é
legítima: antes o passo 1 era o salário). Casos novos: pular tudo; conta com clique duplo e
recarregar; conta existente ao reabrir o guia; duas fontes de renda; renda e gasto fixo ligados
à conta; `start` no mês seguinte quando o valor já está no saldo e no mês atual quando não está;
sem lançamento extra do que já está no saldo; voltar e avançar; foco no título; sem conexão; sem
rolagem lateral em 320 e 390 px em todos os passos.

Visual: 80 capturas dos passos 0 a 6 em 320, 390, 768, 1440 e 1920 px, tema claro e escuro, com
nome de conta de 70 caracteres e saldo de R$ 9,8 bilhões no 320 px: sem rolagem lateral e sem
erro de JavaScript (o script mede a rolagem em todas; olhei a imagem de uma amostra: 390 claro, 320 escuro e 1440 claro).

## Limites

- Recorrência de dia 29 a 31 em meses curtos segue a regra de `Month.Day` em Go (não testada aqui).
- Cartão de crédito, transferências e fatura não entram no guia (ficam em Contas).
- Em um mesmo mês, trocar a resposta de "já está no saldo" depois de salvar exige editar a
  recorrência em Lançamentos > Recorrências.
- Não validado em iPhone real, no APK em emulador nem com o login real do Google.

## Revisão complementar (8 dez 2026)

Pedida pelo Alexandre depois de revisar o PR #103; o Codex revisou o mesmo PR de forma independente e chegou ao mesmo
defeito principal.

**Defeito encontrado e corrigido (interação, sem mudar regra em Go).** O guia decidia se perguntava "já está no saldo?"
comparando o dia digitado com o dia de hoje. O motor em Go limita os dias 29, 30 e 31 ao último dia de meses curtos
(`Month.Day`). Em 30/04, 28/02 (ano comum) e 29/02 (bissexto), com o dia 31 (ou 29 e 30), o guia não perguntava, a
recorrência começava neste mês e o motor lançava a entrada no último dia: um salário já contado no saldo inicial
entrava de novo. Agora o guia pergunta ao próprio motor (`finance.recurringDue`, Wasm) se a recorrência já geraria o
lançamento hoje; não há cópia da regra em JavaScript. O `budget.test.mjs` antigo passava apesar do defeito.

**Outras mudanças só de interação.**
- Passos 5 (dívidas) e 6 (objetivos) mostram o que já foi salvo, com "Continuar" e "Terminar". Antes, voltar mostrava o
  formulário vazio e convidava a cadastrar de novo.
- Repetição exata é barrada com aviso: mesma conta, dívida ou meta (nome sem diferenciar maiúsculas) e mesma renda ou
  gasto fixo (nome, valor, dia e tipo). Mesmo nome com valor diferente continua valendo. O reenvio do mesmo formulário
  (mesmo id) segue sendo gravação do mesmo registro.
- O texto das opções diz o efeito: "Já está no saldo" não entra nos totais deste mês; "Ainda não está, ou ainda não
  paguei" lança agora, no dia do vencimento.

**Efeito medido nos indicadores (para decisão, não alterei o domínio).** Com o salário marcado "já está no saldo", o
Início mostra Entradas do mês R$ 0,00 e, sem renda registrada no mês, recusa a estimativa de orçamento (o aviso
"Falta renda registrada neste mês" aparece). O saldo da conta fica certo (sem contar duas vezes). Com "ainda não está"
as entradas e o saldo entram juntos. Despesa vencida e ainda não paga, ao ser lançada, vira um lançamento realizado no
dia do vencimento: o app não tem estado "a pagar". Se o produto quiser prever, vencer e pagar como estados, é decisão
de domínio (Go), encaminhada ao Codex.

**Cobertura nova (`e2e/onboarding.test.mjs`, 47 asserções, Chromium).** Calendário com data fixa: 30/04, 29/04, 28/02
comum (dias 29, 30 e 31), 29/02 e 28/02 bissextos, 31/01 e um mês comum; escolha "sim" e "não" no fim do mês curto; saldo
e entradas do mês nos dois casos; despesa vencida e não paga; voltar em dívida e meta; repetição barrada; falha ao
gravar (a dívida e a conclusão do guia) com nova tentativa sem duplicar; recarregar no meio do passo; abrir o app com só
a conta salva; e dois aparelhos sincronizando. Contra o `welcome.js` anterior, os casos de mês curto falham.

**Limites.** Sincronização entre dois aparelhos que cadastram a mesma coisa ao mesmo tempo e offline cria dois
registros (ids diferentes): a guarda de repetição só enxerga o que já chegou. WebKit só nos testes antigos; o novo roda
no Chromium. Aparelho real e APK continuam sem verificação.
