// Teste de ponta a ponta do app do celular (Capacitor) no navegador.
//
// As telas do app (mobile/www, geradas por "go run ./tools/mobilebuild") são
// servidas num endereço próprio, como no celular, onde elas vêm de dentro do
// app e o computador fica em outro endereço. Cobre: pareamento por código,
// sincronização com token, uso offline e aparelho desconectado no computador.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich APP_WWW=../mobile/www node app.test.mjs
import { serve } from "./server.mjs";
import { chromium as chromiumEngine, devices, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine; // BROWSER=webkit: o motor do Safari
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const WWW = process.env.APP_WWW || "../mobile/www";
const OFF = Number(process.env.PORT_OFFSET || 0); // PORT_OFFSET=100: roda ao lado de outra cópia do repositório
const PORT = 18098 + OFF;
const APP_PORT = 18097 + OFF;
const OLLAMA_PORT = 18083 + OFF;
const CLOUD_PORT = 18082 + OFF;
const B = `http://127.0.0.1:${PORT}`;
const APP = `http://127.0.0.1:${APP_PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), "finan-e2e-app-"));
let server = null;
let failures = 0;
let stage = "início";

const ok = (cond, msg) => {
  console.log(`${cond ? "OK   " : "FALHA"} ${msg}`);
  stage = msg;
  if (!cond) failures++;
};
// Abre a janela de novo lançamento (se ainda não estiver aberta).
const openTx = async (page) => {
  if (await page.locator("#tx-modal .modal-panel").isVisible()) return;
  await page.locator('[data-action="new-tx"]:visible').first().click();
  await page.waitForSelector("#tx-modal .modal-panel");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealthy() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${B}/healthz`)).ok) return; } catch {}
    await sleep(100);
  }
  throw new Error("o servidor não subiu");
}
async function startServer() {
  server = await serve(BIN, ["-data", dataDir, "-no-browser", "-addr", `127.0.0.1:${PORT}`], B, {
    env: { ...process.env, FINAN_AI_PRESET: "ollama", FINAN_AI_MODEL: "qwen3.5:9b", FINAN_AI_BASE_URL: `http://127.0.0.1:${OLLAMA_PORT}` },
  });
}
async function stopServer() {
  if (!server) return;
  const exited = new Promise((r) => server.once("exit", r));
  server.kill();
  await exited;
  server = null;
}
// "computador": chamadas feitas deste computador (sem login, como o navegador local).
const form = (path, data) => fetch(B + path, {
  method: "POST", redirect: "manual",
  headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data),
});
async function serverRecords() {
  const res = await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"cursor":0}' });
  return (await res.json()).changes.map((c) => c.record);
}
async function newPairingCode() {
  await form("/configuracoes/parear", {});
  const page = await (await fetch(`${B}/configuracoes`)).text();
  return page.match(/class="pair-code">([A-Z0-9-]+)</)?.[1];
}

// Servidor das telas do app: arquivos de mobile/www e, para caminhos sem
// extensão, o index.html (como o Capacitor faz).
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".png": "image/png", ".svg": "image/svg+xml" };
const appServer = createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, APP).pathname)).replace(/^(\.\.[/\\])+/, "");
  if (!extname(path)) path = "/index.html";
  try {
    const file = join(WWW, path);
    statSync(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => appServer.listen(APP_PORT, "127.0.0.1", r));

// Resposta lenta das IAs falsas ("demora" na pergunta): os números do app aparecem antes dela.
const SLOW = "Resposta demorada.\n\n| Item | Valor |\n|---|---|\n| Mercado | R$ 250,00 |";

// Ollama falso: responde como o modelo, para testar o consultor no app.
const ollama = createServer((req, res) => {
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen3.5:9b" }] }));
  if (req.url === "/api/chat") {
    // Responde como um modelo com ferramentas: pede a busca ou a proposta e,
    // quando o app devolve o resultado, responde com base nele.
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { messages, tools } = JSON.parse(body);
      const last = messages.at(-1);
      const question = messages.findLast((m) => m.role === "user").content.split("</dados_financeiros>").at(-1); // sem o bloco de dados
      const reply = (message) => res.end(JSON.stringify({ message: { role: "assistant", content: "", ...message }, done: true }) + "\n");
      const ask = (name, args) => reply({ tool_calls: [{ function: { name, arguments: args } }] });
      if (last.role === "tool") {
        // Para apagar, primeiro busca; com o [id] da busca, pede a remoção.
        if (last.tool_name === "buscar_lancamentos" && /apaga/i.test(question)) return ask("apagar_lancamento", { id: last.content.match(/\[([^\]]+)\]/)[1] });
        return reply({ content: last.tool_name === "buscar_lancamentos" ? "Pela busca: " + last.content.split("\n")[0] : "Deixei pronto para você confirmar." });
      }
      if (/sem pressa/i.test(question)) return setTimeout(() => reply({ content: "Sem pressa, aqui está." }), 2500);
      if (/demora/i.test(question)) return setTimeout(() => reply({ content: SLOW }), 2500);
      if (tools && /padaria/i.test(question)) return ask("buscar_lancamentos", { texto: "padaria" });
      if (tools && /apaga/i.test(question)) return ask("buscar_lancamentos", { texto: "cinema" });
      if (tools && /meta/i.test(question)) return ask("criar_meta", { nome: "Viagem", valor: "6000", prazo: "2027-06" });
      if (tools && /lança/i.test(question)) return ask("propor_lancamento", { descricao: "Cinema", valor: "30,00", categoria: "Lazer" });
      reply({ content: "Você gastou **R$ 250,00** com mercado." });
    });
    return;
  }
  res.writeHead(404).end();
});
await new Promise((r) => ollama.listen(OLLAMA_PORT, "127.0.0.1", r));

// IA na nuvem falsa (formato OpenAI), chamada direto do celular sem computador.
// Guarda tudo que recebe, para conferir que nenhum nome real saiu do aparelho.
const cloudBodies = [];
const cloudAI = createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  if (req.method === "OPTIONS") return res.end();
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const { messages, tools } = JSON.parse(body);
    if (req.headers.authorization === "Bearer errada") return res.writeHead(401).end('{"error":{"message":"Invalid API Key"}}');
    cloudBodies.push({ auth: req.headers.authorization, messages, tools: (tools || []).map((t) => t.function.name) });
    const last = messages.at(-1);
    const question = messages.findLast((m) => m.role === "user").content.split("</dados_financeiros>").at(-1);
    // O grátis do finan_rich chegou ao limite (o intermediário responde 429).
    if (/limite do grátis/i.test(question)) return res.writeHead(429).end('{"error":{"message":"o consultor grátis chegou ao limite deste aparelho por hoje"}}');
    // A internet cai no meio da resposta: manda um pedaço e corta a conexão.
    if (/internet caiu/i.test(question)) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Metade da resp" } }] })}\n\n`);
      return setTimeout(() => res.socket.destroy(), 100);
    }
    const send = (delta) => res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    const call = (name, args) => send({ tool_calls: [{ index: 0, id: "c" + messages.length, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
    if (last.role === "tool") return send({ content: last.content.startsWith("Pronto") ? "Deixei pronto para você confirmar." : "Na " + question.match(/Loja [A-Z]{2,}/)?.[0] + " você gastou " + last.content.match(/Saídas: (R\$ [\d.,]+)/)?.[1] + "." });
    if (/demora/i.test(question)) return setTimeout(() => send({ content: SLOW }), 2500);
    const shop = question.match(/Loja [A-Z]{2,}/)?.[0];
    // Streaming: o apelido chega partido ("Loj" + "a AB") e o resto vem 1,5 s depois.
    if (/aos poucos/i.test(question)) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Primeiro pedaço sobre a " + shop.slice(0, 3) } }] })}\n\n`);
      return setTimeout(() => send({ content: shop.slice(3) + " e o resto." }), 1500);
    }
    // O começo do zero: pergunta a renda; a resposta vira o cartão de conta fixa.
    if (/começar do zero/i.test(question)) return send({ content: "Vamos lá. Quanto você recebe por mês, e em que dia?" });
    if (/4\.500 no dia 5/.test(question)) return call("criar_conta_fixa", { descricao: "Salário", valor: "4.500", tipo: "entrada", dia: 5, categoria: "Salário" });
    if (shop) return call("buscar_lancamentos", { texto: shop });
    if (/pão/i.test(question)) return call("propor_lancamento", { descricao: "Pão", valor: "8,50", categoria: "Mercado" });
    send({ content: "Oi!" });
  });
});
await new Promise((r) => cloudAI.listen(CLOUD_PORT, "127.0.0.1", r));

const status = (page) => page.locator("#sync-status").getAttribute("data-status");
const waitStatus = (page, s, timeout = 15000) =>
  page.waitForFunction((s) => document.getElementById("sync-status")?.dataset.status === s, s, { timeout });

