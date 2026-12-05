// Teste de ponta a ponta de "Vai dar até o próximo salário?" no Início.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich node forecast.test.mjs
import { chromium as chromiumEngine, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine; // BROWSER=webkit: o motor do Safari
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const PORT = 18091 + Number(process.env.PORT_OFFSET || 0);
const B = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), "finan-e2e-forecast-"));
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "OK   " : "FALHA"} ${msg}`);
  if (!cond) failures++;
};
const server = spawn(BIN, ["-data", dataDir, "-no-browser", "-addr", `127.0.0.1:${PORT}`], { stdio: "ignore" });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`${B}/healthz`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  watchErrors(page, errors);
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".page-head", { timeout: 20000 });
  const save = (items) => page.evaluate(async (list) => {
    const db = await import("/static/js/db.js");
    const f = await import("/static/js/finance.js");
    for (const [type, record] of list) await db.saveLocal(type, f.validate(type, { ...record, updatedAt: Date.now() }));
  }, items);
  // Datas relativas a hoje: o teste vale em qualquer dia do ano.
  const inDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return { day: d.getDate(), start: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, short: `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` };
  };
  const bank = { id: "a-banco", name: "Banco", kind: "corrente", initialCents: 100000 };
  const salary = { id: "r-sal", kind: "entrada", description: "Salário", amountCents: 500000, categoryId: "padrao-salario", accountId: "a-banco", ...inDays(10) };
  const rent = { id: "r-alu", kind: "saida", description: "Aluguel", amountCents: 150000, categoryId: "padrao-moradia", accountId: "a-banco", ...inDays(2) };
  const home = async () => {
    await page.goto(`${B}/`);
    await page.waitForSelector('[data-section="forecast"]', { timeout: 20000 });
    return (await page.textContent('[data-section="forecast"]')).replace(/\s+/g, " ");
  };
  await save([["account", bank], ["transaction", { id: "t-1", kind: "saida", description: "Mercado", amountCents: 1000, categoryId: "padrao-alimentacao", date: new Date().toLocaleDateString("sv") }]]);
  ok((await home()).includes("Repetir todo mês") && await page.locator('[data-section="forecast"] a[href="/lancamentos?novo=entrada"]').count() === 1,
    "sem salário recorrente, a previsão diz o que falta");
  await save([["recurring", salary], ["recurring", rent]]);
  const short = await home();
  ok(short.includes(`falta dinheiro em ${inDays(2).short}`) && short.includes("R$ 500,00") && short.includes(`salário`),
    `avisa o dia em que falta dinheiro (${short.slice(0, 160)})`);
  ok(await page.locator('[data-section="forecast"] details[open] li:has-text("Aluguel")').count() === 1 && short.includes("sem conta"),
    "quando falta, o dia a dia já vem aberto e avisa do lançamento sem conta");
  await save([["account", { ...bank, initialCents: 400000 }]]);
  const fine = await home();
  ok(fine.includes(`Dá para chegar ao salário de ${inDays(10).short}`) && fine.includes("R$ 2.500,00") && fine.includes("R$ 250,00 por dia"),
    `quando dá, mostra a sobra e o valor por dia (${fine.slice(0, 200)})`);
  ok(await page.locator('[data-section="forecast"] details:not([open])').count() === 1, "quando dá, o dia a dia fica a um toque");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "sem rolagem para o lado no celular");
  ok(errors.length === 0, `sem erros no navegador ${errors.join("; ")}`);
} catch (err) {
  ok(false, err.message);
} finally {
  await browser.close();
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failures ? `${failures} falha(s)` : "Tudo certo.");
process.exit(failures ? 1 : 0);
