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

// audit roda dentro da página e devolve o que está fora do padrão (mode "focus": descreve o
// controle que está com o foco, para o `walk`).
function audit(mode) {
  // O navegador devolve cor em formatos diferentes (rgb, color(srgb 0.9 …)): um canvas de 1 pixel
  // converte qualquer um para rgb de 0 a 255, com o alfa à parte.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  const parse = (value) => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = "#000";
    pen.fillStyle = value;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (front, back, alpha) => [0, 1, 2].map((i) => front[i] * alpha + back[i] * (1 - alpha));
  const luminance = (rgb) => rgb.map((channel) => { const v = channel / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const label = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + [...el.classList].slice(0, 3).map((c) => "." + c).join("");
  const where = (el) => { const out = []; for (let n = el; n && out.length < 3 && n.tagName !== "BODY"; n = n.parentElement) out.unshift(label(n)); return out.join(" > "); };
  // gradientAt devolve a cor de um degradê linear em cada ponto da tela (null se não for um que a
  // medição entenda: imagem, radial, ângulo em outra unidade, posição fora de %).
  const gradientAt = (css, rect) => {
    if (!css.startsWith("linear-gradient(") || css.split("gradient(").length > 2 || css.includes("px")) return null;
    const parts = [];
    let depth = 0, current = "";
    for (const ch of css.slice(css.indexOf("(") + 1, css.lastIndexOf(")"))) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) { parts.push(current.trim()); current = ""; } else current += ch;
    }
    parts.push(current.trim());
    let angle = 180;
    if (/^-?[\d.]+deg$/.test(parts[0])) angle = parseFloat(parts.shift());
    else if (/^to (top|right|bottom|left)$/.test(parts[0])) angle = { top: 0, right: 90, bottom: 180, left: 270 }[parts.shift().slice(3)];
    else if (/^to /.test(parts[0]) || /^-?[\d.]+(turn|rad|grad)$/.test(parts[0])) return null;
    const stops = parts.map((part) => {
      const m = part.match(/^(.*?)(?:\s+(-?[\d.]+)%)?$/);
      return { color: parse(m[1]), at: m[2] === undefined ? null : parseFloat(m[2]) / 100 };
    });
    if (stops.length < 2) return null;
    if (stops[0].at === null) stops[0].at = 0;
    if (stops[stops.length - 1].at === null) stops[stops.length - 1].at = 1;
    for (let i = 1; i < stops.length - 1; i++) {
      if (stops[i].at !== null) continue;
      let j = i;
      while (stops[j].at === null) j++;
      for (let k = i; k < j; k++) stops[k].at = stops[i - 1].at + ((stops[j].at - stops[i - 1].at) * (k - i + 1)) / (j - i + 1);
    }
    const rad = (angle * Math.PI) / 180;
    const dir = [Math.sin(rad), -Math.cos(rad)];
    const length = Math.abs(rect.width * Math.sin(rad)) + Math.abs(rect.height * Math.cos(rad));
    const at = (x, y) => {
      const t = Math.min(1, Math.max(0, ((x - rect.left - rect.width / 2) * dir[0] + (y - rect.top - rect.height / 2) * dir[1]) / length + 0.5));
      let i = 1;
      while (i < stops.length - 1 && t > stops[i].at) i++;
      const [a, b] = [stops[i - 1], stops[i]];
      const k = b.at === a.at ? 1 : Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
      return a.color.map((c, n) => c + (b.color[n] - c) * k);
    };
    at.opaque = stops.every((stop) => stop.color[3] >= 1);
    return at;
  };
  // Fundo de verdade em cinco pontos do texto (centro e cantos): as camadas translúcidas de baixo
  // para cima, até a primeira opaca. Degradê linear vira a cor dele em cada ponto; null quando
  // o fundo é uma imagem ou um degradê que a medição não entende (esse texto não é medido).
  const backdrop = (el) => {
    const box = el.getBoundingClientRect();
    const points = [[0.5, 0.5], [0.05, 0.1], [0.95, 0.1], [0.05, 0.9], [0.95, 0.9]].map(([fx, fy]) => [box.left + box.width * fx, box.top + box.height * fy]);
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const style = getComputedStyle(n);
      const bg = parse(style.backgroundColor);
      let opaque = bg[3] === 1;
      // O <select> usa dois degradês só para desenhar a setinha; o texto fica sobre a cor de fundo.
      if (style.backgroundImage !== "none" && n.tagName !== "SELECT") {
        const gradient = gradientAt(style.backgroundImage, n.getBoundingClientRect());
        if (!gradient) return null;
        layers.push({ at: gradient });
        opaque = opaque || gradient.opaque;
      }
      if (bg[3] > 0) layers.push({ color: bg });
      if (opaque) break;
    }
    return points.map(([x, y]) => {
      let base = [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) {
        const [r, g, b, a] = layers[i].at ? layers[i].at(x, y) : layers[i].color;
        base = over([r, g, b], base, a);
      }
      return base;
    });
  };
  const opacity = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  const shown = (el) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility === "visible" && box.width > 1 && box.height > 1 && !el.closest("[hidden]") && opacity(el) >= 0.05;
  };

  // Modo "foco": descreve o controle que acabou de receber o foco pelo teclado.
  if (mode === "focus") {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const width = parseFloat(style.outlineWidth);
    const ring = el.matches(":focus-visible") && style.outlineStyle !== "none" && width > 0;
    // Até onde o anel chega para fora do controle (anel com deslocamento negativo fica por dentro).
    const offset = parseFloat(style.outlineOffset) || 0;
    const reach = ring && offset >= 0 ? width + offset : 0;
    // Um elemento em volta com overflow cortando pode esconder o anel.
    let clipped = false;
    if (reach > 0) {
      for (let n = el.parentElement; n && n !== document.body && !clipped; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
        const r = n.getBoundingClientRect();
        clipped = box.left - reach < r.left + parseFloat(cs.borderLeftWidth) || box.top - reach < r.top + parseFloat(cs.borderTopWidth)
          || box.right + reach > r.right - parseFloat(cs.borderRightWidth) || box.bottom + reach > r.bottom - parseFloat(cs.borderBottomWidth);
      }
    }
    return {
      where: where(el), text: (el.getAttribute("aria-label") || el.textContent || el.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 28),
      tiny: box.width <= 2 || box.height <= 2, candidate: !ring || clipped, x: box.left, y: box.top, w: box.width, h: box.height,
    };
  }

  const contrast = [];
  let measured = 0;
  let unmeasured = 0;
  for (const el of document.querySelectorAll("body *")) {
    if (["SCRIPT", "STYLE", "NOSCRIPT", "OPTION"].includes(el.tagName.toUpperCase())) continue;
    const field = ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!hasText && !field) continue;
    if (!shown(el) || el.closest("[disabled],[aria-disabled=true]")) continue;
    const style = getComputedStyle(el);
    const svg = el instanceof SVGElement;
    if (svg && (style.fill === "none" || !el.matches("text, tspan"))) continue;
    const backs = backdrop(el);
    if (!backs) { unmeasured++; continue; }
    const op = opacity(el);
    const front = parse(svg ? style.fill : style.color);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    // O pior ponto do fundo decide (num degradê, o canto mais claro).
    const worst = (color) => Math.min(...backs.map((back) => ratio(over(color, back, color[3] * op), back)));
    if (hasText || el.value) {
      measured++;
      const r = worst(front);
      if (r < need) contrast.push({ where: where(el), text: (el.value || el.textContent).trim().slice(0, 40), ratio: +r.toFixed(2), need });
    }
    if (field && el.placeholder) {
      measured++;
      const r = worst(parse(getComputedStyle(el, "::placeholder").color));
      if (r < 4.5) contrast.push({ where: where(el) + " (texto de exemplo)", text: el.placeholder.slice(0, 40), ratio: +r.toFixed(2), need: 4.5 });
    }
  }

  const aria = [];
  const states = { "aria-checked": ["true", "false", "mixed"], "aria-pressed": ["true", "false", "mixed"], "aria-expanded": ["true", "false"], "aria-selected": ["true", "false"] };
  for (const [attr, valid] of Object.entries(states)) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      if (!valid.includes(el.getAttribute(attr))) aria.push({ where: where(el), problem: `${attr}="${el.getAttribute(attr)}"` });
    }
  }
  for (const el of document.querySelectorAll("[role=radio], [role=checkbox], [role=switch]")) {
    if (!el.hasAttribute("aria-checked")) aria.push({ where: where(el), problem: `role=${el.getAttribute("role")} sem aria-checked` });
  }

  const named = (el) => {
    if (el.getAttribute("aria-label")?.trim() || el.getAttribute("title")?.trim()) return true;
    const by = el.getAttribute("aria-labelledby");
    if (by && by.split(/\s+/).some((id) => document.getElementById(id)?.textContent.trim())) return true;
    if (el.labels?.length && [...el.labels].some((l) => l.textContent.trim())) return true;
    return Boolean(el.textContent.trim() || el.querySelector("img[alt]:not([alt=''])"));
  };
  const names = [];
  for (const el of document.querySelectorAll("button, a[href], input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea")) {
    if (el.closest("[hidden]") || getComputedStyle(el).display === "none") continue;
    if (!named(el)) names.push({ where: where(el), problem: "sem nome" });
  }

  return { measured, unmeasured, contrast, aria, names, scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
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
  const problems = [
    ...r.contrast.map((c) => `contraste ${c.ratio}:1 (mínimo ${c.need}) em ${c.where}: «${c.text}»`),
    ...r.aria.map((a) => `ARIA em ${a.where}: ${a.problem}`),
    ...r.names.map((n) => `${n.problem}: ${n.where}`),
    ...(r.scroll > 0 ? [`rola ${r.scroll}px para o lado`] : []),
  ];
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

// walk anda pela tela com Tab e confere cada parada: o controle precisa ter tamanho visível (um
// botão só para leitor de tela, com 1 px, deixaria o teclado parado num lugar invisível) e o foco
// precisa aparecer. Quando não há o anel padrão, ou um elemento em volta (overflow) pode cortá-lo,
// compara os pixels em volta do controle com e sem foco: se quase nada muda, não há indicador.
async function walk(page, route, size, theme) {
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const scratch = await page.context().newPage();
  const problems = [];
  const seen = new Set();
  const keyOf = (s) => `${s.where}|${s.text}|${Math.round(s.y)}`;
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(audit, "focus");
    if (!stop || seen.has(keyOf(stop))) break; // sem foco, ou o Tab deu a volta na página
    seen.add(keyOf(stop));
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
    if (await visibleChange(scratch, focused, plain) < 40) problems.push(`não aparece nada quando o foco chega em ${stop.where} «${stop.text}»`);
    // Volta o foco ao mesmo controle (Shift+Tab e Tab) e confere que o passeio não perdeu o lugar.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const back = await page.evaluate(audit, "focus");
    if (!back || keyOf(back) !== keyOf(stop)) { problems.push(`o teclado perdeu o lugar depois de ${stop.where} «${stop.text}»`); break; }
  }
  await scratch.close();
  return {
    pass: problems.length === 0,
    line: `${route} · teclado · ${size} · tema ${theme}: ${seen.size} paradas${problems.length ? ", " + problems.length + " problema(s)" : ""}`,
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