async function addTransaction(page, description, amount) {
  // No celular o formulário fica recolhido atrás de "+ Novo lançamento".
  await openTx(page);
  await openTx(page);
  await page.fill("input[name=description]", description);
  await page.fill("input[name=amount]", amount);
  await page.click("form[data-form=transaction] button[type=submit]");
  await page.waitForSelector(`td:has-text('${description}')`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  await startServer();
  // Liga o acesso pela rede (é por ele que o celular chega ao computador).
  await form("/configuracoes/acesso", { acao: "ligar", senha: "senha-forte-1", confirmar: "senha-forte-1" });
  await sleep(800);
  await waitHealthy();

  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  // O Banco Central falso (taxas do consultor): o teste não depende da internet.
  await ctx.route("https://api.bcb.gov.br/**", (route) => route.fulfill({
    contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: route.request().url().includes("sgs.13522") ? '[{"data":"01/10/2026","valor":"4.63"}]' : '[{"data":"17/11/2026","valor":"13.75"}]',
  }));
  // A IA grátis da Rich falsa: o app de fábrica fala com ela, sem chave (nada vai para a real).
  const freeAI = [];
  await ctx.route("https://finan-rich-ia.vercel.app/**", (route) => {
    freeAI.push({ url: route.request().url(), auth: route.request().headers().authorization || "", body: route.request().postData() || "" });
    route.fulfill({
      contentType: "text/event-stream", headers: { "access-control-allow-origin": "*" },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Oi! Sou a IA grátis da Rich." } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  const logs = [];
  const pages = new Map();
  const listen = (p, name, collected = errors) => {
    const events = [];
    pages.set(p, { name, events });
    const record = (event, detail) => {
      const entry = { time: new Date().toISOString(), page: name, url: p.url(), stage, event, ...detail };
      events.push(entry);
      if (events.length > 30) events.shift();
      logs.push(JSON.stringify(entry));
      return entry;
    };
    watchErrors(p, collected, (error) => {
      const detail = JSON.stringify({ ...record("pageerror", {
        message: error.message, stack: error.stack || "", closed: p.isClosed(),
      }), recent: events.slice() });
      if (collected === errors) console.error(detail);
      return detail;
    }, [B]);
    p.on("console", (message) => record("console", {
      type: message.type(), message: message.text(), location: message.location(),
    }));
    p.on("request", (request) => {
      if (request.resourceType() === "script") record("module-request", { request: request.url() });
    });
    p.on("response", (response) => {
      if (response.request().resourceType() === "script" || response.status() >= 400) {
        record("response", { request: response.url(), status: response.status(), contentType: response.headers()["content-type"] });
      }
    });
    p.on("requestfailed", (request) => record("requestfailed", {
      request: request.url(), resourceType: request.resourceType(), failure: request.failure()?.errorText,
    }));
    p.on("framenavigated", (frame) => {
      if (frame === p.mainFrame()) record("navigation", { destination: frame.url() });
    });
    p.on("close", () => record("close", {}));
  };
  listen(page, "app principal");
  globalThis.dumpPage = async () => {
    console.log("--- diagnóstico ---");
    for (const [p, { name, events }] of pages) {
      console.log("página:", name, "| url:", p.url(), "| fechada:", p.isClosed());
      console.log(events.map((event) => JSON.stringify(event)).join("\n"));
      if (p.isClosed()) continue;
      console.log("status:", await p.textContent("#sync-status").catch(() => "?"));
      console.log("tela:", (await p.innerText("body").catch(() => "")).slice(0, 600));
    }
    console.log(logs.slice(-15).join("\n"));
  };

  // Recém-instalado: boas-vindas com "Começar a usar" à vista, sem cara de erro. Conectar ao
  // computador fica como segunda opção: quem baixa pelo site quase nunca tem o programa.
  await page.goto(`${APP}/`);
  await page.waitForSelector("text=ainda não está conectado", { timeout: 20000 });
  await waitStatus(page, "unpaired");
  const inView = (selector) => page.$eval(selector, (el) => {
    const box = el.getBoundingClientRect();
    const header = document.querySelector(".top").getBoundingClientRect().bottom;
    const tabs = document.querySelector("body > .tabs")?.getBoundingClientRect().top ?? innerHeight;
    return box.top >= header && box.bottom <= tabs;
  });
  ok(await page.textContent(".first-run [data-action=solo]") === "Começar a usar" && await inView(".first-run [data-action=solo]") &&
    await page.isVisible(".first-run a[href='/configuracoes']") && !(await page.$(".notice.warn")),
    "app novo: boas-vindas com Começar a usar à vista e conectar ao computador como segunda opção");
  // Link para um trecho de outra tela (/configuracoes#sozinho) abre nele, entre o cabeçalho e a
  // barra de baixo (no emulador, caía no topo e o botão ficava sete telas abaixo).
  await page.evaluate(() => {
    const link = Object.assign(document.createElement("a"), { href: "/configuracoes#sozinho", textContent: "trecho" });
    document.body.append(link);
    link.click();
  });
  await page.waitForSelector("#sozinho [data-action=solo]");
  ok(await inView("#sozinho [data-action=solo]"), "link com # abre a outra tela já no trecho, com o botão à vista");

  // Tema: segue o aparelho (aqui claro); Escuro fica salvo ao reabrir; volta ao automático.
  await page.goto(`${APP}/configuracoes`);
  const theme = () => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor]);
  ok((await theme())[0] === "light", "tema automático segue o aparelho (claro)");
  await page.check("[data-theme-pick][value=escuro]");
  await page.reload();
  await page.waitForSelector("[data-theme-pick]");
  const [darkTheme, darkBg] = await theme();
  ok(darkTheme === "dark" && darkBg === "rgb(23, 25, 29)" && await page.isChecked("[data-theme-pick][value=escuro]"), "tema escuro fica salvo ao reabrir o app");
  await page.check("[data-theme-pick][value=auto]");
  ok((await theme())[0] === "light", "voltar ao automático segue o aparelho de novo");

  // Usar só no celular: cria as categorias no aparelho e já dá para lançar.
  await page.goto(`${APP}/configuracoes`);
  await page.waitForSelector("form[data-form=cloud-ai]");
  await page.click("[data-action=solo]");
  await page.waitForSelector("form[data-form=transaction]", { state: "attached", timeout: 20000 });
  // Celular: com o teclado aberto (campo em foco e tela encolhida), a barra de baixo some; no
  // emulador ela subia junto com o teclado e cobria o botão do formulário. Fechar o teclado
  // a traz de volta, mesmo com o campo em foco (é o que o "voltar" do Android faz).
  const tabsShown = (shown) => page.waitForFunction((want) => (getComputedStyle(document.querySelector("body > .tabs")).display !== "none") === want, shown, { timeout: 5000 }).then(() => true, () => false);
  const fullView = page.viewportSize();
  await page.focus("form[data-form=filter] input[name=busca]");
  const focusOnly = await tabsShown(true);
  await page.setViewportSize({ width: fullView.width, height: Math.round(fullView.height * 0.55) }); // teclado aberto
  const keyboardHides = await tabsShown(false);
  await page.setViewportSize(fullView); // teclado fechado, campo ainda em foco
  ok(focusOnly && keyboardHides && await tabsShown(true), "celular: a barra de baixo some com o teclado aberto e volta quando ele fecha");
  await page.evaluate(() => document.activeElement.blur());
  // Primeiro uso também só no celular: o Painel guia em vez de ficar vazio.
  await page.goto(`${APP}/`);
  // Desde o começo, o convite para proteger o app; o link já abre o formulário da senha.
  await page.click(".welcome-empty [data-lock-offer] a", { timeout: 20000 });
  await page.waitForSelector("form[data-form=lock-pin] input[name=pin]", { timeout: 15000 });
  ok(await page.evaluate(() => document.activeElement?.name === "pin" && location.search === ""),
    "o primeiro uso oferece o bloqueio do app e o link abre a senha do app (sem repetir ao recarregar)");
  await page.goto(`${APP}/`);
  await page.click(".welcome-empty a[href='/?passo=1']", { timeout: 20000 }); // estado vazio do Painel → começa o guia
  await page.waitForSelector(".welcome:has-text('Passo 1 de 6')", { timeout: 20000 });
  await page.click(".welcome-skip [data-action=next]"); // a conta é opcional: pula
  await page.waitForSelector(".welcome:has-text('Passo 2 de 6')");
  await page.fill(".welcome input[name=amount]", "3.000");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Salário')");
  await page.click(".welcome [data-action=finish]");
  await page.waitForSelector(".home-overview .primary");
  const solo = await page.evaluate(async () => (await import("/static/js/db.js")).loadLedger());
  ok(solo.recurring.some((r) => r.amountCents === 300000 && r.categoryId === "padrao-salario") && solo.prefs.some((p) => p.id === "primeiro-uso"),
    "primeiro uso guiado funciona só no celular (salário recorrente salvo no aparelho)");
  await page.goto(`${APP}/lancamentos`);
  await page.waitForSelector("form[data-form=transaction]", { state: "attached", timeout: 20000 });
  await addTransaction(page, "Feira (só celular)", "40");
  ok(true, "sem computador, o app funciona só no celular (categorias criadas no aparelho)");

  // De fábrica, sem configurar nada nem colar chave, o Consultor já conversa pela IA grátis da Rich.
  await page.goto(`${APP}/chat`);
  await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
  ok(await page.locator(".ai-setup").count() === 0 && (await page.textContent(".chat-where")).includes("IA grátis da Rich"),
    "de fábrica, o Consultor abre pronto, avisando que usa a IA grátis da Rich com apelidos");
  await page.fill("textarea[name=message]", "Oi, tudo bem?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:not(.pending):has-text('Sou a IA grátis da Rich')", { timeout: 30000 });
  ok(freeAI.length === 1 && /^Bearer [0-9a-f-]{36}$/.test(freeAI[0].auth) && freeAI[0].body.includes("Você é o consultor"),
    `a pergunta foi para a IA grátis sem chave, só com o identificador aleatório do aparelho (${freeAI[0]?.auth.slice(0, 12)}…)`);
  // Desligar nos Ajustes: aí sim fica sem IA (o resto do app continua igual).
  await page.goto(`${APP}/configuracoes#ia-nuvem`);
  await page.waitForSelector("[data-action=cloud-forget]", { timeout: 20000 });
  page.once("dialog", (d) => d.accept());
  await page.click("[data-action=cloud-forget]");
  await page.waitForSelector("#ia-nuvem .ai-status:has-text('Desligada')", { timeout: 15000 });
  ok(true, "desligar a IA nos Ajustes fica guardado");

  {
    const message = "Registro particular ainda sem IA configurada";
    const edited = "Registro particular revisado antes de configurar a IA";
    const aiRequests = [];
    const trackAI = (request) => {
      if (request.method() === "POST" && /\/api\/chat(?:\/|$)|\/chat\/completions|\/api\/generate/.test(new URL(request.url()).pathname)) aiRequests.push(request.url());
    };
    page.on("request", trackAI);
    await page.goto(`${APP}/`);
    await page.fill('form[data-form="quick-entry"] input[name="message"]', message);
    await page.press('form[data-form="quick-entry"] input[name="message"]', "Enter");
    await page.waitForURL(`${APP}/chat`);
    const draft = page.locator("[data-draft-input]");
    await draft.waitFor();
    ok(await draft.inputValue() === message && await draft.isEditable() && await page.locator("form[data-form=ask]").count() === 0,
      "sem computador nem IA configurada, a mensagem continua editável no aviso, sem abrir o envio para IA");
    await draft.fill(edited);
    await page.locator('nav.tabs a[href="/"]:not(.side-brand)').click();
    await page.getByRole("button", { name: "Mais", exact: true }).click();
    await page.locator('nav.tabs a[href="/chat"]').click();
    await draft.waitFor();
    ok(await draft.inputValue() === edited, "editar o rascunho sem IA atualiza a memória da aba e preserva o texto ao voltar");
    const persisted = await page.evaluate(async () => {
      const stores = await (await import("/static/js/db.js")).dump(); // registros, fila e metadados, no banco que estiver em uso
      return JSON.stringify([stores, Object.entries(localStorage), Object.entries(sessionStorage)]);
    });
    ok(!persisted.includes(message) && !persisted.includes(edited), "sem IA, o rascunho não vai para registros, histórico, fila, metadados ou armazenamento da página");
    ok(aiRequests.length === 0 && page.url() === `${APP}/chat`, "sem IA, preparar e editar a mensagem não faz pedido de IA nem coloca o texto no endereço");
    const manual = page.getByRole("link", { name: "Registrar manualmente", exact: true });
    ok(await manual.isVisible() && await manual.getAttribute("href") === "/lancamentos?novo=1", "o aviso sem IA oferece o atalho para o registro manual");
    await page.reload();
    await page.waitForSelector(".ai-setup");
    ok(await draft.count() === 0 || await draft.inputValue() === "", "recarregar descarta o rascunho sem IA configurada");
    page.off("request", trackAI);
    // Um toque liga a IA grátis de novo, ali mesmo no Consultor.
    await page.click(".ai-setup [data-action=ai-on]");
    await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
    ok(await page.locator(".ai-setup").count() === 0, "um toque em \"Ligar a IA grátis\" volta a conversar, sem ir aos Ajustes");
  }

  // Consultor sem computador: IA na nuvem, chave cifrada, nomes anonimizados.
  await page.evaluate(async (port) => (await import("/static/js/db.js")).setMeta("cloud-ai", { preset: "groq", baseUrl: `http://127.0.0.1:${port}` }), CLOUD_PORT); // a nuvem falsa
  await page.goto(`${APP}/configuracoes`);
  await page.waitForSelector("form[data-form=cloud-ai]", { timeout: 20000 });
  const cloudForm = "form[data-form=cloud-ai]";
  ok(await page.isChecked(`${cloudForm} input[name=caminho][value=propria]`), "com outra IA guardada, o caminho da própria chave vem marcado");
  await page.check(`${cloudForm} input[name=caminho][value=finan]`);
  ok(await page.isHidden(`${cloudForm} select[name=preset]`) && await page.isHidden(`${cloudForm} input[name=apiKey]`) && await page.isVisible(`${cloudForm} li:has-text('apelidos')`),
    "IA do finan_rich: sem provedor nem chave, e explica os apelidos");
  await page.check(`${cloudForm} input[name=caminho][value=propria]`);
  await page.selectOption("form[data-form=cloud-ai] select[name=preset]", "groq");
  ok(await page.isVisible(".key-guide li:has-text('Create API Key')") && await page.isVisible(".key-guide a.button"),
    "sem chave, mostra o passo a passo e o botão para pegar a chave");
  await page.fill("form[data-form=cloud-ai] input[name=apiKey]", "errada");
  await page.click("form[data-form=cloud-ai] button[type=submit]");
  await page.waitForSelector(".flash.err:has-text('chave da IA foi recusada')", { timeout: 20000 });
  ok(true, "chave errada: o teste na hora avisa com mensagem clara");
  await page.fill("form[data-form=cloud-ai] input[name=apiKey]", "chave-secreta-123");
  await page.click("form[data-form=cloud-ai] button[type=submit]");
  await page.waitForSelector(".flash:has-text('Chave funcionando')", { timeout: 20000 });
  const stored = await page.evaluate(async () => {
    const db = await import("/static/js/db.js");
    const cfg = await db.getMeta("cloud-ai");
    const plain = JSON.stringify(cfg) + new TextDecoder().decode(cfg.key.data);
    return { preset: cfg.preset, cipher: cfg.key.data instanceof ArrayBuffer, leaked: plain.includes("chave-secreta-123") };
  });
  ok(stored.preset === "groq" && stored.cipher && !stored.leaked, "a chave da IA fica cifrada no aparelho (não aparece em texto puro)");
  await page.goto(`${APP}/chat`);
  await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
  // As sugestões vêm dos dados da pessoa (finance.Suggestions, em Go).
  const shown = await page.$$eval(".suggestions [data-suggest]", (bs) => bs.map((b) => b.dataset.suggest));
  const fromData = await page.evaluate(async () => {
    const [f, ui, db] = await Promise.all([import("/static/js/finance.js"), import("/static/js/ui.js"), import("/static/js/db.js")]);
    return f.suggestions(await db.loadLedger(), ui.today(), "otavio");
  });
  ok(shown.length > 0 && shown.join("|") === fromData.join("|"), `as sugestões do Consultor vêm dos dados (${shown.join(" | ")})`);
  // Pergunta de número: o app responde sozinho, sem chamar a IA; "Perguntar à IA" leva a mesma pergunta.
  const beforeFeira = cloudBodies.length;
  await page.fill("textarea[name=message]", "Quanto gastei na Feira?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant >> nth=-1 >> .app-answer", { timeout: 30000 });
  const appSaid = (await page.textContent(".msg.assistant >> nth=-1")).replace(/\s+/g, " ").trim();
  ok(appSaid.includes("Gastos com Feira") && appSaid.includes("R$ 40,00") && cloudBodies.length === beforeFeira && await page.locator(".handoff").count() === 0,
    `pergunta de número: o app responde sozinho, sem chamar a IA (${appSaid.slice(0, 110)})`);
  await page.click(".msg.assistant >> nth=-1 >> [data-retry]:has-text('Perguntar à IA')");
  await page.waitForSelector(".msg.assistant:has-text('você gastou')", { timeout: 30000 });
  const said = await page.textContent(".msg.assistant >> nth=-1");
  const sent = JSON.stringify(cloudBodies.map((b) => b.messages));
  ok(cloudBodies.length === beforeFeira + 2 && await page.locator(".msg.user:has-text('Quanto gastei na Feira?')").count() === 2 && await page.locator(".msg.assistant >> nth=-1 >> .app-answer").count() === 0,
    "\"Perguntar à IA\" manda a mesma pergunta para a IA, que responde embaixo");
  ok(said.includes("Feira") && !said.includes("Loja") && said.includes("R$ 40,00"), `a resposta volta com o nome verdadeiro (${said.trim()})`);
  ok(!/feira/i.test(sent) && cloudBodies.every((b) => b.auth === "Bearer chave-secreta-123"), "nenhum nome real saiu do celular (a IA só viu apelidos)");
  await page.fill("textarea[name=message]", "Lança 8,50 do pão");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".proposal:has-text('Pão')", { timeout: 30000 });
  await page.click(".proposal:has-text('Pão') button");
  await page.waitForSelector(".proposal:has-text('Pão') button:has-text('Adicionado')", { timeout: 10000 });
  ok(true, "pela nuvem, a proposta também vira cartão e grava neste celular");

  // A resposta da nuvem aparece aos poucos, já com o nome verdadeiro; o apelido partido nunca aparece.
  // Imita o app de verdade: o CapacitorHttp troca o fetch por um que entrega a resposta
  // inteira de uma vez e guarda o original em CapacitorWebFetch.
  await page.evaluate(() => {
    const web = (window.CapacitorWebFetch = window.fetch);
    window.fetch = async (res, opt) => { const r = await web(res, opt); return new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers }); };
  });
  await page.fill("textarea[name=message]", "Conta aos poucos da Feira");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.pending .partial:has-text('Primeiro pedaço')", { timeout: 30000 });
  const partial = await page.textContent(".msg.pending .partial");
  await page.waitForSelector(".msg.assistant:not(.pending):has-text('Feira e o resto')", { timeout: 30000 });
  const streamedAnswer = await page.textContent(".msg.assistant >> nth=-1");
  ok(!/Loj/.test(partial) && !/Loja/.test(streamedAnswer), `pela nuvem, a resposta chega aos poucos sem mostrar apelido, também com o CapacitorHttp (antes: "${partial.trim()}"; fim: "${streamedAnswer.trim()}")`);
  await page.evaluate(() => { window.fetch = window.CapacitorWebFetch; delete window.CapacitorWebFetch; });

  // Pergunta de conceito: a explicação pronta do app, com a taxa do dia, sem IA. Antes do
  // começo do zero: nas 4 respostas seguintes a ele, tudo é conversa com a IA.
  const beforeCdb = cloudBodies.length;
  await page.fill("textarea[name=message]", "O que é CDB?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:has-text('CDB é um empréstimo que você faz ao banco') .app-answer", { timeout: 30000 });
  const cdbText = (await page.textContent(".msg.assistant >> nth=-1")).replace(/\s+/g, " ");
  ok(cdbText.includes("CDI mais recente do Banco Central (17/11/2026): 13,75% ao ano") && cdbText.includes("FGC") && cloudBodies.length === beforeCdb,
    `pergunta de conceito: explicação pronta do app, com a taxa do dia, sem IA (${cdbText.slice(0, 100).trim()})`);
  // No app de verdade, o fetch nativo (CapacitorHttp) entrega o Content-Length repetido ("0, 39")
  // e o Go recusava a resposta do Banco Central: as taxas nunca chegavam no celular (emulador,
  // 23/11/2026). O pedido das taxas vai pelo fetch do WebView, como os da IA.
  await page.evaluate(async () => (await import("/static/js/db.js")).setMeta("taxas-bcb", null));
  await page.reload();
  await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
  // E o 304 sem corpo: o WebView 113 do Android o entrega ao revalidar a resposta guardada, e o
  // próprio Banco Central às vezes o manda a um pedido sem condição (curl e APK oficial da
  // v1.12.0). Aqui, o 1º pedido de cada série sempre volta 304; os dados só vêm sem cache
  // ("no-store") e no pedido de novo, com o parâmetro único no endereço (internal/rates).
  await page.evaluate(() => {
    const real = window.fetch;
    window.CapacitorWebFetch = (res, opt) => {
      const url = String(res?.url ?? res);
      return url.includes("bcb.gov.br") && (opt?.cache !== "no-store" || !url.includes("&_="))
        ? Promise.resolve(new Response(null, { status: 304 })) : real(res, opt);
    };
    window.fetch = async (res, opt) => {
      const r = await real(res, opt), body = await r.arrayBuffer(), headers = new Headers(r.headers);
      headers.set("content-length", "0, " + body.byteLength);
      return new Response(body, { status: r.status, headers });
    };
  });
  await page.fill("textarea[name=message]", "O que é o CDI?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:has-text('CDI é a taxa que os bancos cobram') .app-answer", { timeout: 30000 });
  const cdiText = (await page.textContent(".msg.assistant >> nth=-1")).replace(/\s+/g, " ");
  await page.reload(); // tira os fetch falsos (o do WebView e o nativo)
  await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
  ok(cdiText.includes("CDI mais recente do Banco Central (17/11/2026): 13,75% ao ano"),
    `no app, as taxas do dia chegam com o Content-Length repetido do fetch nativo e com o 304 do Banco Central e do WebView (${cdiText.slice(0, 160).trim()})`);

  // O começo do zero: o Otávio pergunta, a resposta vira um cartão de conta fixa e só as ferramentas de criar vão.
  await page.fill("textarea[name=message]", "Me ajuda a começar do zero?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:not(.pending):has-text('Quanto você recebe por mês')", { timeout: 30000 });
  ok(cloudBodies.at(-1).tools.join() === "propor_lancamento,criar_meta,criar_divida,criar_conta_fixa" && cloudBodies.at(-1).messages[0].content.includes("Começo do zero"),
    `o começo do zero liga só as ferramentas de criar (${cloudBodies.at(-1).tools})`);
  await page.fill("textarea[name=message]", "4.500 no dia 5");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".proposal:has-text('Nova renda fixa: Salário · R$ 4.500,00 todo dia 5') button", { timeout: 30000 });
  await page.click(".proposal:has-text('Nova renda fixa') button");
  await page.waitForSelector(".proposal:has-text('Nova renda fixa') button:has-text('Adicionado')", { timeout: 10000 });
  const fixed = await page.evaluate(async () => (await (await import("/static/js/db.js")).loadLedger()).recurring.filter((r) => r.description === "Salário" && r.amountCents === 450000 && r.day === 5).length);
  ok(fixed === 1, "a renda do começo do zero vira conta fixa neste celular");

  // A taxa do dia vem do Banco Central: o app responde sozinho, sem chamar a IA.
  const beforeRates = cloudBodies.length;
  await page.fill("textarea[name=message]", "Qual a Selic hoje?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant >> nth=-1 >> .app-answer", { timeout: 30000 });
  const rateText = await page.textContent(".msg.assistant >> nth=-1");
  ok(rateText.includes("Selic 13,75% ao ano") && rateText.includes("IPCA 4,63% em 12 meses") && cloudBodies.length === beforeRates,
    `a Selic do dia vem do Banco Central, sem IA (${rateText.slice(0, 120).trim()})`);

  // A internet cai no meio da resposta: o Otávio responde com as contas do app
  // (sem IA), não fica em "Pensando…" e não guarda a resposta pela metade.
  await page.fill("textarea[name=message]", "E se a internet caiu?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:has-text('A IA não respondeu agora') .app-answer", { timeout: 30000 });
  const savedChat = JSON.stringify(await page.evaluate(async () => (await import("/static/js/cloud-ai.js")).loadChat()));
  ok(await page.locator(".msg.pending").count() === 0 && !(await page.textContent(".messages")).includes("Metade da resp") && !savedChat.includes("Metade da resp") &&
    (await page.textContent(".msg.assistant >> nth=-1")).includes("Resumo de"),
    `internet caindo no meio do chat: resposta sem IA, sem "Pensando…" e sem resposta pela metade`);
  const why = await page.textContent(".msg.assistant >> nth=-1 >> .app-answer");
  ok(/A IA na nuvem não respondeu: (a conexão com a IA caiu no meio da resposta: tente de novo|não deu para falar com a IA: confira a internet)\./.test(why) && await page.locator(".msg.assistant >> nth=-1 >> [data-retry]").count() === 1,
    `a resposta sem IA explica a falha sem texto técnico e oferece tentar de novo (${why.trim()})`);
  const askedBefore = await page.locator(".msg.user:has-text('E se a internet caiu?')").count();
  await page.click(".msg.assistant >> nth=-1 >> [data-retry]");
  await page.waitForFunction((n) => document.querySelectorAll(".msg.user").length && [...document.querySelectorAll(".msg.user")].filter((m) => m.textContent.includes("E se a internet caiu?")).length === n + 1 && !document.querySelector(".msg.pending"), askedBefore, { timeout: 30000 });
  ok(await page.locator(".msg.assistant >> nth=-1 >> [data-retry]").count() === 1, "\"Tentar de novo com a IA\" manda a mesma pergunta outra vez");

  // O grátis do finan_rich no limite: resposta sem IA e o caminho para a chave grátis da pessoa.
  await page.evaluate(async (port) => { // a configuração com a chave fica guardada no próprio app (a chave cifrada não passa bem pelo teste)
    const db = await import("/static/js/db.js");
    await db.setMeta("cloud-ai-antes", await db.getMeta("cloud-ai"));
    await db.setMeta("cloud-ai", { preset: "finan", model: "auto", baseUrl: `http://127.0.0.1:${port}` });
  }, CLOUD_PORT);
  await page.goto(`${APP}/chat`);
  await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
  await page.fill("textarea[name=message]", "Acabou o limite do grátis?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant .notice:has-text('chave grátis') a[href='/configuracoes#ia-nuvem']", { timeout: 30000 });
  ok((await page.textContent(".msg.assistant >> nth=-1")).includes("A IA não respondeu agora") && await page.locator(".msg.assistant >> nth=-1 >> [data-retry]").count() === 0,
    "grátis no limite: resposta sem IA e aviso com o caminho para a própria chave (sem \"tentar de novo\", que não adiantaria)");
  await page.evaluate(async () => { const db = await import("/static/js/db.js"); await db.setMeta("cloud-ai", await db.getMeta("cloud-ai-antes")); });
  await page.goto(`${APP}/chat`);
  await page.waitForSelector("form[data-form=ask]", { timeout: 20000 });
  await page.fill("textarea[name=message]", "Oi");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:has-text('Oi!')", { timeout: 30000 });
  ok(await page.locator(".msg.error").count() === 0, "depois da queda, a próxima pergunta funciona");
  ok(cloudBodies.at(-1).tools.length === 0 && !cloudBodies.at(-1).messages[0].content.includes("Ferramentas:"),
    "conversa vai para a IA sem ferramentas: o pedido fica menor");

  // Resposta imediata: os números do app aparecem na hora e a resposta da IA chega embaixo.
  await page.fill("textarea[name=message]", "Por que demora tanto?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.pending .numbers:has-text('Os números do app'):has-text('Resumo de')", { timeout: 10000 });
  ok(!(await page.textContent(".messages")).includes("Resposta demorada") && await page.locator(".msg.pending .thinking").count() === 1,
    "pela nuvem, os números do app aparecem antes da resposta da IA, com o pensando embaixo");
  await page.waitForSelector(".msg.assistant:not(.pending):has-text('Resposta demorada')", { timeout: 30000 });
  ok(await page.locator(".msg.assistant >> nth=-1 >> .numbers").count() === 1 && await page.locator(".msg.assistant >> nth=-1 >> table td.num:has-text('R$ 250,00')").count() === 1,
    "a resposta da IA chega embaixo do cartão, que continua; a tabela do markdown vira tabela");
  await page.click(".msg.assistant >> nth=-1 >> .numbers summary");
  await page.evaluate(() => { document.querySelector(".messages").dataset.antes = "1"; });
  await page.click(".team-member[data-agent=otavio]"); // redesenha a tela
  await page.waitForFunction(() => !document.querySelector(".messages").dataset.antes);
  ok(await page.locator(".msg.assistant >> nth=-1 >> details.numbers[open]").count() === 1, "o cartão que a pessoa abriu continua aberto quando a tela é redesenhada");

  // O time: o Otávio responde e, como o assunto é gasto, oferece passar para a
  // Lia; com ela, a IA recebe a voz e só as ferramentas de gastos.
  ok((await page.textContent(".msg.assistant >> nth=-1")).includes("Otávio · Organização e dívidas") && await page.getAttribute(".team-member[data-agent=otavio]", "aria-pressed") === "true",
    "sem escolher ninguém, quem responde é o Otávio");
  await page.fill("textarea[name=message]", "Por que gastei tanto com delivery?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".handoff:has-text('Isso é com Lia (Hábitos e orçamento)')", { timeout: 30000 });
  await page.click("[data-handoff]");
  await page.waitForSelector(".msg.assistant:not(.pending):has-text('Lia · Hábitos e orçamento')", { timeout: 30000 }); // a pendente já tem o nome
  const toLia = cloudBodies.at(-1);
  // Pergunta de gasto vai com as ferramentas de busca; conselho, sem nenhuma (o pedido fica menor).
  ok(toLia.messages[0].content.includes("Você é a Lia") && toLia.tools.join() === "buscar_lancamentos,alterar_lancamento,apagar_lancamento" &&
    await page.getAttribute(".team-member[data-agent=lia]", "aria-pressed") === "true" && await page.locator(".handoff").count() === 0,
    `trocar para a Lia muda a voz, e a pergunta de gasto leva só as ferramentas de busca (${toLia.tools})`);
  // Sugestão com resposta pronta: o app responde sem chamar a IA.
  const calls = cloudBodies.length;
  await page.fill("textarea[name=message]", "Quanto ainda posso gastar?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant >> nth=-1 >> .app-answer:has-text('Resposta do app, sem IA.')", { timeout: 30000 });
  ok(cloudBodies.length === calls, "pergunta pronta da Lia: resposta do app, sem chamar a IA");
  const liaText = await page.locator(".msg.assistant").last().innerText();
  // O salário do guia entra no dia 5: antes dele não há renda no mês. A resposta segue a conta do app
  // e a regra do Início: com dívida, cartão em aberto ou sem renda no mês, vem o motivo, não o valor.
  const [income, home] = await page.evaluate(async () => {
    const f = await import("/static/js/finance.js"), ui = await import("/static/js/ui.js");
    const ledger = await (await import("/static/js/db.js")).loadLedger();
    return [f.insights(ledger, ui.today()).incomeCents, f.home(ledger, ui.today())];
  });
  ok(!income ? liaText.includes("Ainda não há renda neste mês") && liaText.includes("Lance a entrada")
    : !home.estimateAvailable ? liaText.includes("Sem estimativa por enquanto") && liaText.includes(home.estimateReason) && !liaText.includes("Ainda cabe no mês")
    : liaText.includes("Ainda cabe no mês") || liaText.includes("já passou da renda"),
    `a Lia diz quanto cabe pela regra do Início (${!income ? "sem renda" : home.estimateAvailable ? "com estimativa" : "sem estimativa: " + home.estimateReason}): ${liaText.replace(/\s+/g, " ").slice(0, 200)}`);
  await page.reload();
  await page.waitForSelector(".team-member[data-agent=lia][aria-pressed=true]", { timeout: 20000 });
  ok((await page.getAttribute("textarea[name=message]", "placeholder")).includes("Lia") && (await page.textContent(".messages")).includes("Otávio · Organização e dívidas"),
    "a escolha fica guardada e cada resposta antiga mostra quem respondeu");
  // "Perguntar para Tito" no Painel: o Consultor abre com o Tito e a pergunta já escrita.
  await page.evaluate(() => {
    const a = Object.assign(document.createElement("a"), { id: "ir-tito", textContent: "Perguntar para Tito", href: "/chat?agente=tito&pergunta=" + encodeURIComponent("Minhas metas estão no ritmo?") });
    document.querySelector("main").append(a);
  });
  await page.click("#ir-tito");
  await page.waitForSelector(".team-member[data-agent=tito][aria-pressed=true]");
  ok(await page.inputValue("textarea[name=message]") === "Minhas metas estão no ritmo?" && page.url() === `${APP}/chat` &&
    await page.evaluate(() => document.activeElement?.name) === "message", "no app, o link do Painel abre o Consultor com o Tito e a pergunta já escrita");
  await page.click(".team-member[data-agent=otavio]");
  await page.waitForSelector(".team-member[data-agent=otavio][aria-pressed=true]");

  // A IA dentro do celular saiu (11/2026): quem tinha baixado o modelo (pasta "cache"
  // do armazenamento do app) recebe o espaço de volta ao abrir, e a opção some dos Ajustes.
  // (O WebKit do Playwright não abre esse armazenamento num contexto de teste: lá, só a opção.)
  const opfs = await page.evaluate(async () => {
    try { await (await navigator.storage.getDirectory()).getDirectoryHandle("cache", { create: true }); return true; } catch { return false; }
  });
  await page.goto(`${APP}/configuracoes`);
  if (opfs) {
    await page.waitForFunction(async () => {
      try { await (await navigator.storage.getDirectory()).getDirectoryHandle("cache"); return false; } catch { return true; }
    }, null, { timeout: 10000 });
  }
  ok(await page.locator("#ia-local, [data-action=local-download]").count() === 0,
    opfs ? "o modelo da antiga IA dentro do celular é apagado e a opção não aparece mais" : "a opção da antiga IA dentro do celular não aparece mais (sem OPFS neste navegador)");

  // Link de pareamento (QR code) abre Ajustes preenchido, sem conectar sozinho.
  const code = await newPairingCode();
  ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code || ""), `computador mostra o código de pareamento (${code})`);
  await page.goto(`${APP}/configuracoes?` + new URLSearchParams({ url: `127.0.0.1:${PORT}`, codigo: "ERRADO22" }));
  await page.waitForSelector("form[data-form=pair]");
  ok(await page.inputValue("input[name=url]") === `127.0.0.1:${PORT}`, "link de pareamento preenche o endereço");
  ok(await page.isVisible("text=Confira se o endereço"), "pede para conferir o endereço antes de conectar");
  await page.click("form[data-form=pair] button");
  await page.waitForSelector(".flash.err");
  ok((await page.textContent(".flash.err")).includes("código errado"), "código errado é recusado com mensagem clara");

  await page.fill("input[name=code]", code.toLowerCase());
  await page.click("form[data-form=pair] button");
  await page.waitForSelector("text=Conectado a", { timeout: 15000 });
  await waitStatus(page, "ok");
  ok(true, "pareou com o código e sincronizou");
  ok((await (await fetch(`${B}/configuracoes`)).text()).includes("Pixel 7"), "computador lista o aparelho pareado pelo nome");
  {
    const recs = await serverRecords();
    const cats = recs.filter((r) => r.name && r.bucket && !r.deleted);
    const feira = recs.find((r) => r.description === "Feira (só celular)");
    ok(cats.length === 15 && feira && !feira.categoryId.startsWith("padrao-") && cats.some((c) => c.id === feira.categoryId),
      `ao parear, o que foi feito só no celular vai para o computador sem duplicar categorias (${cats.length} categorias)`);
    await page.evaluate(() => window.finanSync());
    const phoneCats = await page.evaluate(async () => (await import("/static/js/db.js")).loadLedger().then((l) => l.categories.filter((c) => !c.deleted).length));
    ok(phoneCats === 15, `o celular também fica sem categorias repetidas (${phoneCats})`);
  }

  // Dados vão e voltam com o token do aparelho.
  await page.click("nav.tabs a[href='/lancamentos']");
  await page.waitForSelector("form[data-form=transaction]", { state: "attached", timeout: 20000 });
  await addTransaction(page, "Mercado (app)", "250");
  await page.evaluate(() => window.finanSync());
  ok((await serverRecords()).some((r) => r.description === "Mercado (app)" && r.amountCents === 25000), "lançamento do app chegou ao computador");

  // Offline: o computador desliga; o app continua e envia depois.
  await stopServer();
  await addTransaction(page, "Padaria (offline)", "12,50");
  await waitStatus(page, "offline");
  await page.reload();
  await page.waitForSelector("td:has-text('Padaria (offline)')", { timeout: 20000 });
  ok(true, "sem o computador, o app abre com os dados e guarda o que é novo");
  await startServer();
  await page.evaluate(() => window.finanSync());
  await waitStatus(page, "ok");
  ok((await serverRecords()).some((r) => r.description === "Padaria (offline)"), "ao reconectar, o lançamento offline chegou ao computador");

  // Consultor dentro do app: fala com a IA do computador pelo token.
  ok(await page.locator("nav.tabs a[href='/chat']").isHidden(), "no celular, Consultor fica dentro do Mais, não nas abas principais");
  await page.getByRole("button", { name: "Mais", exact: true }).click();
  await page.waitForSelector("body.menu-open nav.tabs a[href='/chat']");
  ok(await page.locator("[data-menu]").getAttribute("aria-expanded") === "true", "Mais informa que o menu está aberto");
  // O item da página atual no menu aberto precisa ser legível nos dois temas (no escuro ficava
  // amarelo sobre amarelo: o texto sumia).
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(600); // as cores têm transição
    const [text, back] = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector("body.menu-open .tabs a[aria-current=page]"));
      return [s.color, s.backgroundColor];
    });
    ok(text !== back, `menu aberto, tema ${theme}: o item atual não some no próprio fundo (${text} sobre ${back})`);
  }
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  await page.click("nav.tabs a[href='/chat']");
  await page.waitForSelector("form[data-form=ask]", { timeout: 15000 });
  ok(await page.locator("body.menu-open").count() === 0 && await page.locator("[data-menu]").getAttribute("aria-expanded") === "false",
    "Mais abre o menu e tocar em Consultor fecha o menu ao entrar na conversa");
  await page.fill("textarea[name=message]", "Quanto gastei com mercado?");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant >> nth=-1 >> .app-answer", { timeout: 20000 });
  ok((await page.textContent(".msg.assistant >> nth=-1")).includes("Gastos com Mercado"), "pelo computador, a pergunta de número também sai do app, sem IA");
  await page.click(".msg.assistant >> nth=-1 >> [data-retry]:has-text('Perguntar à IA')");
  await page.waitForSelector(".msg.assistant:has-text('Você gastou R$ 250,00')", { timeout: 20000 });
  ok(true, "consultor responde dentro do app (IA do computador, com o token), pelo \"Perguntar à IA\"");
  await page.click(".msg.assistant [data-save]");
  await page.waitForSelector(".flash.ok:has-text('Resposta salva em Notas')");
  await page.goto(`${APP}/notas`);
  await page.waitForSelector(".note:has-text('Consultor: Quanto gastei com mercado?')", { timeout: 10000 });
  ok(true, "resposta do consultor salva como nota");

  // Consultor com ferramentas: busca lançamentos e propõe um lançamento, que só
  // entra depois do "Adicionar".
  await page.getByRole("button", { name: "Mais", exact: true }).click();
  await page.waitForSelector("body.menu-open nav.tabs a[href='/chat']");
  await page.click("nav.tabs a[href='/chat']");
  await page.waitForSelector("form[data-form=ask]", { timeout: 15000 });
  await page.fill("textarea[name=message]", "Procura os gastos na padaria");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".msg.assistant:has-text('Pela busca: 1 lançamento (em ')", { timeout: 20000 });
  ok((await page.textContent(".msg.assistant >> nth=-1")).includes("Saídas: R$ 12,50"), "consultor busca lançamentos pela ferramenta (padaria: R$ 12,50)");
  await page.fill("textarea[name=message]", "Lança 30 reais de cinema");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".proposal:has-text('Cinema')", { timeout: 20000 });
  ok(/R\$\s30,00/.test(await page.textContent(".proposal")) && !(await serverRecords()).some((r) => r.description === "Cinema"),
    "consultor propõe o lançamento, que ainda não foi gravado");
  await page.click(".proposal button");
  await page.waitForSelector(".proposal button:has-text('Adicionado')", { timeout: 10000 });
  await page.evaluate(() => window.finanSync());
  const cinema = (await serverRecords()).find((r) => r.description === "Cinema");
  ok(cinema?.amountCents === 3000 && cinema.kind === "saida", "depois do Adicionar, o lançamento entra e chega ao computador");

  // Apagar e criar meta pelo chat, também só com o toque no botão.
  await page.fill("textarea[name=message]", "Apaga o cinema");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".proposal:has-text('Apagar: ') button:has-text('Apagar')", { timeout: 20000 });
  await page.click(".proposal:has-text('Apagar: ') button");
  await page.waitForSelector(".proposal button:has-text('Apagado')", { timeout: 10000 });
  await page.fill("textarea[name=message]", "Cria uma meta de viagem");
  await page.click("form[data-form=ask] button");
  await page.waitForSelector(".proposal:has-text('Nova meta: Viagem')", { timeout: 20000 });
  await page.click(".proposal:has-text('Nova meta') button");
  await page.waitForSelector(".proposal:has-text('Nova meta') button:has-text('Adicionado')", { timeout: 10000 });
  await page.evaluate(() => window.finanSync());
  const after = await serverRecords();
  ok(after.find((r) => r.description === "Cinema")?.deleted === true && after.some((r) => r.name === "Viagem" && r.targetCents === 600000 && r.deadline === "2027-06"),
    "pelo chat, apagou o lançamento e criou a meta (depois do toque)");
  await page.reload();
  await page.waitForSelector(".proposal", { timeout: 20000 });
  const cards = await page.locator(".proposal button").allTextContents();
  ok(cards.join("|") === "Adicionado ✓|Apagado ✓|Adicionado ✓", `os cartões continuam na conversa depois de recarregar, marcados como feitos (${cards.join(" | ")})`);

  // No app de verdade, o fetch até o computador é o CapacitorHttp, que ignora o cancelamento:
  // sem como parar de fato, o botão "Parar" não aparece.
  await page.goto(`${APP}/chat`);
  await page.waitForSelector("form[data-form=ask]", { timeout: 15000 });
  await page.fill("textarea[name=message]", "Me conta uma história sem pressa");
  await page.click("form[data-form=ask] button.send");
  await page.waitForSelector(".msg.pending");
  await page.waitForTimeout(500);
  ok(await page.locator("[data-stop]").count() === 0 && await page.locator("form[data-form=ask] .send").isDisabled(),
    "pelo computador pareado, não aparece um \"Parar\" que não pararia nada");
  await page.waitForSelector(".msg.assistant:has-text('Sem pressa, aqui está')", { timeout: 30000 });

  // Bloqueio do app com a senha (sem biometria no navegador de teste).
  await page.goto(`${APP}/configuracoes`);
  await page.waitForSelector("#bloqueio input[data-action=lock]:not([disabled])", { timeout: 15000 });
  await page.check("#bloqueio input[data-action=lock]");
  await page.fill("form[data-form=lock-pin] input[name=pin]", "1234");
  await page.fill("form[data-form=lock-pin] input[name=confirm]", "1235");
  await page.click("form[data-form=lock-pin] button[type=submit]");
  await page.waitForSelector(".flash.err:has-text('não são iguais')");
  await page.fill("form[data-form=lock-pin] input[name=confirm]", "1234");
  await page.click("form[data-form=lock-pin] button[type=submit]");
  await page.waitForSelector(".flash:has-text('Bloqueio ligado')");
  await page.reload();
  await page.waitForSelector(".app-lock form[data-lock=pin]", { timeout: 15000 });
  ok(await page.locator("main").evaluate((m) => getComputedStyle(m).visibility) === "hidden", "com o bloqueio ligado, o app abre bloqueado e esconde os dados");
  await page.fill(".app-lock input[name=pin]", "0000");
  await page.click(".app-lock button[type=submit]");
  await page.waitForSelector(".app-lock .lock-msg:has-text('Senha errada')");
  await page.fill(".app-lock input[name=pin]", "1234");
  await page.click(".app-lock button[type=submit]");
  await page.waitForSelector(".app-lock", { state: "detached", timeout: 15000 });
  ok(await page.locator("main").evaluate((m) => getComputedStyle(m).visibility) === "visible", "senha errada é recusada; a certa desbloqueia");
  // Volta do segundo plano: menos de 1 minuto fora segue aberto; mais que isso pede de novo.
  const awayFor = (ms) => page.evaluate((ms) => {
    const hidden = (v) => Object.defineProperty(document, "hidden", { configurable: true, get: () => v });
    hidden(true);
    document.dispatchEvent(new Event("visibilitychange"));
    const real = Date.now;
    Date.now = () => real() + ms;
    hidden(false);
    document.dispatchEvent(new Event("visibilitychange"));
    setTimeout(() => { Date.now = real; }, 1000);
  }, ms);
  await awayFor(20_000);
  await page.waitForTimeout(300);
  ok(await page.locator(".app-lock").count() === 0, "20 s fora do app: volta sem pedir a senha");
  await page.waitForTimeout(1000);
  await awayFor(61_000);
  await page.waitForSelector(".app-lock form[data-lock=pin]", { timeout: 15000 });
  ok(await page.locator("main").evaluate((m) => getComputedStyle(m).visibility) === "hidden", "mais de 1 minuto fora do app: pede a senha de novo e esconde os dados");
  await page.fill(".app-lock input[name=pin]", "1234");
  await page.click(".app-lock button[type=submit]");
  await page.waitForSelector(".app-lock", { state: "detached", timeout: 15000 });
  page.once("dialog", (d) => d.accept());
  await page.uncheck("#bloqueio input[data-action=lock]");
  await page.waitForSelector(".flash:has-text('Bloqueio desligado')");
  await page.reload();
  await page.waitForSelector("#bloqueio", { timeout: 15000 });
  ok(await page.locator(".app-lock").count() === 0, "bloqueio desligado: o app abre direto");
  ok(!logs.some((l) => /Content.Security.Policy|Refused to/i.test(l)), `a política de segurança (CSP) não bloqueou nada no app ${JSON.stringify(logs.filter((l) => /Refused to/i.test(l)))}`);

  // Desconectado no computador: o app avisa para parear de novo.
  await form("/configuracoes/aparelhos/remover", { id: "1" });
  await page.evaluate(() => window.finanSync());
  await waitStatus(page, "login");
  ok((await page.textContent("#sync-status")) === "Pareie de novo", "aparelho removido no computador pede novo pareamento");

  // Pareia de novo lendo o QR code com a câmera (jsQR). A "câmera" é um
  // canvas com a imagem do QR que o computador mostra.
  await form("/configuracoes/parear", {});
  const qr = (await (await fetch(`${B}/configuracoes`)).text()).match(/<img src="(data:image\/png;base64,[^"]+)" alt="QR code para parear o app"/)?.[1]?.replaceAll("&#43;", "+").replaceAll("&#x2b;", "+");
  ok(!!qr, "computador mostra o QR code de pareamento");
  await page.addInitScript((src) => {
    Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices), "getUserMedia", { configurable: true, value: async () => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: 480, height: 480 });
      const g = canvas.getContext("2d");
      const draw = () => { g.fillStyle = "#fff"; g.fillRect(0, 0, 480, 480); g.drawImage(img, 60, 60, 360, 360); };
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(10);
    } });
  }, qr);
  await page.goto(`${APP}/configuracoes`);
  await page.click("summary:has-text('Conectar a outro computador')");
  await page.click("[data-action=scan]");
  await page.waitForSelector("text=Conectado a", { timeout: 15000 });
  await waitStatus(page, "ok");
  ok(await page.locator(".qr-overlay").count() === 0, "leu o QR code pela câmera, fechou a câmera e pareou de novo");

  // O mesmo no consultor do computador (tela do navegador).
  const desk = await browser.newPage();
  listen(desk, "consultor no computador");
  await desk.goto(`${B}/chat`);
  await desk.waitForSelector(".proposal");
  const before = await desk.locator(".proposal").count(); // os da conversa do celular também aparecem aqui
  await desk.fill("textarea[name=message]", "Lança 30 reais de cinema");
  await desk.click("form[data-form=ask] button");
  await desk.waitForFunction((n) => document.querySelectorAll(".proposal").length > n, before, { timeout: 20000 });
  const fresh = desk.locator(".proposal >> nth=-1");
  await fresh.locator("button").click();
  await fresh.locator("button:has-text('Adicionado')").waitFor({ timeout: 10000 });
  await desk.evaluate(() => window.finanSync());
  ok((await serverRecords()).filter((r) => r.description === "Cinema" && !r.deleted).length === 1, "no computador, o Adicionar da proposta também lança");
  ok(await desk.locator(".msg.assistant >> nth=-1 >> .msg-who").textContent() === "Otávio · Organização e dívidas" && await desk.locator(".team-member").count() === 3,
    "no computador, o chat mostra o time e quem respondeu");
  await desk.fill("textarea[name=message]", "Por que demora tanto?");
  await desk.click("form[data-form=ask] button");
  await desk.waitForSelector(".msg.pending .numbers:has-text('Os números do app'):has-text('Resumo de')", { timeout: 10000 });
  ok(!(await desk.textContent(".messages")).includes("Resposta demorada") && await desk.locator(".msg.pending .thinking").count() === 1,
    "no computador, os números do app chegam antes da resposta da IA");
  await desk.waitForSelector(".msg.assistant:not(.pending):has-text('Resposta demorada')", { timeout: 20000 });
  ok(await desk.locator(".msg.assistant >> nth=-1 >> .numbers").count() === 1 && await desk.locator(".msg.assistant >> nth=-1 >> table").count() === 1,
    "no computador, a resposta da IA chega embaixo do cartão dos números");
  await desk.click(".team-member[data-agent=lia]");
  await desk.fill("textarea[name=message]", "Quanto ainda posso gastar?");
  await desk.click("form[data-form=ask] button");
  await desk.waitForFunction(() => { const m = [...document.querySelectorAll(".msg.assistant")].at(-1); return m && !m.classList.contains("pending") && m.querySelector(".msg-who")?.textContent.includes("Lia"); }, null, { timeout: 20000 });
  ok(await desk.locator(".msg.assistant >> nth=-1 >> .app-answer").count() === 1, "no computador, a pergunta pronta vem marcada como resposta do app");
  await desk.reload();
  await desk.waitForSelector(".team-member[data-agent=lia][aria-pressed=true]");
  ok((await desk.locator(".msg.assistant >> nth=-1 >> .msg-who").textContent()) === "Lia · Hábitos e orçamento" && (await desk.getAttribute("textarea[name=message]", "placeholder")).includes("Lia"),
    "no computador, a resposta fica da Lia e a escolha é lembrada");
  ok(await desk.locator(".msg.assistant >> nth=-1 >> .app-answer").count() === 1 && await desk.locator(".msg.assistant >> nth=-1 >> .numbers").count() === 0 &&
    await desk.locator(".msg.assistant >> nth=-1 >> [data-retry]:has-text('Perguntar à IA')").count() === 1,
    "no computador, ao recarregar, a resposta do app continua marcada, sem cartão à parte, e com \"Perguntar à IA\"");
  ok(await desk.locator(".msg.assistant:has-text('Resposta demorada') >> details.numbers:not([open]):has-text('Resumo de')").count() === 1,
    "no computador, ao recarregar, o cartão dos números volta recolhido em cima da resposta");
  // Falta o modelo no Ollama: o aviso oferece o que já está baixado e volta pronto ao Consultor.
  await form("/configuracoes", { preset: "ollama", base_url: `http://127.0.0.1:${OLLAMA_PORT}`, model: "qwen3:4b" });
  await desk.goto(`${B}/chat`);
  await desk.click(".notice.warn:has-text('O modelo qwen3:4b ainda não foi baixado') button:has-text('Usar qwen3.5:9b')");
  await desk.waitForSelector(".flash.ok:has-text('Configuração da IA salva.')");
  await desk.waitForSelector("form[data-form=ask]");
  ok(await desk.locator(".notice.warn").count() === 0 && (await desk.textContent(".ai-state")).includes("qwen3.5:9b") && (await desk.textContent(".chat-where")).includes("A IA roda neste computador"),
    "no computador, sem o modelo, o Consultor oferece usar o já baixado e volta com a IA pronta");

  // Open Finance no app sem computador: o Client Secret vai para o cofre do
  // sistema (falso aqui) e a busca sai do próprio celular direto para a Pluggy.
  const ofCtx = await browser.newContext({ ...devices["Pixel 7"] });
  await ofCtx.addInitScript(() => {
    // O cofre de verdade sobrevive à troca de tela; o falso guarda no localStorage.
    const load = () => JSON.parse(localStorage.getItem("cofre-falso") || "{}");
    const put = (s) => localStorage.setItem("cofre-falso", JSON.stringify(s));
    window.__vault = () => load();
    window.Capacitor = { Plugins: { NativeBiometric: {
      setData: async ({ key, value }) => put({ ...load(), [key]: value }),
      getData: async ({ key }) => { const s = load(); if (!(key in s)) throw new Error("vazio"); return { value: s[key] }; },
      deleteData: async ({ key }) => { const s = load(); delete s[key]; put(s); },
    }, BankNotifications: {
      status: async () => ({ enabled: true }),
      openSettings: async () => {},
      drain: async () => ({ items: localStorage.getItem("drenado") ? [] : (localStorage.setItem("drenado", "1"), [
        { id: "com.nu.production|1", time: Date.now(), text: "Compra aprovada. Compra de R$ 32,40 APROVADA em PADARIA REAL para o cartão com final 1234." },
        { id: "com.nu.production|2", time: Date.now(), text: "Aproveite! Cashback de R$ 10,00" },
      ]) }),
    } } };
  });
  const pluggyAuth = [];
  await ofCtx.route("https://api.pluggy.ai/**", (route) => {
    const req = route.request();
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Content-Type": "application/json" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(req.url());
    if (url.pathname === "/auth") { pluggyAuth.push(req.postDataJSON()); return route.fulfill({ headers, body: '{"apiKey":"k"}' }); }
    if (url.pathname === "/accounts") return route.fulfill({ headers, body: '{"results":[{"id":"c1","type":"CREDIT","name":"Cartão","marketingName":"Nubank","number":"4321"}]}' });
    return route.fulfill({ headers, body: JSON.stringify({ next: null, results: [{ id: "n1", description: "Padaria do Zé", amount: 18.9, date: `${url.searchParams.get("dateFrom")}T09:00:00.000Z`, type: "DEBIT", status: "POSTED" }] }) });
  });
  const of = await ofCtx.newPage();
  listen(of, "Open Finance no app");
  await of.goto(`${APP}/configuracoes`);
  await of.click("[data-action=solo]");
  await of.waitForSelector("form[data-form=transaction]", { state: "attached", timeout: 20000 });
  await of.goto(`${APP}/configuracoes`);
  await of.waitForSelector("form[data-form=open-finance]");
  await of.fill("form[data-form=open-finance] input[name=client_id]", "id-do-app");
  await of.fill("form[data-form=open-finance] input[name=client_secret]", "segredo-do-app");
  await of.fill("form[data-form=open-finance] textarea[name=items]", "item-9");
  await of.click("form[data-form=open-finance] button[type=submit]");
  await of.waitForSelector("text=Open Finance salvo");
  const saved = await of.evaluate(async () => [window.__vault()["pluggy-secret"], JSON.stringify(await (await import("/static/js/db.js")).getMeta("pluggy", null))]);
  ok(saved[0] === "segredo-do-app" && !saved[1].includes("segredo"), "Client Secret no cofre do sistema, não no banco do app");
  await of.goto(`${APP}/importar`);
  await of.click("form[data-form=openfinance] button[type=submit]");
  await of.click("[data-bank='0']", { timeout: 30000 });
  await of.waitForSelector(".import-table input[value='Padaria do Zé']");
  ok(pluggyAuth[0]?.clientSecret === "segredo-do-app" && (await of.textContent(".import-table")).includes("R$ 18,90"), "no app, a busca vai do celular direto para a Pluggy");

  // Notificações do banco: a compra vira lançamento a revisar; a propaganda, não.
  await of.goto(`${APP}/importar`);
  await of.click("[data-action=bank-notes]");
  await of.waitForSelector(".import-table input[value='PADARIA REAL']");
  ok(await of.locator(".import-table tbody tr").count() === 1 && (await of.textContent(".import-table")).includes("R$ 32,40"), "notificação de compra do banco vira lançamento para revisar");
  await of.locator(".import-table select[data-field=categoryId]").selectOption({ index: 1 });
  await of.click("[data-action=import]");
  await of.waitForSelector("td:has-text('PADARIA REAL')");
  ok(JSON.stringify(await of.evaluate(async () => (await import("/static/js/db.js")).getMeta("bank-notes", null))) === "[]", "depois de importar, o texto das notificações sai do aparelho");
  // Com o cofre do sistema, o token do pareamento fica nele, não no banco do app;
  // um token antigo em texto passa para o cofre na próxima abertura.
  await of.goto(`${APP}/configuracoes?` + new URLSearchParams({ url: `127.0.0.1:${PORT}`, codigo: await newPairingCode() }));
  await of.click("form[data-form=pair] button[type=submit]");
  await of.waitForSelector("text=Conectado a", { timeout: 15000 });
  const vaulted = async () => of.evaluate(async () => [await (await import("/static/js/db.js")).getMeta("server", null), window.__vault()["server-token"]]);
  let [meta, inVault] = await vaulted();
  ok(!meta.token && meta.vault && inVault?.length > 20, "token do pareamento no cofre do sistema, não no banco do app");
  await of.evaluate(async (t) => {
    const db = await import("/static/js/db.js");
    const { vault, ...s } = await db.getMeta("server", null);
    await db.setMeta("server", { ...s, token: t }); // como guardava a versão anterior
    await window.Capacitor.Plugins.NativeBiometric.deleteData({ key: "server-token" });
  }, inVault);
  await of.reload();
  await waitStatus(of, "ok");
  [meta, inVault] = await vaulted();
  ok(!meta.token && meta.vault && inVault?.length > 20, "token antigo em texto passa para o cofre e a sincronização continua");
  await ofCtx.close();

  // Lembretes do time no celular (plugin de notificações falso): Otávio avisa
  // o vencimento, Lia toda segunda e Tito no dia do salário; o toque abre a tela.
  const remCtx = await browser.newContext({ ...devices["Pixel 7"] });
  await remCtx.addInitScript(() => {
    const load = () => JSON.parse(localStorage.getItem("notif-falsas") || "[]");
    const put = (n) => localStorage.setItem("notif-falsas", JSON.stringify(n));
    window.__notifs = load;
    window.__tap = null;
    window.Capacitor = { Plugins: { LocalNotifications: {
      checkPermissions: async () => ({ display: "granted" }),
      requestPermissions: async () => ({ display: "granted" }),
      getPending: async () => ({ notifications: load() }),
      cancel: async ({ notifications }) => put(load().filter((n) => !notifications.some((c) => c.id === n.id))),
      schedule: async ({ notifications }) => put([...load(), ...notifications]),
      addListener: (name, fn) => { if (name === "localNotificationActionPerformed") window.__tap = fn; },
    } } };
  });
  const rem = await remCtx.newPage();
  listen(rem, "lembretes");
  rem.on("dialog", (d) => d.accept());
  await rem.goto(`${APP}/`);
  await rem.click(".first-run [data-action=solo]"); // "Começar a usar" das boas-vindas
  await rem.waitForSelector(".welcome-empty", { timeout: 20000 });
  ok(new URL(rem.url()).pathname === "/", "Começar a usar cria as categorias no celular e abre o Painel guiado");
  await rem.waitForSelector("main h1", { timeout: 20000 });
  await rem.evaluate(async () => {
    const db = await import("/static/js/db.js");
    const f = await import("/static/js/finance.js");
    const now = Date.now();
    const renda = (await db.loadLedger()).categories.find((c) => c.bucket === "renda");
    await db.saveLocal("debt", f.validate("debt", { id: "d-lembrete", updatedAt: now, name: "Cartão", balanceCents: 100000, monthlyRateBp: 1000, minPaymentCents: 20000, dueDay: 12 }));
    await db.saveLocal("goal", f.validate("goal", { id: "g-lembrete", updatedAt: now, name: "Viagem", targetCents: 500000, savedCents: 0, startDate: "2026-01-01" }));
    await db.saveLocal("account", f.validate("account", { id: "a-lembrete", updatedAt: now, name: "Nubank", kind: "cartao", initialCents: -50000, closingDay: 3, dueDay: 10 }));
    await db.saveLocal("recurring", f.validate("recurring", { id: "r-lembrete", updatedAt: now, kind: "entrada", description: "Salário", amountCents: 400000, categoryId: renda.id, day: 5, start: "2026-01" }));
  });
  await rem.reload();
  await rem.waitForFunction(() => window.__notifs().length >= 4, null, { timeout: 20000 });
  const notifs = await rem.evaluate(() => window.__notifs());
  const by = (who) => notifs.find((n) => n.title.startsWith(who + ":"));
  const invoice = notifs.find((n) => n.title === "Otávio: fatura Nubank vence dia 10");
  ok(invoice?.schedule.on.day === 8 && invoice.extra.link === "/contas", "Otávio avisa a fatura do cartão dois dias antes");
  ok(by("Otávio")?.title === "Otávio: Cartão vence dia 12" && by("Otávio").schedule.on.day === 10 && by("Otávio").extra.link === "/dividas",
    "Otávio avisa o vencimento dois dias antes");
  ok(by("Lia")?.schedule.on.weekday === 2 && by("Lia").schedule.on.hour === 9 && by("Lia").extra.link === "/analise",
    "Lia avisa toda segunda, às 9h, e leva à Análise");
  // Com dívida em aberto, o dia do salário leva ao plano do mês, num aviso só.
  const payday = notifs.filter((n) => n.id === 7301);
  ok(payday.length === 1 && payday[0].title === "Otávio: dia do salário, veja o plano do mês" && payday[0].schedule.on.day === 5 && payday[0].extra.link === "/dividas" && !by("Tito"),
    "com dívida, o aviso do dia do salário abre o plano do mês");
  ok(notifs.every((n) => n.isExactNotification === false), "os lembretes não pedem alarme exato (o Android abriria a tela de alarmes sem explicação)");
  await rem.evaluate(() => window.__tap({ notification: { extra: { link: "/metas" } } }));
  await rem.waitForFunction(() => location.pathname === "/metas");
  ok(true, "tocar na notificação abre a tela certa");
  // Dívida quitada: o dia do salário volta a ser o balanço das metas.
  await rem.evaluate(async () => {
    const db = await import("/static/js/db.js");
    const f = await import("/static/js/finance.js");
    const debt = (await db.loadLedger()).debts.find((d) => d.id === "d-lembrete");
    await db.saveLocal("debt", f.validate("debt", { ...debt, balanceCents: 0, updatedAt: Date.now() }));
  });
  await rem.reload();
  await rem.waitForFunction(() => window.__notifs().some((n) => n.id === 7301 && n.title.startsWith("Tito:") && n.extra.link === "/metas" && n.schedule.on.day === 5), null, { timeout: 20000 });
  ok(true, "sem dívida, Tito faz o balanço das metas no dia do salário");
  // O app fica aberto em segundo plano e o dia do salário chega: ao voltar (é o que o toque no
  // aviso faz), o salário recorrente entra sem precisar fechar o app.
  const nextPayday = await rem.evaluate(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 6, 12).getTime(); });
  const salaryId = await rem.evaluate((t) => { const d = new Date(t); return `rec-r-lembrete-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }, nextPayday);
  const hasSalary = () => rem.evaluate(async (id) => (await (await import("/static/js/db.js")).loadLedger()).transactions.some((t) => t.id === id && !t.deleted), salaryId);
  ok(!(await hasSalary()), "antes do dia, o salário do mês que vem ainda não existe");
  await rem.clock.setFixedTime(new Date(nextPayday));
  await rem.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  for (let i = 0; i < 40 && !(await hasSalary()); i++) await rem.waitForTimeout(250);
  ok(await hasSalary(), "ao voltar para o app no dia, o salário recorrente entra");
  await rem.evaluate(async () => (await import("/static/js/native.js")).setRemindersEnabled(false));
  ok((await rem.evaluate(() => window.__notifs())).length === 0, "desligar os lembretes cancela os do time também");
  await remCtx.close();

  // Sem permissão de notificação: o app pede uma vez só. Antes pedia de novo a cada lançamento
  // salvo, até a pessoa marcar "não perguntar de novo" (teste de uso no emulador, 23/11/2026).
  const denyCtx = await browser.newContext({ ...devices["Pixel 7"] });
  await denyCtx.addInitScript(() => {
    const asked = () => Number(localStorage.getItem("pedidos") || 0);
    window.__asked = asked;
    window.Capacitor = { Plugins: { LocalNotifications: {
      checkPermissions: async () => ({ display: "prompt" }),
      requestPermissions: async () => { localStorage.setItem("pedidos", asked() + 1); return { display: "denied" }; },
      getPending: async () => ({ notifications: [] }), cancel: async () => {}, schedule: async () => {}, addListener: () => {},
    } } };
  });
  const deny = await denyCtx.newPage();
  listen(deny, "lembretes sem permissão");
  await deny.goto(`${APP}/`);
  await deny.click(".first-run [data-action=solo]");
  await deny.waitForSelector(".welcome-empty", { timeout: 20000 });
  const spend = (id) => deny.evaluate(async (id) => {
    const db = await import("/static/js/db.js"), f = await import("/static/js/finance.js");
    const cat = (await db.loadLedger()).categories.find((c) => c.bucket !== "renda");
    await db.saveLocal("transaction", f.validate("transaction", { id, updatedAt: Date.now(), kind: "saida", description: "Feira", amountCents: 3000, categoryId: cat.id, date: new Date().toISOString().slice(0, 10) }));
  }, id);
  await spend("t-lembrete-1");
  await deny.reload();
  await deny.waitForFunction(() => window.__asked() === 1, null, { timeout: 20000 });
  await spend("t-lembrete-2");
  await deny.reload();
  await deny.waitForSelector("main h1", { timeout: 20000 });
  await deny.waitForTimeout(1500);
  const askedTwice = await deny.evaluate(() => window.__asked());
  await deny.goto(`${APP}/configuracoes#lembretes`);
  await deny.waitForSelector("[data-action=reminders]", { timeout: 20000 });
  const offInSettings = !(await deny.isChecked("[data-action=reminders]"));
  await deny.click("[data-action=reminders]");
  await deny.waitForSelector(".flash:has-text('Sem permissão de notificação')", { timeout: 10000 });
  ok(askedTwice === 1 && offInSettings && !(await deny.isChecked("[data-action=reminders]")) && await deny.evaluate(() => window.__asked()) === 2,
    `sem permissão, o app pede uma vez só (pedidos: ${askedTwice}); os Ajustes mostram os lembretes desligados, e ligar pede de novo e avisa`);
  await denyCtx.close();

  // Safari (sem field-sizing): a caixa de mensagem do Consultor cresce com o texto mesmo assim.
  const safariCtx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await safariCtx.addInitScript(() => { const real = CSS.supports.bind(CSS); CSS.supports = (p, v) => (p === "field-sizing" ? false : real(p, v)); });
  const saf = await safariCtx.newPage();
  listen(saf, "Safari sem field-sizing");
  await saf.goto(`${B}/chat`);
  await saf.evaluate(() => window.finanSync());
  const box = saf.locator("textarea[name=message]");
  await box.waitFor({ state: "visible" });
  const h0 = await box.evaluate((input) => input.getBoundingClientRect().height);
  await box.fill("linha 1\nlinha 2\nlinha 3\nlinha 4");
  await box.dispatchEvent("input");
  await saf.waitForFunction((height) => document.querySelector("textarea[name=message]")?.getBoundingClientRect().height > height + 20, h0);
  const h1 = await box.evaluate((input) => input.getBoundingClientRect().height);
  ok(h1 > h0 + 20, `sem field-sizing (Safari), a caixa do Consultor cresce com o texto (${h0} → ${h1})`);
  await safariCtx.close();

  const errorCtx = await browser.newContext();
  const errorPage = await errorCtx.newPage();
  const expectedErrors = [];
  listen(errorPage, "falhas provocadas pelo teste", expectedErrors);
  await errorPage.goto(`${APP}/configuracoes`);
  await errorPage.waitForSelector("[data-action=solo]");
  const unexpectedError = errorPage.waitForEvent("pageerror", { timeout: 10000 });
  await errorPage.evaluate(() => { Promise.reject(new TypeError("network error")); });
  ok((await unexpectedError).message.includes("network error"), "erro de rede fora do consultor continua visível, sem filtro global");
  stage = "importação de módulo com pedido abortado";
  const missingModule = `${APP}/static/js/modulo-inexistente-e2e.js`;
  await errorCtx.route(missingModule, (route) => route.abort("failed"));
  const importError = errorPage.waitForEvent("pageerror", { timeout: 10000 });
  await errorPage.evaluate((url) => {
    import(url).catch((error) => { setTimeout(() => { throw error; }, 0); });
  }, missingModule);
  await importError;
  const diagnostic = JSON.parse(expectedErrors.at(-1));
  ok(expectedErrors.length === 2 && diagnostic.url === errorPage.url() && diagnostic.stage === stage &&
    typeof diagnostic.stack === "string" && diagnostic.recent.some((event) =>
      event.event === "requestfailed" && event.request === missingModule && event.failure),
  "importação inválida continua sendo erro e registra página, etapa, pilha e pedido falho");
  await errorCtx.close();

  if (errors.length || failures) await globalThis.dumpPage();
  ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors)}`);
} catch (err) {
  ok(false, err.message);
  await globalThis.dumpPage?.();
} finally {
  await browser.close();
  await stopServer();
  appServer.close();
  ollama.close();
  cloudAI.close();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} falha(s)` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
