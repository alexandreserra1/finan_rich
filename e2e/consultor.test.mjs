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
const ai = createServer((req, res) => {
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen3.5:9b" }] }));
  if (req.url !== "/api/chat") return res.writeHead(404).end();
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const q = JSON.parse(body).messages.findLast((m) => m.role === "user").content.split("</dados_financeiros>").at(-1);
    if (/falha/i.test(q)) return res.writeHead(500).end(JSON.stringify({ error: "modelo sem memória" }));
    const text = /longa/i.test(q) ? LONG : /hostil/i.test(q) ? HOSTILE : "Você gastou **R$ 1.104,90** com mercado.";
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    for (const piece of text.match(/[\s\S]{1,5}/g)) {
      res.write(JSON.stringify({ message: { role: "assistant", content: piece }, done: false }) + "\n");
      await new Promise((r) => setTimeout(r, /devagar/i.test(q) ? 40 : 8));
    }
    res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true }) + "\n");
  });
});
await new Promise((r) => ai.listen(AI, "127.0.0.1", r));

const server = await serve(BIN, ["-data", mkdtempSync(join(tmpdir(), "finan-e2e-consultor-")), "-no-browser", "-addr", `127.0.0.1:${PORT}`], B, {
  env: { ...process.env, FINAN_PASSWORD: "", FINAN_AI_PRESET: "ollama", FINAN_AI_MODEL: "qwen3.5:9b", FINAN_AI_BASE_URL: `http://127.0.0.1:${AI}` } });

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
const send = async (page, q) => {
  await page.locator(".composer textarea").focus();
  await page.keyboard.type(q);
  await page.keyboard.press("Enter");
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
} finally {
  await browser.close();
  server.kill();
  ai.close();
}
ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors)}`);
console.log(failures ? `\n${failures} falha(s)` : "\ntudo certo");
process.exit(failures ? 1 : 0);
