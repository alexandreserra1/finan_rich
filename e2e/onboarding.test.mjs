// Regressões do guia de primeiro uso: vencimento em meses curtos e ano bissexto, saldo
// já contado, despesa vencida e não paga, voltar nos passos de dívida e meta, falha ao
// gravar, recarregar, repetições e sincronização entre dois aparelhos.
// O vencimento efetivo vem do motor em Go (Wasm); aqui só se confere que o guia o usa.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich node onboarding.test.mjs
import { serve } from "./server.mjs";
import { chromium as chromiumEngine, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine;
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const PORT = 18150 + Number(process.env.PORT_OFFSET || 0);
const B = `http://127.0.0.1:${PORT}`;
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "OK   " : "FALHA"} ${msg}`);
  if (!cond) failures++;
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errors = [];
const dirs = [];
const running = new Set(); // servidores ainda no ar: encerrados no fim, mesmo se um cenário falhar

// Servidor novo com dados vazios, para cada cenário.
async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "finan-e2e-onb-"));
  dirs.push(dir);
  const child = await serve(BIN, ["-data", dir, "-no-browser", "-addr", `127.0.0.1:${PORT}`], B);
  running.add(child);
  return child;
}
const records = async (type) => (await (await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"cursor":0}' })).json())
  .changes.filter((c) => c.type === type && !c.record.deleted).map((c) => c.record);
const stop = (child) => new Promise((done) => { running.delete(child); child.once("close", done); child.kill(); });
const push = (page) => page.evaluate(() => window.finanSync?.());

// Simula falha ao gravar registros que contêm `needle` (vazio = todos), no Worker do SQLite e no IndexedDB.
const failWrites = (page, needle) => page.evaluate((needle) => {
  const w = (window.__w ??= { post: Worker.prototype.postMessage, put: IDBObjectStore.prototype.put, hits: 0 });
  w.hits = 0;
  const boom = (text) => { w.hits++; throw new DOMException(`falha ao gravar (teste): ${text.length}`, "QuotaExceededError"); };
  Worker.prototype.postMessage = function (message, ...rest) {
    const text = JSON.stringify(message ?? "");
    if (text.includes("INSERT OR REPLACE INTO records") && text.includes(needle)) boom(text);
    return w.post.call(this, message, ...rest);
  };
  IDBObjectStore.prototype.put = function (value, ...rest) {
    const text = this.name === "records" ? JSON.stringify(value ?? "") : "";
    if (text && text.includes(needle)) boom(text);
    return w.put.call(this, value, ...rest);
  };
}, needle);
// Restaura os dois e diz se a falha chegou a disparar.
const stopFailing = (page) => page.evaluate(() => {
  const w = window.__w;
  Worker.prototype.postMessage = w.post;
  IDBObjectStore.prototype.put = w.put;
  return w.hits > 0;
});

async function open(date, { width = 1200 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  watchErrors(page, errors);
  if (date) await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  return page;
}
const step = async (page, n) => { await page.goto(`${B}/?passo=${n}`); await page.waitForSelector(".welcome h2"); };
const flashErr = (page, text) => page.waitForSelector(`.flash.err:has-text("${text}")`, { timeout: 4000 }).then(() => true, () => false);
const form = (page) => page.locator('.welcome [data-form="welcome"]');
const openMore = async (page) => { const d = page.locator(".welcome summary").first(); if (await d.count()) await d.click(); };

async function account(page, name = "Conta", initial = "5000,00") {
  await step(page, 1);
  await page.fill(".welcome input[name=name]", name);
  await page.fill(".welcome input[name=initial]", initial);
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(`.welcome .onb-list li:has-text("${name}")`);
}
async function income(page, { description = "Salário", amount = "3000,00", day = "5", inBalance } = {}) {
  await step(page, 2);
  await page.fill(".welcome input[name=description]", description);
  await page.fill(".welcome input[name=amount]", amount);
  await page.fill(".welcome input[name=day]", String(day));
  if (inBalance) await page.check(`.welcome input[name=in_balance][value=${inBalance}]`);
}
const submit = (page) => page.click(".welcome button[type=submit]");

try {
  // ---------- Vencimento em meses curtos e ano bissexto ----------
  // [hoje, dia digitado, a pergunta "já está no saldo?" deve aparecer]
  const calendar = [
    ["2027-04-30", 31, true, "abril: dia 31 vira 30, que é hoje"],
    ["2027-04-29", 31, false, "abril: dia 31 vira 30, que ainda não chegou"],
    ["2027-02-28", 29, true, "fevereiro comum: dia 29 vira 28"],
    ["2027-02-28", 30, true, "fevereiro comum: dia 30 vira 28"],
    ["2027-02-28", 31, true, "fevereiro comum: dia 31 vira 28"],
    ["2028-02-29", 30, true, "fevereiro bissexto, dia 29: dia 30 vira 29"],
    ["2028-02-29", 31, true, "fevereiro bissexto, dia 29: dia 31 vira 29"],
    ["2028-02-28", 29, false, "fevereiro bissexto, dia 28: o dia 29 ainda não chegou"],
    ["2027-01-31", 31, true, "janeiro: dia 31 é hoje"],
    ["2027-06-14", 15, false, "mês comum: dia 15 ainda não chegou"],
  ];
  const server = await fresh();
  {
    const page = await open("2027-04-30");
    await account(page);
    await income(page);
    for (const [date, day, want, label] of calendar) {
      await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
      await page.goto(`${B}/?passo=2`);
      await page.waitForSelector(".welcome h2");
      await openMore(page);
      await page.fill(".welcome input[name=day]", String(day));
      const shown = await page.locator("[data-in-balance]").isVisible();
      ok(shown === want, `${date} dia ${day}: ${want ? "pergunta o saldo" : "não pergunta"} (${label})`);
    }
    await page.context().close();
  }
  await stop(server);

  // Escolhas e o que o motor gera, no fim do mês curto.
  for (const [choice, expectTx] of [["sim", false], ["nao", true]]) {
    const s = await fresh();
    const page = await open("2027-04-30");
    await account(page);
    await income(page, { description: "Aluguel recebido", amount: "1000,00", day: 31, inBalance: choice });
    await submit(page);
    await page.waitForSelector('.welcome .onb-list li:has-text("Aluguel recebido")');
    await push(page);
    const rec = (await records("recurring")).find((r) => r.description === "Aluguel recebido");
    await page.goto(`${B}/`);
    await page.waitForTimeout(800);
    await push(page);
    const tx = (await records("transaction")).filter((t) => t.description === "Aluguel recebido");
    ok(rec?.start === (choice === "sim" ? "2027-05" : "2027-04"), `dia 31 em 30/04, "${choice}": a recorrência começa em ${choice === "sim" ? "maio" : "abril"}`);
    ok(expectTx ? tx.length === 1 && tx[0].date === "2027-04-30" : tx.length === 0,
      expectTx ? "o motor lança em 30/04 (último dia do mês) e o guia perguntou antes" : "com o valor já no saldo, nada é lançado neste mês (sem contar duas vezes)");
    await page.context().close();
    await stop(s);
  }

  // ---------- Saldo já contado, despesa vencida e totais do mês ----------
  for (const [choice, entradas, saldo] of [["sim", "R$ 0,00", "R$ 5.000,00"], ["nao", "R$ 3.000,00", "R$ 8.000,00"]]) {
    const s = await fresh();
    const page = await open("2026-12-15");
    await account(page, "Conta", "5000,00");
    await income(page, { amount: "3000,00", day: 5, inBalance: choice });
    ok((await page.locator("[data-in-balance]").innerText()).includes("não entra nos totais deste mês"), `"${choice}": o texto avisa o efeito nos totais do mês`);
    await submit(page);
    await page.waitForSelector('.welcome .onb-list li:has-text("Salário")');
    await page.click('.welcome [data-action="finish"]');
    await page.waitForSelector("text=Entradas do mês");
    const text = await page.locator("#app").innerText();
    ok(text.includes(`Entradas do mês\n${entradas}`) || new RegExp(`Entradas do mês\\s+${entradas.replace(/[$.]/g, "\\$&")}`).test(text), `salário ${choice === "sim" ? "já no saldo" : "ainda não no saldo"}: Entradas do mês ${entradas}`);
    ok(text.includes(saldo), `salário ${choice === "sim" ? "já no saldo" : "ainda não no saldo"}: saldo das contas ${saldo}, sem contar duas vezes`);
    await page.context().close();
    await stop(s);
  }
  {
    // Despesa vencida e ainda não paga: entra agora, no dia do vencimento, e o texto diz isso.
    const s = await fresh();
    const page = await open("2026-12-15");
    await account(page, "Conta", "2000,00");
    await step(page, 3);
    await page.fill(".welcome input[name=description]", "Internet");
    await page.fill(".welcome input[name=amount]", "120,00");
    await page.fill(".welcome input[name=day]", "10");
    ok((await page.locator("[data-in-balance]").isVisible()) && (await page.locator("[data-in-balance]").innerText()).includes("ainda não paguei"), "despesa com dia já passado pergunta e oferece 'ainda não paguei'");
    await page.check(".welcome input[name=in_balance][value=nao]");
    await submit(page);
    await page.waitForSelector('.welcome .onb-list li:has-text("Internet")');
    await page.goto(`${B}/`); await page.waitForTimeout(800); await push(page);
    const tx = (await records("transaction")).filter((t) => t.description === "Internet");
    ok(tx.length === 1 && tx[0].date === "2026-12-10" && tx[0].amountCents === 12000, "despesa vencida e não paga vira um lançamento em 10/12 (uma vez)");
    await page.context().close();
    await stop(s);
  }

  // ---------- Voltar às etapas de dívida e meta depois de salvar ----------
  {
    const s = await fresh();
    const page = await open("2026-12-15");
    await step(page, 5);
    await page.fill(".welcome input[name=name]", "Cartão");
    await page.fill(".welcome input[name=balance]", "1000,00");
    await page.fill(".welcome input[name=rate]", "12,5");
    await submit(page);
    await page.waitForURL(/passo=6/);
    await page.goBack();
    await page.waitForSelector('.welcome .onb-list li:has-text("Cartão")');
    ok(await page.locator('.welcome .onb-list li:has-text("Cartão")').count() === 1 && await page.locator('.welcome [data-action="next"]:has-text("Continuar")').isVisible(),
      "voltar ao passo das dívidas mostra o que já foi salvo e o botão Continuar");
    ok(!(await page.locator('.welcome :text("Não tenho dívidas")').count()), "com dívida salva, 'Não tenho dívidas' não aparece");
    await openMore(page);
    await page.fill(".welcome input[name=name]", "cartão");
    await page.fill(".welcome input[name=balance]", "1000,00");
    await submit(page);
    ok(await flashErr(page, "já cadastrou a dívida"), "repetir a mesma dívida depois de voltar é barrado com aviso");
    await push(page);
    ok((await records("debt")).length === 1, "continua uma dívida só");
    await page.click('.welcome [data-action="next"]:has-text("Continuar")');
    await page.waitForURL(/passo=6/);
    await page.fill(".welcome input[name=name]", "Reserva de emergência");
    await page.fill(".welcome input[name=target]", "6000,00");
    await submit(page);
    await page.waitForSelector("text=Pronto!");
    await step(page, 6);
    ok(await page.locator('.welcome .onb-list li:has-text("Reserva de emergência")').count() === 1 && await page.locator('.welcome [data-action="finish-summary"]').isVisible(),
      "reabrir o passo da meta mostra a meta criada e o botão Terminar");
    await openMore(page);
    await page.fill(".welcome input[name=name]", "Reserva de Emergência");
    await page.fill(".welcome input[name=target]", "6000,00");
    await submit(page);
    ok(await flashErr(page, "já criou a meta"), "repetir a meta é barrado com aviso");
    await page.click('.welcome [data-action="finish-summary"]');
    await page.waitForSelector("text=Pronto!");
    await push(page);
    ok((await records("goal")).length === 1, "continua uma meta só");
    await page.context().close();
    await stop(s);
  }

  // ---------- Falha ao gravar: nada some, nada duplica ao tentar de novo ----------
  {
    const s = await fresh();
    const page = await open("2026-12-15");
    await step(page, 5);
    // O banco é SQLite num Worker, ou IndexedDB quando o SQLite não abre (WebKit): a falha vale nos dois.
    await failWrites(page, "");
    await page.fill(".welcome input[name=name]", "Empréstimo");
    await page.fill(".welcome input[name=balance]", "3000,00");
    await submit(page);
    ok(await flashErr(page, "falha ao gravar"), "falha ao gravar a dívida mostra o erro");
    ok(await page.locator(".welcome button[type=submit]").isEnabled() && /Empréstimo/.test(await page.inputValue(".welcome input[name=name]")), "o botão volta e o que a pessoa digitou fica na tela");
    ok(page.url().includes("passo=5"), "continua no mesmo passo");
    ok(await stopFailing(page), "a falha de gravação foi mesmo disparada");
    await submit(page);
    await page.waitForURL(/passo=6/);
    await push(page);
    ok((await records("debt")).length === 1, "repetir depois da falha grava uma dívida só");

    // Meta gravada, mas o aviso de guia concluído falha: repetir não cria outra meta.
    await failWrites(page, "pref:primeiro-uso");
    await page.fill(".welcome input[name=name]", "Viagem");
    await page.fill(".welcome input[name=target]", "4000,00");
    await submit(page);
    ok(await flashErr(page, "falha ao gravar"), "falha ao concluir o guia mostra o erro");
    ok(await stopFailing(page), "a falha só na preferência foi mesmo disparada");
    await submit(page);
    await page.waitForSelector("text=Pronto!");
    await push(page);
    ok((await records("goal")).length === 1 && (await records("goal"))[0].name === "Viagem", "tentar de novo conclui o guia sem duplicar a meta");
    await page.context().close();
    await stop(s);
  }

  // ---------- Recarregar e retomar ----------
  {
    const s = await fresh();
    const page = await open("2026-12-15");
    await account(page, "Nubank");
    await page.goto(`${B}/`);
    await page.waitForSelector(".welcome");
    ok(await page.locator('.welcome :text("Começar agora")').count() > 0, "com só a conta salva, abrir o app volta à abertura do guia");
    await page.click('.welcome :text("Começar agora")');
    await page.waitForSelector(".welcome h2");
    ok(page.url().includes("passo=1") && await page.locator('.welcome .onb-list li:has-text("Nubank")').count() === 1, "o passo 1 mostra a conta já salva (não pede de novo)");
    await income(page, { amount: "3000,00", day: 20 });
    await submit(page);
    await page.waitForSelector('.welcome .onb-list li:has-text("Salário")');
    await page.reload();
    await page.waitForSelector(".welcome h2");
    ok(page.url().includes("passo=2") && await page.locator('.welcome .onb-list li:has-text("Salário")').count() === 1, "recarregar no meio do passo continua nele, com a renda salva");
    await page.goto(`${B}/`);
    await page.waitForTimeout(800);
    ok(await page.locator(".welcome").count() === 0, "com renda cadastrada, abrir o app já leva ao Painel (o guia segue em Ajustes)");
    await page.context().close();
    await stop(s);
  }

  // ---------- Repetições além do duplo clique ----------
  {
    const s = await fresh();
    const page = await open("2026-12-15");
    await account(page, "Nubank");
    await step(page, 1);
    await openMore(page);
    await page.fill(".welcome input[name=name]", " nubank ");
    await submit(page);
    ok(await flashErr(page, "já tem a conta"), "a mesma conta, escrita de outro jeito, é barrada");
    await income(page, { amount: "3000,00", day: 20 });
    await submit(page);
    await page.waitForSelector('.welcome .onb-list li:has-text("Salário")');
    await openMore(page);
    await page.fill(".welcome input[name=description]", "salário");
    await page.fill(".welcome input[name=amount]", "3000,00");
    await page.fill(".welcome input[name=day]", "20");
    await submit(page);
    ok(await flashErr(page, "já está na lista"), "a mesma renda (nome, valor e dia) é barrada");
    await page.fill(".welcome input[name=description]", "Salário");
    await page.fill(".welcome input[name=amount]", "3500,00");
    await submit(page);
    await page.waitForSelector('.welcome .onb-list li:has-text("3.500,00")');
    await push(page);
    ok((await records("recurring")).filter((r) => r.kind === "entrada").length === 2, "mesmo nome com valor diferente é outra renda (duas)");
    await page.context().close();
    await stop(s);
  }

  // ---------- Dois aparelhos ----------
  {
    const s = await fresh();
    const a = await open("2026-12-15");
    const b = await open("2026-12-15");
    await account(a, "Nubank");
    await income(a, { amount: "3000,00", day: 20 });
    await submit(a);
    await a.waitForSelector('.welcome .onb-list li:has-text("Salário")');
    await a.click('.welcome [data-action="finish"]');
    await a.waitForSelector("text=Entradas do mês");
    await push(a);
    await b.goto(`${B}/`);
    await b.waitForSelector("#app h1");
    await push(b);
    await b.goto(`${B}/`);
    await b.waitForTimeout(800);
    ok(await b.locator(".welcome").count() === 0, "o outro aparelho, depois de sincronizar, não vê o guia");
    await step(b, 1);
    ok(await b.locator('.welcome .onb-list li:has-text("Nubank")').count() === 1, "reabrir o guia no outro aparelho mostra a conta uma vez");
    await step(b, 2);
    ok(await b.locator('.welcome .onb-list li:has-text("Salário")').count() === 1, "a renda chegou uma vez só");
    await push(b);
    await push(a);
    ok((await records("account")).length === 1 && (await records("recurring")).length === 1, "sincronizar de novo nos dois lados não duplica nada");
    await a.context().close();
    await b.context().close();
    await stop(s);
  }

  ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors.slice(0, 3))}`);
} finally {
  await browser.close();
  for (const child of [...running]) child.kill();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} falha(s)` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
