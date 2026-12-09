// Teste de ponta a ponta do primeiro uso guiado, do orçamento por categoria e
// da busca nos lançamentos.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich node budget.test.mjs
import { serve } from "./server.mjs";
import { chromium as chromiumEngine, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine; // BROWSER=webkit: o motor do Safari
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const OFF = Number(process.env.PORT_OFFSET || 0); // PORT_OFFSET=100: roda ao lado de outra cópia do repositório
const PORT = 18085 + OFF;
const B = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), "finan-e2e-budget-"));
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
const server = await serve(BIN, ["-data", dataDir, "-no-browser", "-addr", `127.0.0.1:${PORT}`], B);
const records = async (type) => (await (await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"cursor":0}' })).json())
  .changes.filter((c) => c.type === type && !c.record.deleted).map((c) => c.record);

const alerts = (page) => page.evaluate(async () => {
  const finance = await import("/static/js/finance.js");
  const ledger = await (await import("/static/js/db.js")).loadLedger();
  return finance.alerts(ledger, (await import("/static/js/ui.js")).today());
});

const pad = (n) => String(n).padStart(2, "0");
const now = new Date();
const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const prevMonth = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  watchErrors(page, errors);
  page.on("dialog", (d) => d.accept());

  // ---------- Primeiro uso ----------
  const nowD = new Date();
  const todayDay = nowD.getDate();
  const nextMonth = `${new Date(nowD.getFullYear(), nowD.getMonth() + 1, 1).getFullYear()}-${pad(new Date(nowD.getFullYear(), nowD.getMonth() + 1, 1).getMonth() + 1)}`;
  const curMonth = `${nowD.getFullYear()}-${pad(nowD.getMonth() + 1)}`;
  await page.goto(`${B}/`);
  await page.waitForSelector(".welcome-empty", { timeout: 20000 });
  ok(true, "sem lançamentos, o Painel mostra o passo a passo");
  // Quem pula tudo não cadastra nada e cai no Painel normal.
  await page.click(".welcome-empty a[href='/?passo=1']", { timeout: 20000 });
  await page.waitForSelector(".welcome:has-text('Passo 1 de 6')", { timeout: 20000 });
  await page.click(".welcome [data-action=finish]");
  await page.waitForSelector('[data-section="money-now"]');
  const skipped = await Promise.all(["account", "recurring", "debt", "goal"].map(records));
  ok(skipped.every((l) => l.length === 0), "pular tudo não cadastra nada");

  await page.goto(`${B}/?passo=1`);
  await page.waitForSelector(".welcome:has-text('Passo 1 de 6')", { timeout: 20000 });
  ok(await page.evaluate(() => document.activeElement?.tagName === "H2" && !!document.activeElement.closest(".welcome")),
    "ao abrir um passo, o foco vai para o título (teclado e leitor de tela)");
  // Passo 1: conta. Clique repetido e reenvio não duplicam.
  await page.fill(".welcome input[name=name]", "Nubank");
  await page.fill(".welcome input[name=initial]", "2.000");
  await page.dblclick(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Nubank')");
  await page.reload();
  await page.waitForSelector(".welcome .onb-list li:has-text('Nubank')");
  ok((await records("account")).filter((a) => !a.deleted).length === 1, "clique duplo e recarregar não duplicam a conta");
  ok((await records("account"))[0].initialCents === 200000, "o saldo inicial vai como centavos");
  await page.click(".welcome [data-action=next]");
  await page.waitForSelector(".welcome:has-text('Passo 2 de 6')");
  ok(new URL(page.url()).searchParams.get("passo") === "2", "o passo fica no endereço");

  // Passo 2: renda. Duas fontes, em dias diferentes, na conta cadastrada.
  await page.fill(".welcome input[name=description]", "Salário CLT");
  await page.fill(".welcome input[name=amount]", "4.000");
  await page.fill(".welcome input[name=day]", "1");
  ok(await page.locator(".welcome select[name=account_id]").inputValue() !== "", "a renda já vem na conta cadastrada");
  ok(await page.isVisible(".welcome [data-in-balance]"), "dia que já passou neste mês pergunta se já está no saldo");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Salário CLT')");
  await page.click(".welcome summary:has-text('Adicionar outra')");
  await page.fill(".welcome input[name=description]", "Salário PJ");
  await page.fill(".welcome input[name=amount]", "1.000");
  await page.fill(".welcome input[name=day]", "2");
  if (todayDay >= 2) await page.check(".welcome input[name=in_balance][value=nao]"); // ainda não está no saldo: lança agora
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Salário PJ')");
  await page.click(".welcome [data-action=next]");
  await page.waitForSelector(".welcome:has-text('Passo 3 de 6')");
  await page.goBack();
  await page.waitForSelector(".welcome:has-text('Passo 2 de 6')");
  await page.goForward();
  await page.waitForSelector(".welcome:has-text('Passo 3 de 6')");
  ok(true, "voltar e avançar andam entre os passos");

  // Passo 3: gasto fixo.
  await page.fill(".welcome input[name=description]", "Aluguel");
  await page.fill(".welcome input[name=amount]", "1.200");
  await page.fill(".welcome input[name=day]", "10");
  await page.selectOption(".welcome select[name=category_id]", { index: 0 });
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Aluguel')");
  // Vencendo hoje e ainda não no saldo: o lançamento de hoje já nasce.
  await page.click(".welcome summary:has-text('Adicionar outro')");
  await page.fill(".welcome input[name=description]", "Conta de hoje");
  await page.fill(".welcome input[name=amount]", "17");
  await page.fill(".welcome input[name=day]", String(todayDay));
  await page.check(".welcome input[name=in_balance][value=nao]");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Conta de hoje')");
  // Vencimento futuro neste mês: não pergunta nada e não gera lançamento antes da data.
  if (todayDay < 28) {
    await page.click(".welcome summary:has-text('Adicionar outro')");
    await page.fill(".welcome input[name=description]", "Conta futura");
    await page.fill(".welcome input[name=amount]", "70");
    await page.fill(".welcome input[name=day]", String(todayDay + 1));
    ok(await page.locator(".welcome [data-in-balance]").isHidden(), "vencimento que ainda vai chegar não pergunta sobre o saldo");
    await page.click(".welcome button[type=submit]");
    await page.waitForSelector(".welcome .onb-list li:has-text('Conta futura')");
  }
  await page.click(".welcome [data-action=next]");
  await page.waitForSelector(".welcome:has-text('Passo 4 de 6')");

  // Passo 4: divisão (como era o passo 2).
  await page.fill(".welcome input[name=necessidades]", "55");
  await page.fill(".welcome input[name=desejos]", "25");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome:has-text('Passo 5 de 6')");
  await page.fill(".welcome input[name=name]", "Cartão");
  await page.fill(".welcome input[name=balance]", "1.500");
  await page.fill(".welcome input[name=rate]", "10");
  await page.fill(".welcome input[name=min_payment]", "200");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome:has-text('Passo 6 de 6')");
  await page.fill(".welcome input[name=target]", "6.000");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector('[data-section="money-now"]');
  ok(await page.isVisible(".flash:has-text('Pronto!')"), "ao terminar, mostra o Painel montado");
  const insights = page.locator('[data-section="insights"] [data-insight]');
  ok(await page.locator('[data-section="insights"]').isVisible() && await insights.count() <= 3,
    "o Início mostra até três insights compactos, sem exigir um achado para cada pessoa do time");
  await page.evaluate(() => window.finanSync());
  const [accts, rec, prefs, debts, goals, txs] = await Promise.all(["account", "recurring", "pref", "debt", "goal", "transaction"].map(records));
  const split = prefs.find((p) => p.id === "split")?.value;
  const clt = rec.find((r) => r.description === "Salário CLT"), pj = rec.find((r) => r.description === "Salário PJ"), rent = rec.find((r) => r.description === "Aluguel");
  ok(rec.length >= 3 && clt?.kind === "entrada" && clt.amountCents === 400000 && clt.day === 1 && pj?.amountCents === 100000 && pj.day === 2,
    "duas fontes de renda viram duas recorrências");
  ok(clt.accountId === accts[0].id && rent?.kind === "saida" && rent.amountCents === 120000 && rent.day === 10 && rent.accountId === accts[0].id,
    "renda e gasto fixo ficam ligados à conta");
  ok(clt.start === nextMonth, "dia já passado e já no saldo: começa a contar no mês que vem (sem contar duas vezes)");
  ok(pj.start === curMonth, "ainda não está no saldo: conta neste mês");
  ok(txs.filter((t) => t.date.startsWith(curMonth) && t.description === "Salário CLT").length === 0, "o salário que já está no saldo não vira lançamento extra");
  ok(todayDay < 2 || txs.some((t) => t.description === "Salário PJ" && t.date.startsWith(curMonth)), "o que ainda não está no saldo vira lançamento do mês");
  const hoje = rec.find((r) => r.description === "Conta de hoje"), futura = rec.find((r) => r.description === "Conta futura");
  ok(hoje?.start === curMonth && txs.some((t) => t.description === "Conta de hoje" && t.date === `${curMonth}-${pad(todayDay)}`), "recorrência na data atual gera o lançamento de hoje (não é só previsão)");
  ok(todayDay >= 28 || (futura?.start === curMonth && !txs.some((t) => t.description === "Conta futura")), "recorrência futura fica só cadastrada, sem lançamento antes da data");
  ok(split?.necessidades === 55 && split?.desejos === 25 && split?.investimentos === 20, "passo 4 salvou a divisão do salário");
  ok(debts.length === 1 && debts[0].monthlyRateBp === 1000 && debts[0].minPaymentCents === 20000, "passo 5 cadastrou a dívida");
  ok(goals.length === 1 && goals[0].name === "Reserva de emergência" && goals[0].targetCents === 600000, "passo 6 criou a meta");
  ok(prefs.some((p) => p.id === "primeiro-uso"), "o fim do guia vale para os outros aparelhos");
  await page.reload();
  await page.waitForSelector('[data-section="money-now"]');
  ok(await page.locator(".welcome").count() === 0, "depois do guia, o Painel abre normal");
  // Quem já usa o app não vê o guia: lançamento, recorrência ou o fim do guia bastam; só registros apagados não contam.
  const showFn = (ledger) => page.evaluate(async (l) => (await import("/static/js/pages/welcome.js")).show({ ledger: l, params: new URLSearchParams() }), ledger);
  const empty = { transactions: [], recurring: [], prefs: [] };
  ok(await showFn(empty) === true && await showFn({ ...empty, transactions: [{ id: "x", deleted: true }] }) === true, "sem nada (ou só com registros apagados), o guia abre");
  ok(await showFn({ ...empty, transactions: [{ id: "x" }] }) === false && await showFn({ ...empty, recurring: [{ id: "r" }] }) === false
    && await showFn({ ...empty, prefs: [{ id: "primeiro-uso" }] }) === false, "usuário existente (lançamento, recorrência ou guia concluído) não vê o guia de novo");
  // Conta existente: reabrir o guia mostra o que já há, sem duplicar.
  await page.goto(`${B}/?passo=1`);
  await page.waitForSelector(".welcome .onb-list li:has-text('Nubank')");
  ok((await records("account")).filter((a) => !a.deleted).length === 1, "reabrir o guia mostra a conta existente sem criar outra");
  // Sem conexão: o guia grava no aparelho e a lista já mostra o que entrou.
  await page.context().setOffline(true);
  await page.click(".welcome summary:has-text('Adicionar outra conta')");
  await page.fill(".welcome input[name=name]", "Carteira offline");
  await page.click(".welcome button[type=submit]");
  await page.waitForSelector(".welcome .onb-list li:has-text('Carteira offline')");
  ok(await page.locator(".welcome .onb-list li").count() === 2, "sem conexão, a conta fica salva no aparelho e aparece no guia");
  await page.context().setOffline(false);
  // Telas estreitas: sem rolagem lateral em nenhum passo.
  for (const w of [320, 390]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const n of [1, 2, 3, 4, 5, 6]) {
      await page.goto(`${B}/?passo=${n}`);
      await page.waitForSelector(`.welcome:has-text('Passo ${n} de 6')`);
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `passo ${n} cabe em ${w}px`);
    }
  }
  await page.setViewportSize({ width: 1200, height: 900 });

  // ---------- Orçamento por categoria ----------
  await page.goto(`${B}/categorias`);
  await page.click(".limit-row:has-text('Restaurantes e delivery') [data-edit]");
  await page.fill("#category-modal input[name=budget]", "100");
  await page.click("#category-modal button[type=submit]");
  await page.waitForSelector(".flash:has-text('Orçamento de Restaurantes e delivery: R$ 100,00 por mês.')");
  await page.evaluate(() => window.finanSync());
  ok((await records("category")).find((c) => c.name === "Restaurantes e delivery")?.budgetCents === 10000, "teto salvo na categoria e sincronizado");

  const add = async (description, amount, category, date) => {
    await openTx(page);
    await page.fill("form[data-form=transaction] input[name=description]", description);
    await page.fill("form[data-form=transaction] input[name=amount]", amount);
    await page.selectOption("form[data-form=transaction] select[name=category_id]", { label: category });
    if (date) await page.fill("form[data-form=transaction] input[name=date]", date);
    await page.click("form[data-form=transaction] button[type=submit]");
    await page.waitForSelector(`td:has-text('${description}')`);
  };
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card");
  await add("iFood pizza", "45", "Restaurantes e delivery · Desejos");
  await add("Padaria Açúcar", "35", "Restaurantes e delivery · Desejos");
  await add("Pão de Açúcar", "120", "Mercado · Necessidades");
  await page.goto(`${B}/`);
  await page.waitForSelector('[data-section="insights"]');
  const near = (await alerts(page)).find((alert) => alert.kind === "budget-near" && alert.title.includes("Restaurantes e delivery"));
  ok(!!near && (await page.locator('[data-section="insights"]').innerText()).includes(near.title), "o Início mostra o alerta de orçamento calculado pelo Go ao chegar a 80%");
  // Os avisos ficam no sininho do cabeçalho (no computador, ao lado da marca).
  const bell = page.locator("[data-bell]:visible");
  const openBell = async () => { if (await page.locator("#avisos").isHidden()) await bell.click(); };
  ok(await page.locator(".alerts, .alert").count() === 0 && await bell.locator("[data-bell-count]").textContent() === "1" &&
    (await bell.getAttribute("aria-label")) === "Avisos: 1 novo", "o Painel não tem mais a faixa de avisos: o sininho mostra quantos há");
  await openBell();
  ok(await page.isVisible("#avisos .bell-item.warn:has-text('Orçamento de Restaurantes e delivery em 80%')"), "aviso ao chegar a 80%");
  ok(await page.locator("#avisos .bell-item:has-text('em 80%') b").textContent() === "Lia" &&
    await page.locator("#avisos .bell-item:has-text('em 80%') img.face").evaluate((i) => i.complete && i.naturalWidth > 0), "o aviso vem da Lia, com o rosto dela");
  await page.keyboard.press("Escape");
  ok(await page.locator("#avisos").isHidden() && await page.evaluate(() => document.activeElement?.hasAttribute("data-bell")), "Esc fecha a lista e volta ao sininho");
  await openBell();
  await page.click("#avisos .bell-item:has-text('em 80%') .ask-team");
  await page.waitForSelector(".team-member[data-agent=lia][aria-pressed=true]");
  ok(await page.inputValue("textarea[name=message]") === "Como chego no fim do mês sem estourar o orçamento de Restaurantes e delivery?" &&
    page.url() === `${B}/chat` && await page.evaluate(() => document.activeElement?.name) === "message",
    "'Perguntar para Lia' no aviso abre o Consultor com a Lia e a pergunta já escrita");
  await page.waitForSelector("[data-bell]:visible", { timeout: 20000 });
  ok(await bell.locator("[data-bell-count]").isHidden(), "o sininho também está no Consultor do computador, já sem o aviso tocado");
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card");
  await add("iFood lanche", "30", "Restaurantes e delivery · Desejos");
  await page.goto(`${B}/`);
  await page.waitForSelector('[data-section="insights"]');
  await openBell();
  ok(await page.locator("#avisos .bell-item").count() === 1 && await page.isVisible("#avisos .bell-item.danger:has-text('Orçamento de Restaurantes e delivery estourou')"),
    "o aviso de 80% saiu ao ser tocado; o de orçamento estourado é outro e aparece");
  const over = (await alerts(page)).find((alert) => alert.kind === "budget-over" && alert.title.includes("Restaurantes e delivery"));
  ok(!!over && (await page.locator('[data-section="insights"]').innerText()).includes(over.title), "o Início mostra o alerta de orçamento estourado calculado pelo Go");
  await page.goto(`${B}/analise`);
  await page.waitForSelector(".pace-chart canvas");
  ok(/Categorias e seus limites[\s\S]*R\$ 110,00[\s\S]*Teto R\$ 100,00/.test(await page.textContent("main")), "Análise mostra os orçamentos");

  // O aviso leva aos lançamentos da categoria e sai da lista.
  await page.goto(`${B}/`);
  await page.waitForSelector('[data-section="insights"]');
  await openBell();
  await page.click("#avisos .bell-item:has-text('estourou') .bell-main");
  await page.waitForSelector(".filter-total");
  ok(await page.locator("tbody tr.tx-row").count() === 3 && (await page.textContent(".filter-total")).includes("R$ 110,00"), "o aviso abre os lançamentos filtrados pela categoria");
  ok(await bell.locator("[data-bell-count]").isHidden() && (await bell.getAttribute("aria-label")) === "Avisos: nenhum novo", "o aviso tocado sai do sininho");
  await page.evaluate(() => window.finanSync());
  const cleared = (await records("pref")).find((p) => p.id === "avisos-limpos")?.value || [];
  ok(cleared.some((id) => id.startsWith("budget-near:")) && cleared.some((id) => id.startsWith("budget-over:")), "o que foi limpo vai na sincronização (some nos outros aparelhos)");
  // "Limpar tudo": um aviso novo (Mercado estourou) aparece e é limpo junto.
  await page.goto(`${B}/categorias`);
  await page.click(".limit-row:has-text('Mercado') [data-edit]");
  await page.fill("#category-modal input[name=budget]", "100");
  await page.click("#category-modal button[type=submit]");
  await page.waitForSelector(".flash:has-text('Orçamento de Mercado')");
  await openBell();
  await page.waitForSelector("#avisos .bell-item:has-text('Orçamento de Mercado')");
  await page.click("#avisos [data-bell-clear]");
  await page.waitForSelector("#avisos .bell-empty");
  ok(await bell.locator("[data-bell-count]").isHidden(), "Limpar tudo esvazia o sininho");

  // ---------- Busca e filtros ----------
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card");
  await add("Pão de Açúcar antigo", "50", "Mercado · Necessidades", `${prevMonth}-10`);
  ok(await page.locator(".flash:has-text('Lançamento salvo.')").count() === 1, "lançamento de outro mês: a tela vai para o mês dele e mantém o aviso de salvo");
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector("form[data-form=filter]");
  await page.fill("input[name=busca]", "ACUCAR");
  await page.press("input[name=busca]", "Enter");
  await page.waitForSelector(".filter-total");
  const descs = async () => (await page.locator("tbody .tx-desc").allTextContents()).map((s) => s.trim()).sort().join("|");
  ok(new URL(page.url()).searchParams.get("busca") === "ACUCAR", "a busca fica no endereço");
  ok(await descs() === "Padaria Açúcar|Pão de Açúcar" && (await page.textContent(".filter-total")).includes("R$ 155,00"),
    `busca sem acento nem maiúscula, com o total do achado (${await descs()})`);
  await page.selectOption("form[data-form=filter] select[name=categoria]", { label: "Restaurantes e delivery" });
  await page.waitForFunction(() => new URL(location.href).searchParams.get("categoria"));
  ok(await descs() === "Padaria Açúcar" && (await page.textContent(".filter-total")).includes("R$ 35,00"), "filtro por categoria");
  await page.goBack();
  await page.waitForFunction(() => !new URL(location.href).searchParams.get("categoria"));
  ok(await descs() === "Padaria Açúcar|Pão de Açúcar", "voltar desfaz o último filtro");
  await page.goForward();
  await page.waitForFunction(() => new URL(location.href).searchParams.get("categoria"));
  ok(await descs() === "Padaria Açúcar", "avançar refaz");
  await page.goto(`${B}/lancamentos?busca=acucar`);
  await page.waitForSelector("form[data-form=filter]");
  await page.check("form[data-form=filter] input[name=todos]");
  await page.waitForFunction(() => new URL(location.href).searchParams.get("todos"));
  await page.waitForSelector(".filter-total");
  ok(await descs() === "Padaria Açúcar|Pão de Açúcar|Pão de Açúcar antigo" && (await page.textContent(".filter-total")).includes("R$ 205,00"),
    "em todos os meses acha também o mês passado");
  await page.goto(`${B}/lancamentos?tipo=entrada&todos=1`);
  await page.waitForSelector(".filter-total");
  ok((await descs()).split("|").every((d) => d.startsWith("Salário")), "filtro por tipo (só entradas)");
  await page.goto(`${B}/lancamentos?min=40&max=50`);
  await page.waitForSelector(".filter-total");
  ok(await descs() === "iFood pizza", "faixa de valor");
  await page.goto(`${B}/lancamentos?busca=nada-disso`);
  await page.waitForSelector("text=Nada encontrado com esses filtros.");
  ok(true, "sem resultado, avisa");

  // Celular estreito: nada sai da tela.
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of ["/lancamentos?busca=acucar", "/categorias", "/"]) {
    await page.goto(`${B}${path}`);
    await page.waitForSelector("main h1");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(overflow <= 0, `em 320 px, ${path} cabe na tela (${overflow})`);
  }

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
