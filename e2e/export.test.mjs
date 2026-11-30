// Teste de ponta a ponta das notas, da exportação e do backup no navegador.
//
// Cria notas e lançamentos, baixa planilha, PDF, CSV e backup (gerados no
// aparelho, pelo WebAssembly), apaga tudo e restaura o backup.
// Uso (na pasta e2e): FINANRICH_BIN=../dist/finanrich node export.test.mjs
import { chromium as chromiumEngine, webkit } from "playwright";
const chromium = process.env.BROWSER === "webkit" ? webkit : chromiumEngine; // BROWSER=webkit: o motor do Safari
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchErrors } from "./errors.mjs";

const BIN = process.env.FINANRICH_BIN || "../dist/finanrich";
const OFF = Number(process.env.PORT_OFFSET || 0); // PORT_OFFSET=100: roda ao lado de outra cópia do repositório
const PORT = 18092 + OFF;
const B = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), "finan-e2e-export-"));
const downloads = mkdtempSync(join(tmpdir(), "finan-e2e-downloads-"));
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

// download clica no botão e devolve { name, bytes } do arquivo baixado.
async function download(page, selector) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(selector)]);
  const path = join(downloads, dl.suggestedFilename());
  await dl.saveAs(path);
  return { name: dl.suggestedFilename(), bytes: readFileSync(path), path };
}
const waitSynced = (page) => page.evaluate(() => window.finanSync());

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  watchErrors(page, errors);
  page.on("dialog", (d) => d.accept());

  // Dados: um lançamento e duas notas.
  await page.goto(`${B}/lancamentos`);
  await page.waitForSelector(".tx-card", { timeout: 20000 });
  await openTx(page);
  await page.fill("input[name=description]", "Mercado do mês");
  await page.fill("input[name=amount]", "812,40");
  await page.click("form[data-form=transaction] button[type=submit]");
  await page.waitForSelector("td:has-text('Mercado do mês')");

  await page.click("nav.tabs a[href='/configuracoes']"); // Notas fica em Ajustes
  await page.click("a.link-card[href='/notas']");
  await page.click("[data-action=new-note]"); // a janela de nova nota
  await page.fill("input[name=title]", "Reserva de emergência");
  await page.fill("textarea[name=body]", "Juntar 6 meses de gastos.\nComeçar com R$ 300 por mês.");
  await page.check("input[name=pinned]");
  await page.click("form[data-form=note] button[type=submit]");
  await page.waitForSelector(".note.pinned:has-text('Reserva de emergência')");
  await page.click("[data-action=new-note]");
  await page.fill("input[name=title]", "Ideias");
  await page.fill("textarea[name=body]", "Cancelar streaming que não uso");
  await page.click("form[data-form=note] button[type=submit]");
  await page.waitForSelector(".note:has-text('Ideias')");
  ok(await page.locator(".note").first().textContent().then((t) => t.includes("Reserva")), "nota fixada fica no topo");
  await waitSynced(page);
  const recs = await (await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"cursor":0}' })).json();
  ok(recs.changes.some((c) => c.type === "note" && c.record.title === "Reserva de emergência" && c.record.pinned), "nota sincronizou com o computador");

  // Nota em PDF e em texto.
  const notePdf = await download(page, ".note:has-text('Reserva') [data-export=pdf]");
  ok(notePdf.name === "nota_reserva_de_emergencia.pdf" && notePdf.bytes.subarray(0, 5).toString() === "%PDF-", `nota em PDF (${notePdf.name})`);
  const noteTxt = await download(page, ".note:has-text('Reserva') [data-export=txt]");
  ok(noteTxt.bytes.toString().startsWith("# Reserva de emergência"), "nota em texto");

  // Exportar: planilha, PDF e CSV.
  await page.goto(`${B}/exportar`);
  await page.waitForSelector("form[data-form=export]");

  // O aviso lilás do backup é claro nos dois temas: o ".json" dentro dele precisa ter contraste
  // com o fundo do próprio aviso (num tema escuro ele ficava azul-escuro sobre cinza-escuro).
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.reload();
    await page.waitForSelector("#backup .tip.info code");
    const chip = await page.evaluate(() => {
      const code = document.querySelector("#backup .tip.info code");
      const parse = (value) => { const c = value.match(/[\d.]+/g).map(Number); return [c[0], c[1], c[2], c.length > 3 ? c[3] : 1]; };
      const over = (front, back) => front.slice(0, 3).map((channel, i) => channel * front[3] + back[i] * (1 - front[3]));
      const layers = [];
      for (let node = code; node; node = node.parentElement) {
        const bg = parse(getComputedStyle(node).backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] === 1) break;
      }
      let base = (layers.pop() ?? [255, 255, 255, 1]).slice(0, 3);
      while (layers.length) base = over(layers.pop(), base);
      const luminance = (rgb) => rgb.map((channel) => { const v = channel / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
        .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
      const [a, b] = [luminance(parse(getComputedStyle(code).color).slice(0, 3)), luminance(base)];
      return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), theme: document.documentElement.dataset.theme };
    });
    ok(chip.theme === (colorScheme === "dark" ? "dark" : "light") && chip.ratio >= 4.5,
      `o .json do aviso do backup é legível no tema ${colorScheme === "dark" ? "escuro" : "claro"} (contraste ${chip.ratio.toFixed(1)}:1, mínimo 4.5)`);
  }
  await page.emulateMedia({ colorScheme: null });
  await page.reload();
  await page.waitForSelector("form[data-form=export]");

  const xlsx = await download(page, "[data-format=xlsx]");
  ok(xlsx.name.endsWith(".xlsx") && xlsx.bytes.subarray(0, 2).toString() === "PK", `planilha do Excel (${xlsx.name}, ${xlsx.bytes.length} bytes)`);
  const pdf = await download(page, "[data-format=pdf]");
  ok(pdf.name.startsWith("rich_relatorio_") && pdf.bytes.subarray(0, 5).toString() === "%PDF-", `relatório em PDF (${pdf.name})`);
  await page.selectOption("select[name=scope]", "all");
  await page.selectOption("select[name=dataset]", "transactions");
  const csv = await download(page, "[data-format=csv]");
  ok(csv.name === "rich_lancamentos_completo.csv" && /Saída;Mercado do mês;[^;]+;Necessidades;-812,40\r\n/.test(csv.bytes.toString()), `CSV de lançamentos (${csv.name})`);

  // Backup, apagar tudo deste aparelho e do computador, restaurar.
  const backup = await download(page, "[data-action=backup]");
  const content = JSON.parse(backup.bytes.toString());
  ok(content.app === "finan_rich" && content.counts.note === 2 && content.counts.transaction === 1, `backup com tudo (${JSON.stringify(content.counts)})`);

  // Outro aparelho (com o relógio adiantado) muda uma nota e lança algo depois do backup.
  const reserva = recs.changes.find((c) => c.type === "note" && c.record.title === "Reserva de emergência").record;
  const other = [
    { type: "note", record: { ...reserva, body: "Mudado no outro aparelho", updatedAt: Date.now() + 60000 } },
    { type: "transaction", record: { id: "outro-1", updatedAt: Date.now(), kind: "saida", description: "Feira (outro aparelho)", amountCents: 3000, categoryId: recs.changes.find((c) => c.type === "transaction").record.categoryId, date: new Date().toISOString().slice(0, 10) } },
  ];
  const sent = await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cursor: 0, changes: other }) });
  ok(sent.ok, `outro aparelho sincronizou (${sent.status})`);
  await waitSynced(page);

  await page.goto(`${B}/notas`);
  await page.waitForSelector(".note:has-text('Ideias')");
  await page.click(".note:has-text('Ideias') [data-delete]");
  await page.waitForSelector(".note:has-text('Ideias')", { state: "detached" });
  await page.goto(`${B}/exportar`);
  await page.waitForSelector("input[name=restore]", { state: "attached" });
  await page.setInputFiles("input[name=restore]", backup.path);
  await page.waitForSelector(".flash.ok:has-text('Backup restaurado')", { timeout: 10000 });
  await page.goto(`${B}/notas`);
  await page.waitForSelector(".note:has-text('Ideias')", { timeout: 10000 });
  ok(true, "restaurar o backup trouxe de volta a nota apagada");
  await waitSynced(page);
  const after = await (await fetch(`${B}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"cursor":0}' })).json();
  ok(after.changes.some((c) => c.type === "note" && c.record.title === "Ideias" && !c.record.deleted), "a restauração chegou ao computador");
  const latest = (type, id) => after.changes.filter((c) => c.type === type && c.record.id === id).at(-1)?.record;
  ok(latest("note", reserva.id)?.body === reserva.body, "conflito: a nota volta como estava no backup, mesmo mudada depois em outro aparelho");
  ok(latest("transaction", "outro-1")?.deleted !== true && latest("transaction", "outro-1")?.description === "Feira (outro aparelho)", "o que o outro aparelho criou depois do backup continua");

  // Banco completo do computador.
  const db = await fetch(`${B}/configuracoes/backup.db`);
  ok(db.ok && Buffer.from(await db.arrayBuffer()).subarray(0, 15).toString() === "SQLite format 3", "backup completo do banco (.db)");

  // Sem conexão, exportar continua funcionando (o arquivo é gerado no aparelho).
  await page.goto(`${B}/exportar`);
  await page.waitForSelector("[data-format=pdf]");
  await page.context().setOffline(true);
  const offlinePdf = await download(page, "[data-format=pdf]");
  ok(offlinePdf.bytes.subarray(0, 5).toString() === "%PDF-", "exportar funciona sem conexão");
  await page.context().setOffline(false);

  ok(errors.length === 0, `sem erros de JavaScript ${JSON.stringify(errors)}`);
} catch (err) {
  ok(false, err.message);
} finally {
  await browser.close();
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(downloads, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} falha(s)` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
