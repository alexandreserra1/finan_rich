// Teste de ponta a ponta de lançamentos recorrentes, metas e avisos do painel.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich node plans.test.mjs
import { chromium as chromiumEngine, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine; // BROWSER=webkit: o motor do Safari
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const OFF = Number(process.env.PORT_OFFSET || 0); // PORT_OFFSET=100: roda ao lado de outra cópia do repositório
const PORT = 18082 + OFF;
const B = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), "finan-e2e-plans-"));
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "OK   " : "FALHA"} ${msg}`);
  if (!cond) failures++;
};
// Abre a janela de novo lançamento (se ainda não estiver aberta).
const openTx = async (page) => {
  if (await page.locator("#tx-modal .modal-panel").isVisible()) return;
  await page.locator('[data-action="new-tx"]:visible').first().click();
  await page.waitForSelector("#tx-modal .modal-panel");
};
const server = spawn(BIN, ["-data", dataDir, "-no-browser", "-addr", `127.0.0.1:${PORT}`], { stdio: "ignore" });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`${B}/healthz`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 100));
}
const records = async (type) => (await (await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"cursor":0}' })).json())
  .changes.filter((c) => c.type === type && !c.record.deleted).map((c) => c.record);

const pad = (n) => String(n).padStart(2, "0");
const now = new Date();
const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const prev = new Date(now.getFullYear(), now.getMonth() - 2, 1);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  watchErrors(page, errors);
  page.on("dialog", (d) => d.accept());

  // Recorrente começando há 2 meses, dia 1: gera 3 lançamentos (2 atrás, 1 atrás, este).
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card", { timeout: 20000 });
  await openTx(page); await page.click("[data-kind=entrada]");
  await openTx(page);
  await page.fill("input[name=description]", "Salário");
  await page.fill("input[name=amount]", "5.000");
  await page.fill("input[name=date]", `${ym(prev)}-01`);
  await page.check("input[name=repeat]");
  await page.click("form[data-form=transaction] button[type=submit]");
  await page.click(".tx-tabs a:has-text('Recorrências (1)')"); // a aba das recorrências
  await page.waitForSelector("#recorrentes:has-text('Salário')");
  await page.evaluate(() => window.finanSync());
  const generated = (await records("transaction")).filter((t) => t.id.startsWith("rec-"));
  ok(generated.length === 3 && generated.every((t) => t.amountCents === 500000 && t.date.endsWith("-01")), `recorrente gerou os 3 meses (${generated.length})`);

  // Recarregar não duplica; apagar um gerado não volta.
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card");
  await page.evaluate(() => window.finanSync());
  ok((await records("transaction")).filter((t) => t.id.startsWith("rec-")).length === 3, "abrir de novo não duplica os recorrentes");
  await page.click("tr:has-text('Salário') [data-delete]");
  await page.waitForSelector("tr:has-text('Salário')", { state: "detached" });
  await page.reload();
  await page.waitForSelector(".tx-card");
  ok(await page.locator("tr:has-text('Salário')").count() === 0, "lançamento recorrente apagado não volta");

  // Pausar e apagar a recorrência.
  await page.click(".tx-tabs a:has-text('Recorrências')");
  await page.click("[data-pause]");
  await page.waitForSelector("#recorrentes li.paused");
  ok(true, "recorrente pausado");

  // Dívida vencendo em 2 dias → aviso no painel.
  const due = new Date(now.getTime() + 2 * 864e5);
  if (due.getMonth() === now.getMonth()) {
    await page.goto(`${B}/dividas`);
    await page.click('[data-action="new-debt"] >> nth=0'); // a janela de nova dívida
    await page.waitForSelector("#debt-modal .modal-panel");
    await page.fill("input[name=name]", "Cartão");
    await page.fill("input[name=balance]", "2.000");
    await page.fill("input[name=rate]", "10");
    await page.fill("input[name=min_payment]", "300");
    await page.fill("input[name=due_day]", String(due.getDate()));
    await page.click("form[data-form=debt] button[type=submit]");
    await page.waitForSelector(".debt-item:has-text('Cartão')");
    await page.goto(`${B}/`);
    await page.locator("[data-bell]:visible").click();
    await page.waitForSelector("#avisos .bell-item.warn:has-text('Cartão vence em 2 dias')", { timeout: 10000 });
    ok(true, "aviso de vencimento no sininho");
    await page.keyboard.press("Escape");
  }

  // Apagar dívida: some da tela, não volta ao recarregar e o apagamento chega ao computador.
  await page.goto(`${B}/dividas`);
  await page.click('[data-action="new-debt"] >> nth=0'); // a janela de nova dívida
  await page.waitForSelector("#debt-modal .modal-panel");
  await page.fill("input[name=name]", "Empréstimo");
  await page.fill("input[name=balance]", "1.000");
  await page.fill("input[name=rate]", "5");
  await page.fill("input[name=min_payment]", "100");
  await page.click("form[data-form=debt] button[type=submit]");
  await page.waitForSelector(".debt-item:has-text('Empréstimo')");
  // Registrar pagamento: baixa o saldo e lança o gasto em "Pagamento de dívidas".
  await page.fill(".debt-item:has-text('Empréstimo') [data-pay] input", "250");
  await page.press(".debt-item:has-text('Empréstimo') [data-pay] input", "Enter");
  await page.waitForSelector(".debt-item:has-text('Empréstimo') .numberbig:has-text('R$ 750,00')");
  ok(await page.evaluate(async () => (await (await import("/static/js/db.js")).loadLedger()).transactions.some((t) => t.description === "Pagamento: Empréstimo" && t.amountCents === 25000)),
    "registrar pagamento baixa o saldo (R$ 1.000 → R$ 750) e lança o gasto");
  await page.evaluate(() => window.finanSync());
  ok((await records("debt")).some((d) => d.name === "Empréstimo"), "dívida nova sincronizou");
  // Plano: uma frase com o que pagar primeiro e em quantos meses; pagar a mais encurta.
  // "em 8 meses", "em 1 ano e 6 meses", "em 2 anos": em meses.
  const toMonths = (text) => { const m = text.replace(/\s+/g, " ").match(/em (?:(\d+) anos?)?(?: e )?(?:(\d+) m[eê]s(?:es)?)? \(/); return Number(m[1] || 0) * 12 + Number(m[2] || 0); };
  const months = async () => toMonths(await page.textContent(".plan-lead"));
  const before = await months();
  ok((await page.textContent(".plan-lead")).includes("Pagando") && await page.locator(".debt-chart canvas").count() === 1,
    `plano das dívidas com frase e gráfico (${before} meses)`);
  await page.fill("form[data-form=extra] input[name=extra]", "200"); // recalcula sozinho, sem botão
  await page.waitForURL(/extra=20000/);
  await page.waitForFunction((b) => {
    const m = document.querySelector(".plan-lead")?.textContent.replace(/\s+/g, " ").match(/em (?:(\d+) anos?)?(?: e )?(?:(\d+) m[eê]s(?:es)?)? \(/);
    return m && Number(m[1] || 0) * 12 + Number(m[2] || 0) < b;
  }, before);
  ok(true, `pagando R$ 200 a mais o plano encurta (${before} → ${await months()} meses)`);
  await page.click(".debt-item:has-text('Empréstimo') [data-edit]"); // abre a edição
  await page.click("#debt-modal [data-action=delete-editing]");
  await page.waitForSelector(".debt-item:has-text('Empréstimo')", { state: "detached" });
  await page.evaluate(() => window.finanSync());
  await page.reload();
  await page.waitForSelector("h1:has-text('Uma dívida de cada vez')");
  ok(await page.locator(".debt-item:has-text('Empréstimo')").count() === 0 && !(await records("debt")).some((d) => d.name === "Empréstimo"),
    "dívida apagada some aqui e no computador");

  // Meta com categoria de aportes.
  await page.goto(`${B}/metas`);
  await page.click("[data-action=new-goal] >> nth=0");
  await page.waitForSelector("#goal-modal .modal-panel");
  await page.fill("input[name=name]", "Reserva");
  await page.fill("input[name=target]", "6.000");
  await page.fill("input[name=saved]", "1.000");
  await page.fill("input[name=deadline]", `${now.getFullYear() + 1}-${pad(now.getMonth() + 1)}`);
  await page.selectOption("select[name=category]", { label: "Reserva de emergência · Investimentos" });
  ok((await page.textContent("[data-preview]")).includes("durante 13 meses") && (await page.textContent("[data-preview]")).includes("R$ 384,62"),
    `a janela mostra quanto guardar por mês, com a mesma conta da meta (${await page.textContent("[data-preview]")})`);
  await page.click("form[data-form=goal] button[type=submit]");
  await page.waitForSelector(".goal-card:has-text('Reserva')");
  // Guardar rápido: com categoria, vira uma saída nela (como o consultor faz).
  await page.fill(".goal-card:has-text('Reserva') [data-quick] input", "250");
  await page.press(".goal-card:has-text('Reserva') [data-quick] input", "Enter");
  await page.waitForSelector(".goal-card:has-text('Reserva') .goal-amount:has-text('R$ 1.250,00')");
  await page.evaluate(() => window.finanSync());
  ok((await records("transaction")).some((t) => t.description === "Aporte: Reserva" && t.amountCents === 25000) && (await records("goal"))[0].savedCents === 100000,
    "guardar numa meta com categoria lança o aporte na categoria");
  // Sem categoria, soma no que já está guardado.
  await page.click("[data-action=new-goal] >> nth=0");
  await page.fill("input[name=name]", "Viagem");
  await page.fill("input[name=target]", "2.000");
  await page.click("form[data-form=goal] button[type=submit]");
  await page.waitForSelector(".goal-card:has-text('Viagem')");
  await page.fill(".goal-card:has-text('Viagem') [data-quick] input", "100");
  await page.click(".goal-card:has-text('Viagem') [data-quick] button");
  await page.waitForSelector(".goal-card:has-text('Viagem') .goal-amount:has-text('R$ 100,00')");
  ok((await page.textContent(".goal-strip")).includes("Guardado nas metas") && await page.locator(".goal-card").count() === 2, "faixa do topo e um cartão por meta");
  await page.click(".goal-card:has-text('Viagem') [data-edit]");
  await page.click("#goal-modal [data-action=delete-editing]");
  await page.waitForSelector(".goal-card:has-text('Viagem')", { state: "detached" });
  // Um aporte lançado na categoria conta para a meta.
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card");
  await openTx(page);
  await page.fill("input[name=description]", "Poupança");
  await page.fill("input[name=amount]", "500");
  await page.selectOption("select[name=category_id]", { label: "Reserva de emergência · Investimentos" });
  await page.click("form[data-form=transaction] button[type=submit]");
  await page.waitForSelector("td:has-text('Poupança')");
  await page.goto(`${B}/`);
  await page.waitForSelector(".goalrow:has-text('Reserva')");
  const goalRow = (await page.textContent(".goalrow:has-text('Reserva')")).replace(/\s+/g, " ");
  ok(goalRow.includes("29%") && goalRow.includes("R$ 1.750,00") && goalRow.includes("de R$ 6.000,00"), `meta no painel soma o já guardado e os aportes (${goalRow})`);
  await page.evaluate(() => window.finanSync());
  ok((await records("goal")).length === 1, "meta sincronizou");

  // Análise: ritmo, referência de orçamento por dia e onde foi o dinheiro.
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card");
  await openTx(page);
  await page.fill("input[name=description]", "iFood pizza");
  await page.fill("input[name=amount]", "45");
  await page.click("form[data-form=transaction] button[type=submit]");
  await page.waitForSelector("td:has-text('iFood pizza')");
  await page.goto(`${B}/`);
  await page.click("a[href='/analise']");
  await page.waitForSelector(".pace-chart canvas");
  await page.waitForFunction(() => window.Chart && Object.keys(window.Chart.instances).length > 0);
  const analysis = await page.textContent("main");
  ok(/Referência de orçamento por dia/.test(analysis) && /Projeção do mês/.test(analysis), "análise mostra a referência de orçamento por dia e a projeção");
  const home = await page.evaluate(async () => {
    const finance = await import("/static/js/finance.js");
    const ledger = await (await import("/static/js/db.js")).loadLedger();
    return finance.home(ledger, (await import("/static/js/ui.js")).today());
  });
  const perDay = page.locator(".ins-kpis .perday");
  ok(!home.estimateAvailable && await perDay.locator("strong").innerText() === "Indisponível" &&
    (await perDay.innerText()).includes(home.estimateReason),
    "sem renda corrente ou com compromissos pendentes, a referência fica indisponível com o motivo do Go, não R$ 0,00");
  ok(await page.locator("main h1").innerText() === "Para onde foi meu dinheiro?" &&
    ["Onde gastei mais?", "Como o mês pode terminar?", "Onde posso economizar?"].every((title) => analysis.includes(title)),
    "análise apresenta as perguntas principais em linguagem clara");
  ok(await page.locator("#gastei tbody tr:has-text('iFood')").count() === 1 && !/Poupança/.test(await page.textContent("#gastei")), "gastei onde: iFood aparece; investimento não conta como gasto");
  // Passar o dedo no gráfico mostra o dia sob ele na faixa de cima. O dia 6 existe em todo mês; no começo do mês ele
  // ainda não tem gasto ("Este mês —"), e a faixa mostra o dia do mesmo jeito. Antes o teste esperava "R$" e só passava
  // por sorte no dia 1º (a faixa começa no dia de hoje); no CI de 01/12/2026 não passou.
  const x6 = await page.evaluate(() => Object.values(window.Chart.instances).find((chart) => chart.canvas.closest(".pace-chart")).scales.x.getPixelForValue(5));
  await page.hover(".pace-chart canvas", { position: { x: x6, y: 120 } });
  await page.waitForFunction(() => /^Dia 6\s+· Este mês (R\$|—)/.test(document.querySelector(".pace-chart .chart-strip")?.innerText || ""));
  ok(true, "passar o dedo no gráfico mostra o dia na faixa de cima");
  await page.click("[data-compare=media]");
  await page.waitForSelector("[data-compare=media][aria-checked=true]");
  ok(new URL(page.url()).searchParams.get("comparar") === "media" && (await page.textContent("main")).includes("Média de 3 meses"), "comparar com a média de 3 meses");

  // Conta na recorrência: a escolhida ao lançar vale nos meses seguintes, e dá para trocar na lista.
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".page-head");
  await page.evaluate(async () => {
    const db = await import("/static/js/db.js");
    const f = await import("/static/js/finance.js");
    for (const [id, name] of [["a-banco", "Banco"], ["a-outro", "Poupança"]]) {
      await db.saveLocal("account", f.validate("account", { id, name, kind: "corrente", initialCents: 0, updatedAt: Date.now() }));
    }
  });
  await page.reload();
  await openTx(page);
  await page.fill("input[name=description]", "Internet");
  await page.fill("input[name=amount]", "100");
  await page.fill("input[name=date]", `${ym(prev)}-01`);
  await page.selectOption("select[name=account_id]", "a-banco");
  await page.check("input[name=repeat]");
  await page.click("form[data-form=transaction] button[type=submit]");
  const internet = () => page.evaluate(async () => {
    const l = await (await import("/static/js/db.js")).loadLedger();
    const r = l.recurring.find((x) => x.description === "Internet" && !x.deleted);
    return { account: r?.accountId || "", generated: l.transactions.filter((t) => r && t.id.startsWith(`rec-${r.id}-`)).map((t) => t.accountId || "") };
  });
  await page.waitForSelector(".tx-tabs a:has-text('Recorrências (')");
  await page.waitForTimeout(500);
  const saved = await internet();
  ok(saved.account === "a-banco" && saved.generated.length === 3 && saved.generated.every((a) => a === "a-banco"),
    `a recorrência guarda a conta nos 3 meses (${JSON.stringify(saved)})`);
  await page.click(".tx-tabs a:has-text('Recorrências')");
  await page.selectOption("#recorrentes li:has-text('Internet') select", "a-outro");
  await page.waitForTimeout(500);
  ok((await internet()).account === "a-outro", "dá para trocar a conta da recorrência na lista");

  ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors)}`);
} catch (err) {
  ok(false, err.message);
} finally {
  await browser.close();
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} falha(s)` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
