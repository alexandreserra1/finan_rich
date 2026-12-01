// Auditoria de acessibilidade das telas do programa do computador, nos dois temas e em dois
// tamanhos (computador e celular), com a instalação vazia e com dados de teste, e com as janelas
// de criar abertas. Confere, em cada tela:
//  - contraste de todo texto visível (4,5:1; 3:1 no texto grande), inclusive o texto de exemplo
//    (placeholder) dos campos;
//  - estados ARIA preenchidos: aria-checked, aria-pressed, aria-expanded e aria-selected nunca
//    ficam vazios (o html do app apaga o `false`, e "" vale como "sem estado": o leitor de tela
//    não diz se está marcado);
//  - nome para botões, links e campos;
//  - nada rola para o lado.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich node a11y.test.mjs
import { chromium as chromiumEngine, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine; // BROWSER=webkit: o motor do Safari
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchErrors } from "./errors.mjs";
import { audit, problemsOf } from "./a11y-audit.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const OFF = Number(process.env.PORT_OFFSET || 0); // PORT_OFFSET=100: roda ao lado de outra cópia do repositório
const PORT = 18110 + OFF;
const B = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), "finan-e2e-a11y-"));
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "OK   " : "FALHA"} ${msg}`);
  if (!cond) failures++;
};

const ROUTES = ["/", "/lancamentos", "/contas", "/dividas", "/categorias", "/metas", "/analise", "/notas", "/exportar", "/importar", "/chat", "/configuracoes"];
const SIZES = { computador: { width: 1100, height: 900 }, celular: { width: 390, height: 844 } };
const THEMES = { claro: "light", escuro: "dark" };

const server = spawn(BIN, ["-data", dataDir, "-no-browser", "-addr", `127.0.0.1:${PORT}`], { stdio: "ignore" });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`${B}/healthz`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 100));
}

// ready espera a tela montar, as fontes e as animações curtas (as infinitas ficam).
async function ready(page) {
  await page.waitForFunction(() => !document.querySelector("#app") || !document.querySelector("#app .loading"), null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
}

// check mede a tela aberta e devolve o resultado (impresso depois, na ordem, porque as quatro
// combinações de tamanho e tema rodam ao mesmo tempo). Em falha, traz os primeiros problemas.
async function check(page, state, size, theme) {
  const r = await page.evaluate(audit);
  const problems = problemsOf(r);
  return {
    pass: problems.length === 0,
    line: `${state} · ${size} · tema ${theme}: ${r.measured} textos medidos${r.unmeasured ? ` (${r.unmeasured} sobre imagem, fora da medição)` : ""}${problems.length ? ", " + problems.length + " problema(s)" : ""}`,
    details: [...new Set(problems)].slice(0, 6),
  };
}

// visibleChange conta os pixels que mudaram de um jeito que se vê (soma da diferença dos três
// canais de 30 ou mais, num total de 765): ruído de antisserrilhado e de setinha animada, com
// diferença de 3, não conta. A decodificação roda numa página em branco, sem a política de
// segurança do app, que barraria a imagem.
const visibleChange = (scratch, before, after) => scratch.evaluate(async ([a, b]) => {
  const load = (b64) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = "data:image/png;base64," + b64; });
  const read = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };
  const [x, y] = (await Promise.all([load(a), load(b)])).map(read);
  let changed = 0;
  for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) >= 30) changed++;
  return changed;
}, [before.toString("base64"), after.toString("base64")]);

// walkOnce anda pela tela com Tab e confere cada parada: o controle precisa ter tamanho visível (um
// botão só para leitor de tela, com 1 px, deixaria o teclado parado num lugar invisível) e o foco
// precisa aparecer. Quando não há o anel padrão, ou um elemento em volta (overflow) pode cortá-lo,
// compara os pixels em volta do controle com e sem foco: se quase nada muda, não há indicador.
// Devolve redrawn: true se a tela foi refeita no meio (o controle em foco saiu do documento): aí a
// comparação não vale e a caminhada tem de recomeçar.
async function walkOnce(page, scratch) {
  // A sincronização que o app faz ao abrir a tela pode trazer dados e refazê-la logo em seguida: espera
  // ela terminar (e a tela se refazer) antes de andar, para o recomeço ser exceção e não rotina.
  await page.evaluate(() => window.finanSync?.());
  await ready(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const problems = [];
  let stops = 0;
  let wrapped = false; // o Tab voltou ao primeiro controle ou saiu da página: a tela inteira foi percorrida
  const gone = () => page.evaluate(() => window.__a11yFocused !== undefined && !window.__a11yFocused.isConnected);
  const limit = 250;
  for (let i = 0; i < limit; i++) {
    if (await gone()) return { redrawn: true };
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(audit, "focus");
    if (!stop || stop.repeated) { wrapped = true; break; } // sem foco, ou o Tab deu a volta na página
    stops++;
    if (stop.tiny) { problems.push(`o teclado para num controle invisível: ${stop.where} «${stop.text}»`); continue; }
    if (!stop.candidate) continue;
    const pad = 14; // folga para pegar o anel por fora do controle
    const left = Math.max(0, stop.x - pad), top = Math.max(0, stop.y - pad);
    const size_ = page.viewportSize();
    const clip = { x: left, y: top, width: Math.min(stop.w + 2 * pad, size_.width - left), height: Math.min(stop.h + 2 * pad, size_.height - top) };
    if (clip.width < 2 || clip.height < 2) continue;
    await page.waitForTimeout(260); // as transições de borda e sombra são de 150 ms
    const focused = await page.screenshot({ clip });
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(260);
    const plain = await page.screenshot({ clip });
    if (await gone()) return { redrawn: true }; // a tela foi refeita enquanto se media: as imagens não valem
    if (await visibleChange(scratch, focused, plain) < 40) problems.push(`não aparece nada quando o foco chega em ${stop.where} «${stop.text}»`);
    // Volta o foco ao mesmo controle (Shift+Tab e Tab) e confere que o passeio não perdeu o lugar.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const back = await page.evaluate(audit, "focus");
    if (!back || back.order !== stop.order) {
      if (await gone()) return { redrawn: true };
      problems.push(`o teclado perdeu o lugar depois de ${stop.where} «${stop.text}»`);
      break;
    }
  }
  // Sem dar a volta nem sair da página em 250 paradas, o teclado pode estar preso (ou a tela é longa demais para
  // este teste): não passar em silêncio com a tela só em parte percorrida.
  if (!wrapped) problems.push(`o Tab não saiu da página nem voltou ao começo em ${limit} paradas: o teclado pode estar preso`);
  return { redrawn: false, problems, stops };
}

// walk roda a caminhada de teclado de uma rota. Quando uma sincronização traz dados, o app refaz a tela
// e o foco se perde (derrubou o CI em 30/11/2026, na busca de Lançamentos): a caminhada recarrega a rota
// e recomeça, até 3 vezes. Se a tela continuar sendo refeita, isso é um problema do app e é relatado.
// options.redrawAfterMs só existe para testar isto: o app recebe "a sincronização trouxe dados".
async function walk(page, route, size, theme, options = {}) {
  const scratch = await page.context().newPage();
  const attemptsMax = 3;
  let result;
  let attempts = 0;
  try {
    while (attempts < attemptsMax) {
      attempts++;
      if (options.redrawAfterMs && attempts === 1) {
        await page.evaluate((ms) => setTimeout(() => window.dispatchEvent(new CustomEvent("finan-sync", { detail: { status: "ok", lastSync: new Date(), pending: 0, dataChanged: true } })), ms), options.redrawAfterMs);
      }
      result = await walkOnce(page, scratch);
      if (!result.redrawn) break;
      await page.goto(B + route);
      await ready(page);
    }
  } finally {
    await scratch.close();
  }
  const problems = result.redrawn ? [`a tela foi refeita no meio da caminhada nas ${attemptsMax} tentativas`] : result.problems;
  return {
    pass: problems.length === 0,
    attempts,
    line: `${route} · teclado · ${size} · tema ${theme}: ${result.stops ?? 0} paradas${attempts > 1 ? ` (a tela foi refeita no meio; recomeçou ${attempts - 1}x)` : ""}${problems.length ? ", " + problems.length + " problema(s)" : ""}`,
    details: [...new Set(problems)].slice(0, 6),
  };
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errors = [];
try {
  // visit abre um contexto por tamanho e tema, todos ao mesmo tempo, e imprime os resultados na ordem.
  const visit = async (states) => {
    const combos = Object.entries(SIZES).flatMap(([sizeName, size]) => Object.entries(THEMES).map(([themeName, scheme]) => ({ sizeName, size, themeName, scheme })));
    const results = await Promise.all(combos.map(async ({ sizeName, size, themeName, scheme }) => {
      const context = await browser.newContext({ viewport: size, colorScheme: scheme });
      const page = await context.newPage();
      watchErrors(page, errors);
      const out = [];
      try {
        await states(page, sizeName, themeName, out);
      } finally {
        await context.close();
      }
      return out;
    }));
    for (const out of results) {
      for (const r of out) {
        ok(r.pass, r.line);
        for (const d of r.details) console.log("      " + d);
      }
    }
  };

  // Instalação nova: sem nenhum dado (as telas vazias).
  await visit(async (page, size, theme, out) => {
    if (size !== "celular") return; // as telas vazias mudam pouco entre os tamanhos; o celular é o apertado
    for (const route of ROUTES) {
      await page.goto(B + route);
      await ready(page);
      out.push(await check(page, `${route} (vazia)`, size, theme));
    }
  });

  // Dados de teste: um mês cheio, com cartão, metas, dívidas, limites e uma nota.
  const seed = await browser.newPage();
  await seed.goto(`${B}/lancamentos`);
  await ready(seed);
  await seed.evaluate(async () => {
    const db = await import("/static/js/db.js");
    const f = await import("/static/js/finance.js");
    await f.load();
    const ledger = await db.loadLedger();
    const pad = (n) => String(n).padStart(2, "0");
    const now = new Date();
    const month = (delta) => { const d = new Date(now.getFullYear(), now.getMonth() + delta, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
    const day = (delta, d) => `${month(delta)}-${pad(Math.min(d, 28))}`;
    const stamp = Date.now();
    let n = 0;
    const named = (name) => ledger.categories.find((c) => c.name.startsWith(name));
    const income = ledger.categories.find((c) => c.bucket === "renda");
    const need = (name) => named(name) ?? ledger.categories.find((c) => c.bucket === "necessidades");
    const want = (name) => named(name) ?? ledger.categories.find((c) => c.bucket === "desejos");
    const rec = (type, data) => ({ type, record: f.validate(type, { id: `a11y-${type}-${++n}`, updatedAt: stamp, ...data }) });
    const items = [
      rec("account", { name: "Itaú", kind: "corrente", initialCents: 250000 }),
      rec("account", { name: "Cartão Inter", kind: "cartao", initialCents: 0, closingDay: 1, dueDay: 28 }),
    ];
    for (const delta of [0, -1]) {
      items.push(
        rec("transaction", { kind: "entrada", description: "Salário", amountCents: 450000, categoryId: income.id, date: day(delta, 5) }),
        rec("transaction", { kind: "saida", description: "Aluguel", amountCents: 140000, categoryId: need("Moradia").id, date: day(delta, 6) }),
        rec("transaction", { kind: "saida", description: "Mercado do mês", amountCents: 81240, categoryId: need("Mercado").id, date: day(delta, 8) }),
        rec("transaction", { kind: "saida", description: "iFood", amountCents: 6790, categoryId: want("Restaurantes").id, date: day(delta, 9) }),
        rec("transaction", { kind: "saida", description: "iFood", amountCents: 8450, categoryId: want("Restaurantes").id, date: day(delta, 14) }),
        rec("transaction", { kind: "saida", description: "Uber", amountCents: 3290, categoryId: need("Transporte").id, date: day(delta, 10) }),
        rec("transaction", { kind: "saida", description: "Netflix", amountCents: 5590, categoryId: want("Assinaturas").id, date: day(delta, 11) }),
        rec("transaction", { kind: "saida", description: "Luz", amountCents: 19800, categoryId: need("Contas da casa").id, date: day(delta, 12) }),
        rec("transaction", { kind: "saida", description: "Farmácia", amountCents: 7420, categoryId: need("Saúde").id, date: day(delta, 13) }),
      );
    }
    items.push(
      rec("debt", { name: "Cartão de crédito", balanceCents: 320000, monthlyRateBp: 1450, minPaymentCents: 48000, dueDay: 12 }),
      rec("debt", { name: "Empréstimo pessoal", balanceCents: 1200000, monthlyRateBp: 390, minPaymentCents: 62000, dueDay: 20 }),
      rec("goal", { name: "Viagem", targetCents: 600000, savedCents: 150000, startDate: day(-2, 1) }),
      rec("goal", { name: "Reserva de emergência", targetCents: 1800000, savedCents: 90000, startDate: day(-2, 1) }),
      rec("recurring", { kind: "entrada", description: "Salário", amountCents: 450000, categoryId: income.id, day: 5, start: month(-3) }),
      rec("recurring", { kind: "saida", description: "Aluguel", amountCents: 140000, categoryId: need("Moradia").id, day: 6, start: month(-3) }),
      rec("note", { title: "Consultor: como sair do rotativo?", body: "Priorize o cartão: é a dívida mais cara.\n\n- Pague o mínimo nas outras.\n- Jogue o resto no rotativo." }),
    );
    // Limites por categoria: uma perto de estourar, outra estourada.
    const limit = (category, cents) => ({ type: "category", record: { ...category, budgetCents: cents, updatedAt: stamp } });
    items.push(limit(need("Mercado"), 85000), limit(want("Restaurantes"), 10000));
    await db.saveManyLocal(items);
  });
  await seed.evaluate(() => window.finanSync()); // os outros contextos recebem os dados pelo computador
  await seed.close();

  await visit(async (page, size, theme, out) => {
    await page.goto(B + "/");
    await page.waitForFunction(() => typeof window.finanSync === "function");
    await page.evaluate(() => window.finanSync()); // traz os dados de teste para este contexto
    for (const route of ROUTES) {
      await page.goto(B + route);
      await ready(page);
      out.push(await check(page, route, size, theme));
      // Teclado: só no computador e só no Chromium. No Safari o Tab não para em links e botões sem
      // um ajuste do usuário; o CSS do foco é o mesmo nos dois motores.
      if (size === "computador" && process.env.BROWSER !== "webkit") out.push(await walk(page, route, size, theme));
      if (size !== "celular") continue;
      // Janelas de criar: abre cada uma que a tela oferece, mede e fecha com Esc.
      const actions = await page.$$eval('[data-action^="new-"], [data-action="edit-split"]', (els) => [...new Set(els.filter((e) => e.offsetParent).map((e) => e.dataset.action))]);
      for (const action of actions) {
        await page.locator(`[data-action="${action}"]:visible`).first().click();
        await page.locator(".modal-panel:visible").first().waitFor({ timeout: 5000 }); // a tela tem várias janelas no HTML: só uma abre
        await ready(page);
        out.push(await check(page, `${route} · janela ${action}`, size, theme));
        await page.keyboard.press("Escape");
        await page.locator(".modal-panel:visible").first().waitFor({ state: "hidden", timeout: 5000 });
      }
    }
    // O teste do teste: uma sincronização que traz dados refaz a tela no meio da caminhada e o foco se
    // perde (foi o que derrubou o CI em 30/11/2026). A caminhada precisa recomeçar a rota sozinha.
    if (size === "computador" && theme === "claro" && process.env.BROWSER !== "webkit") {
      await page.goto(`${B}/lancamentos`);
      await ready(page);
      const redrawn = await walk(page, "/lancamentos", size, theme, { redrawAfterMs: 1500 });
      out.push({ pass: redrawn.pass && redrawn.attempts === 2, line: `a caminhada recomeça quando a tela é redesenhada no meio: ${redrawn.line}`, details: redrawn.details });
    }
    // Conversa: uma pergunta ao Consultor (sem IA configurada, responde o modo sem IA).
    await page.goto(`${B}/chat`);
    await ready(page);
    await page.fill(".composer textarea", "Quanto gastei este mês?");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".msg.assistant:not(.pending)", { timeout: 20000 });
    await ready(page);
    out.push(await check(page, "/chat · com resposta", size, theme));
  });
} finally {
  await browser.close();
  server.kill();
}
ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors)}`);
console.log(failures ? `\n${failures} falha(s)` : "\ntudo certo");
process.exit(failures ? 1 : 0);
