// Consultor: leitura das respostas, retorno durante a geração e acessibilidade.
// IA falsa no formato do Ollama, respondendo aos poucos; dados fictícios.
// Uso: FINANRICH_BIN=../dist/finanrich node consultor.test.mjs  (BROWSER=webkit para o Safari)
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { serve } from "./server.mjs";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const OFF = Number(process.env.PORT_OFFSET || 0);
const PORT = 18640 + OFF, AI = 18650 + OFF, B = `http://127.0.0.1:${PORT}`;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? "OK   " : "FALHA"} ${msg}`); if (!cond) failures++; };

const LONG = `Resumo: **você gastou R$ 4.812,35** em novembro.

## Onde o dinheiro foi

| Categoria | Valor | Parte do total | Mês anterior |
|---|---|---|---|
| Moradia | R$ 1.950,00 | 40,5% | R$ 1.950,00 |
| Transporte | R$ 515,27 | 10,7% | R$ 530,40 |

1. **Delivery subiu.** Um teto semanal de R$ 120,00 devolve uns R$ 160,00 por mês.

> Se quiser, posso montar um plano para a reserva.`;

// Conteúdo hostil vindo da IA: precisa sair como texto, também pela metade (streaming).
const HOSTILE = `**<img src=x onerror="window.pwned=1">** R$ 1,00<script>window.pwned=1</script>
> <b onmouseover="window.pwned=1">citação</b>
| <i>a</i> | R$ 2<svg onload="window.pwned=1"> |
|---|---|
| x | y |`;

// Responde em pedaços; "devagar" demora mais entre eles; "falha" devolve erro do provedor.
let aborted = 0; // respostas que o app cancelou no meio (o "Parar" chega até a IA)
const ai = createServer((req, res) => {
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen3.5:9b" }, { name: "gpt-oss:20b-cloud" }] }));
  if (req.url !== "/api/chat") return res.writeHead(404).end();
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const q = JSON.parse(body).messages.findLast((m) => m.role === "user").content.split("</dados_financeiros>").at(-1);
    if (/falha/i.test(q)) return res.writeHead(500).end(JSON.stringify({ error: "modelo sem memória" }));
    const text = /longa/i.test(q) ? LONG : /hostil/i.test(q) ? HOSTILE : "Você gastou **R$ 1.104,90** com mercado.";
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    res.on("close", () => { if (!res.writableEnded) aborted++; });
    for (const piece of text.match(/[\s\S]{1,5}/g)) {
      if (res.destroyed) return;
      res.write(JSON.stringify({ message: { role: "assistant", content: piece }, done: false }) + "\n");
      await new Promise((r) => setTimeout(r, /devagar/i.test(q) ? 40 : 8));
    }
    res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true }) + "\n");
  });
});
await new Promise((r) => ai.listen(AI, "127.0.0.1", r));

const server = await serve(BIN, ["-data", mkdtempSync(join(tmpdir(), "finan-e2e-consultor-")), "-no-browser", "-addr", `127.0.0.1:${PORT}`], B, {
  env: { ...process.env, FINAN_PASSWORD: "", FINAN_AI_PRESET: "ollama", FINAN_AI_MODEL: "qwen3.5:9b", FINAN_AI_BASE_URL: `http://127.0.0.1:${AI}` } });

const PORT_CLOUD = 18660 + OFF, BC = `http://127.0.0.1:${PORT_CLOUD}`;
const cloudServer = await serve(BIN, ["-data", mkdtempSync(join(tmpdir(), "finan-e2e-consultor-nuvem-")), "-no-browser", "-addr", `127.0.0.1:${PORT_CLOUD}`], BC, {
  env: { ...process.env, FINAN_PASSWORD: "", FINAN_AI_PRESET: "ollama", FINAN_AI_MODEL: "gpt-oss:20b-cloud", FINAN_AI_BASE_URL: `http://127.0.0.1:${AI}` } });

const browser = await (process.env.BROWSER === "webkit" ? webkit : chromium).launch();
const errors = [];
async function open(width) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  watchErrors(page, errors);
  page.setDefaultTimeout(20000);
  await page.goto(`${B}/chat`);
  await page.waitForSelector(".composer textarea");
  return page;
}
// fill + press no próprio campo: a primeira sincronização pode redesenhar a tela no meio, e teclas
// soltas iriam para o corpo da página (a pergunta nem sairia).
const send = async (page, q) => {
  const box = page.locator(".composer textarea");
  await box.fill(q);
  await box.press("Enter");
};
const done = (page) => page.waitForFunction(() => !document.querySelector(".msg.pending"));

try {
  // 1. Celular: a resposta longa enquanto chega e depois de pronta.
  const page = await open(390);
  // Guarda todo texto parcial que aparecer, para conferir que nenhum mostra ** solto.
  await page.evaluate(() => {
    window.partials = [];
    new MutationObserver(() => { const p = document.querySelector(".msg.pending .partial"); if (p) window.partials.push(p.textContent); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await send(page, "Uma análise longa, devagar");
  await page.waitForSelector(".msg.pending .partial strong, .msg.pending .partial p");
  const during = await page.evaluate(() => ({
    busy: document.querySelector(".messages")?.getAttribute("aria-busy"),
    status: document.querySelector("[data-chat-status]")?.textContent || "",
  }));
  ok(during.busy === "true", `a conversa avisa que está ocupada enquanto a resposta chega (aria-busy=${during.busy})`);
  ok(/Otávio está escrevendo/.test(during.status), `o leitor de tela ouve quem está escrevendo ("${during.status}")`);
  await done(page);
  const partials = await page.evaluate(() => window.partials);
  ok(!partials.some((p) => /\|/.test(p)), `linha de tabela pela metade não aparece com os | crus ${JSON.stringify(partials.filter((p) => /\|/.test(p)).slice(0, 1))}`);
  ok(partials.length > 5 && !partials.some((p) => p.includes("**")), `o negrito pela metade não aparece como ** durante a geração (${partials.length} pedaços) ${JSON.stringify(partials.filter((p) => p.includes("**")).slice(0, 2))}`);
  const after = await page.evaluate(() => {
    const last = [...document.querySelectorAll(".msg.assistant")].at(-1);
    // Uma palavra sozinha numa célula não pode quebrar no meio (ex.: "Cat/egor/ia").
    const oneLine = (el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size === 1; };
    const words = [...last.querySelectorAll("th, td")].filter((c) => !/\s/.test(c.textContent.trim()));
    return {
      broken: words.filter((c) => !oneLine(c)).map((c) => c.textContent),
      // Cada "R$ 1.234,56" numa linha só (copiar continua dando o espaço comum). A mensagem fica
      // estreita durante a medida, para que haja quebra perto de todo valor.
      split: (last.style.width = "90px", 0) || [...last.querySelectorAll("p, li")].flatMap((el) => [...el.textContent.matchAll(/R\$ [\d.,]+/g)].map((m) => m[0]))
        .filter((v) => { const w = document.createTreeWalker(last, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const i = n.data.indexOf(v); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + v.length); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1; } } return true; }).concat((last.style.width = "", [])),
      quote: !!last.querySelector("blockquote") && !/^\s*>/m.test(last.innerText),
      busy: document.querySelector(".messages")?.getAttribute("aria-busy"),
      status: document.querySelector("[data-chat-status]")?.textContent || "",
      focus: document.activeElement?.name,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      suggestions: document.querySelector(".suggestions")?.getBoundingClientRect().height ?? 0,
    };
  });
  ok(after.broken.length === 0, `palavras da tabela inteiras ${JSON.stringify(after.broken)}`);
  ok(after.split.length === 0, `R$ fica junto do valor (sem quebra de linha entre eles) ${JSON.stringify(after.split)}`);
  ok(after.quote, "citação (>) vira bloco, sem o sinal solto");
  ok(after.busy !== "true", "a conversa deixa de estar ocupada no fim");
  ok(/Otávio respondeu/.test(after.status), `o leitor de tela ouve que a resposta ficou pronta ("${after.status}")`);
  ok(after.focus === "message", `quem enviou pelo teclado continua na caixa de mensagem (foco em ${after.focus})`);
  ok(after.overflowX <= 0, "sem rolagem lateral em 390 px");
  ok(after.suggestions > 0 && after.suggestions <= 60, `no meio da conversa, as sugestões ocupam uma linha (${Math.round(after.suggestions)} px)`);

  // 2. Falha do provedor: resposta do app, foco de volta na caixa.
  await send(page, "Simula uma falha");
  await done(page);
  const failed = await page.evaluate(() => ({ text: [...document.querySelectorAll(".msg.assistant")].at(-1)?.innerText || "", focus: document.activeElement?.name, status: document.querySelector("[data-chat-status]")?.textContent || "" }));
  ok(/Resposta do app, sem IA/.test(failed.text), "falha da IA vira a resposta do app");
  ok(failed.focus === "message", `depois da falha o foco volta para a caixa (${failed.focus})`);
  ok(/Otávio respondeu/.test(failed.status), `a resposta do app também é anunciada ("${failed.status}")`);

  // 2b. Conteúdo hostil da IA: nenhuma tag dela vira HTML, nem durante a geração.
  await send(page, "Resposta hostil, devagar");
  await done(page);
  const hostile = await page.evaluate(() => {
    const last = [...document.querySelectorAll(".msg.assistant")].at(-1);
    return { pwned: window.pwned, tags: last.querySelectorAll("img:not(.face), script, svg, b, i").length, text: last.innerText.includes("<script>") };
  });
  ok(hostile.pwned === undefined && hostile.tags === 0 && hostile.text, `conteúdo hostil da IA aparece como texto ${JSON.stringify(hostile)}`);
  const chip = await page.evaluate(() => Math.min(...[...document.querySelectorAll(".suggestions button")].map((b) => b.getBoundingClientRect().height)));
  ok(chip >= 44, `sugestões compactas com alvo de toque de 44 px (${Math.round(chip)} px)`);
  await page.close();

  // 2c. Toque: o foco não volta para a caixa (o teclado da tela cobriria a resposta).
  const touchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: process.env.BROWSER !== "webkit" });
  const touch = await touchCtx.newPage();
  watchErrors(touch, errors);
  touch.setDefaultTimeout(20000);
  await touch.goto(`${B}/chat`);
  await touch.waitForSelector(".composer textarea");
  const coarse = await touch.evaluate(() => matchMedia("(pointer: fine)").matches === false);
  await touch.locator(".composer textarea").tap();
  await touch.keyboard.type("Quanto gastei?");
  await touch.keyboard.press("Enter"); // o "enviar" do teclado da tela: a caixa continua com o foco (como no iPhone)
  await done(touch);
  const touchFocus = await touch.evaluate(() => document.activeElement?.name);
  if (coarse) ok(touchFocus !== "message", `no toque, o foco não volta para a caixa (${touchFocus})`);
  else console.log("     (este navegador não emula ponteiro de toque: caso do toque não conferido)");
  await touchCtx.close();

  // 3. Computador: a faixa da caixa de mensagem cobre a conversa inteira e tem a cor do painel.
  const desk = await open(1440);
  await send(desk, "Outra análise longa");
  await done(desk);
  const band = await desk.evaluate(() => {
    const form = document.querySelector(".chat-form").getBoundingClientRect(), msgs = document.querySelector(".messages").getBoundingClientRect();
    const bg = (el) => getComputedStyle(el).backgroundColor;
    return { covers: form.left <= msgs.left + 1 && form.right >= msgs.right - 1, same: bg(document.querySelector(".chat-form")) === bg(document.querySelector(".panel.chat")) };
  });
  ok(band.covers, "a faixa da caixa de mensagem cobre a largura da conversa (o texto não aparece pelos lados)");
  ok(band.same, "a faixa tem a mesma cor do painel");
  // Quem foi para outro lugar (menu) durante a geração não perde o foco no fim.
  await send(desk, "Mais uma, devagar");
  await desk.waitForSelector(".msg.pending .partial p");
  await desk.locator('nav a[href="/metas"]').first().focus();
  await done(desk);
  const kept = await desk.evaluate(() => document.activeElement?.getAttribute("href"));
  ok(kept === "/metas", `o foco fica onde a pessoa colocou durante a geração (${kept})`);
  await desk.close();

  // 4. Segunda rodada: copiar, tabela que rola, nova conversa, onde a IA falhou e parar.
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (process.env.BROWSER !== "webkit") await ctx2.grantPermissions(["clipboard-read", "clipboard-write"], { origin: B });
  const conv = await ctx2.newPage();
  watchErrors(conv, errors);
  conv.setDefaultTimeout(20000);
  let dialogs = 0;
  conv.on("dialog", (d) => { dialogs++; d.dismiss(); });
  await conv.goto(`${B}/chat`);
  await conv.waitForSelector(".composer textarea");
  await send(conv, "Análise longa");
  await done(conv);

  // Copiar: o texto que a IA mandou, não o HTML desenhado.
  const copy = conv.locator(".msg.assistant >> nth=-1 >> [data-copy]");
  ok(await copy.count() === 1, "cada resposta tem \"Copiar resposta\"");
  await copy.click();
  await conv.waitForFunction(() => /Copiado/.test(document.querySelector(".msg.assistant:last-of-type [data-copy]")?.textContent || [...document.querySelectorAll("[data-copy]")].at(-1).textContent));
  const copied = await conv.evaluate(() => navigator.clipboard.readText().catch(() => null));
  if (copied !== null) ok(copied === LONG, `o texto copiado é o original da resposta (${JSON.stringify((copied || "").slice(0, 40))}…)`);
  else console.log("     (este navegador não deixa o teste ler a área de transferência: só o aviso foi conferido)");
  ok(/copiada/.test(await conv.evaluate(() => document.querySelector("[data-chat-status]")?.textContent || "")), "o leitor de tela ouve que a resposta foi copiada");

  // Tabela larga no celular: sombra nas bordas indica que rola.
  const shadow = await conv.evaluate(() => { const t = [...document.querySelectorAll(".msg.assistant .md-table")].at(-1); return { wide: t.scrollWidth > t.clientWidth, bg: getComputedStyle(t).backgroundImage }; });
  ok(shadow.wide && /radial-gradient/.test(shadow.bg), `tabela larga com sombra de rolagem (larga=${shadow.wide})`);

  // Onde a IA falhou: a IA deste computador (Ollama local).
  await send(conv, "Simula uma falha");
  await done(conv);
  const localWhy = await conv.textContent(".msg.assistant >> nth=-1 >> .app-answer");
  ok(/IA deste computador não respondeu/.test(localWhy), `a falha diz que é a IA deste computador (${localWhy.trim()})`);

  // Parar: cancela a requisição até a IA, nada fica no histórico e a pergunta volta para a caixa.
  const before = await conv.evaluate(async () => (await (await fetch("/api/chat")).json()).history.length);
  const abortedBefore = aborted;
  await send(conv, "Análise longa, devagar");
  await conv.waitForSelector(".msg.pending .partial h4"); // já passou do primeiro parágrafo
  const stop = conv.locator("[data-stop]");
  ok(await stop.count() === 1 && /Parar/.test(await stop.getAttribute("aria-label")), "enquanto a IA escreve, o botão vira \"Parar\"");
  await stop.click();
  await done(conv);
  await new Promise((r) => setTimeout(r, 300));
  const stopped = await conv.evaluate(async () => ({
    note: document.querySelector(".msg.stopped")?.innerText || "",
    draft: document.querySelector(".composer textarea").value,
    app: [...document.querySelectorAll(".msg.assistant")].at(-1)?.innerText.includes("Resposta do app"),
    saved: (await (await fetch("/api/chat")).json()).history.length,
    status: document.querySelector("[data-chat-status]")?.textContent || "",
  }));
  ok(/Interrompida/.test(stopped.note) && /Onde o dinheiro foi|Resumo/.test(stopped.note), `o texto parcial fica, marcado como interrompido (${JSON.stringify(stopped.note.slice(-120))})`);
  ok(stopped.draft === "Análise longa, devagar", `a pergunta volta para a caixa (${stopped.draft})`);
  ok(stopped.saved === before, `nada novo fica no histórico (${before} → ${stopped.saved})`);
  ok(aborted > abortedBefore, "o cancelamento chega até a IA");
  ok(/interrompida/i.test(stopped.status), `o leitor de tela ouve que a resposta foi interrompida ("${stopped.status}")`);

  const history = () => conv.evaluate(async () => (await (await fetch("/api/chat")).json()).history);
  // Nada da resposta cancelada chega atrasado: espera mais que o tempo da resposta inteira.
  const partialStopped = await conv.textContent(".msg.stopped");
  await new Promise((r) => setTimeout(r, (LONG.length / 5) * 40 + 500));
  ok(await conv.textContent(".msg.stopped") === partialStopped && (await history()).length === before && await conv.locator(".msg.pending").count() === 0,
    "depois de parar, nada da resposta cancelada chega atrasado");
  // Recarregar: a resposta interrompida não existe em lugar nenhum.
  await conv.reload();
  await conv.waitForSelector(".composer textarea");
  ok(await conv.locator(".msg.stopped").count() === 0 && (await history()).length === before && !(await history()).some((m) => m.content === "Análise longa, devagar"),
    "recarregar a página não traz a resposta interrompida");
  // Cancelar e perguntar de novo: só a resposta nova entra.
  await send(conv, "Análise longa, devagar");
  await conv.waitForSelector(".msg.pending .partial h4");
  await conv.click("[data-stop]");
  await done(conv);
  await conv.locator(".composer textarea").fill("");
  await send(conv, "Quanto foi o mercado agora?");
  await done(conv);
  const next = (await history()).slice(before);
  ok(next.length === 2 && next[0].content === "Quanto foi o mercado agora?" && !/Onde o dinheiro foi/.test(next[1].content) && await conv.locator(".msg.stopped").count() === 0,
    `depois de cancelar, a pergunta seguinte recebe só a própria resposta (${next.length} mensagens novas)`);
  // Clique duplo no "Parar": o segundo toque cai no "Enviar", que está no mesmo lugar, e não pode reenviar.
  let count = (await history()).length;
  await send(conv, "Análise longa, devagar");
  await conv.waitForSelector(".msg.pending .partial h4");
  const composerTop = () => conv.evaluate(() => Math.round(document.querySelector(".composer").getBoundingClientRect().top));
  const topBusy = await composerTop();
  await conv.locator("[data-stop]").dblclick();
  await new Promise((r) => setTimeout(r, 600));
  ok(await conv.locator(".msg.pending").count() === 0 && (await history()).length === count && await conv.locator(".msg.stopped").count() === 1,
    "clique duplo em Parar não reenvia a pergunta");
  ok(Math.abs(await composerTop() - topBusy) <= 1, `a caixa de mensagem não pula quando a resposta para (${topBusy} → ${await composerTop()})`);
  // Clique duplo no "Enviar": o segundo toque cai no "Parar" e não pode cancelar a pergunta.
  await conv.locator(".composer textarea").fill("Mercado de novo, devagar");
  await conv.locator(".composer .send").dblclick();
  await done(conv);
  ok(await conv.locator(".msg.stopped").count() === 0 && (await history()).length === count + 2,
    "clique duplo em Enviar envia uma vez e não cancela");

  // Área de transferência recusada: erro na tela, sem fingir que copiou.
  await conv.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException("negado", "NotAllowedError")); document.querySelector("[data-chat-status]").textContent = ""; });
  await conv.locator("[data-copy]").last().click();
  await conv.waitForSelector(".flash.err");
  const denied = await conv.evaluate(() => ({ flash: document.querySelector(".flash.err").textContent, label: [...document.querySelectorAll("[data-copy]")].at(-1).textContent, status: document.querySelector("[data-chat-status]")?.textContent || "" }));
  ok(/Não deu para copiar/.test(denied.flash) && denied.label === "Copiar resposta" && !/copiada/i.test(denied.status),
    `cópia recusada não anuncia sucesso ${JSON.stringify(denied)}`);

  // Nova conversa: janela do app, Esc cancela e devolve o foco; confirmar apaga.
  const clear = conv.locator('[data-action="clear"]');
  await clear.click();
  const dlg = conv.locator('.modal:not([hidden]) [role="alertdialog"]');
  ok(await dlg.count() === 1, "\"Nova conversa\" abre a janela do app");
  ok(await conv.evaluate(() => !!document.activeElement?.closest('[role="alertdialog"]')), "o foco entra na janela");
  await conv.keyboard.press("Escape");
  ok(await dlg.count() === 0 && await conv.locator(".msg.assistant").count() > 0, "Esc fecha e a conversa continua");
  ok(await conv.evaluate(() => document.activeElement?.dataset.action) === "clear", "o foco volta ao botão de nova conversa");
  await clear.click();
  await conv.click("[data-clear-confirm]");
  await conv.waitForFunction(() => !document.querySelector(".msg.assistant"));
  ok((await conv.evaluate(async () => (await (await fetch("/api/chat")).json()).history.length)) === 0, "confirmar apaga a conversa (também no computador)");
  ok(dialogs === 0, `sem confirm() do navegador (${dialogs})`);
  await ctx2.close();

  // Sem API de área de transferência: o botão não aparece.
  const noClip = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await noClip.addInitScript(() => Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined }));
  const nc = await noClip.newPage();
  watchErrors(nc, errors);
  nc.setDefaultTimeout(20000);
  await nc.goto(`${B}/chat`);
  await nc.waitForSelector(".composer textarea");
  await send(nc, "Quanto gastei?");
  await done(nc);
  ok(await nc.locator("[data-copy]").count() === 0, "sem a API de área de transferência, o botão de copiar não aparece");
  await noClip.close();

  // Onde a IA falhou: a IA na nuvem (modelo de nuvem pelo Ollama).
  const cl = await browser.newPage({ viewport: { width: 390, height: 844 } });
  watchErrors(cl, errors);
  cl.setDefaultTimeout(20000);
  await cl.goto(`${BC}/chat`);
  await cl.waitForSelector(".composer textarea");
  await send(cl, "Simula uma falha");
  await done(cl);
  const cloudWhy = await cl.textContent(".msg.assistant >> nth=-1 >> .app-answer");
  ok(/IA na nuvem não respondeu/.test(cloudWhy), `a falha diz que é a IA na nuvem (${cloudWhy.trim()})`);
  await cl.close();
} finally {
  await browser.close();
  server.kill();
  cloudServer.kill();
  ai.close();
}
ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors)}`);
console.log(failures ? `\n${failures} falha(s)` : "\ntudo certo");
process.exit(failures ? 1 : 0);
