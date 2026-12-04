// Ponto de entrada do app no aparelho. Roda em todas as páginas:
// - em todas: sincronização em segundo plano e indicador de status;
// - nas telas de dados (Painel, Lançamentos, Dívidas, Categorias): monta a tela
//   com os dados guardados no aparelho, que funcionam sem conexão.
// - no Consultor: monta a conversa, que vem do computador (/api/chat) ou, no app, da nuvem.
// No app do celular (Capacitor), Ajustes também é tela daqui.
import * as db from "./db.js";
import * as device from "./device.js";
import "./lock.js"; // app do celular: pede digital/rosto ou senha para abrir
import { newVersion, onReminderTap, scheduleReminders } from "./native.js";
import * as finance from "./finance.js";
import * as charts from "./charts.js";
import * as bell from "./bell.js";
import * as sync from "./sync.js";
import { closeModal, currentMonth, flash, focusPage, html, newId, toast, today, toString } from "./ui.js";
import * as dashboard from "./pages/dashboard.js";
import * as transactions from "./pages/transactions.js";
import * as debts from "./pages/debts.js";
import * as categories from "./pages/categories.js";
import * as notes from "./pages/notes.js";
import * as exportPage from "./pages/export.js";
import * as importPage from "./pages/import.js";
import * as goals from "./pages/goals.js";
import * as insights from "./pages/insights.js";
import * as devicePage from "./pages/device.js";
import * as advisor from "./pages/advisor.js";
import * as accounts from "./pages/accounts.js";
import * as start from "./pages/start.js";
import * as landing from "./pages/landing.js";
import * as google from "./google.js";
import * as openFinance from "./openfinance.js";
import * as oauthPage from "./pages/oauth.js";
import * as sharedDocuments from "./shared-documents.js";

const ROUTES = { "/": dashboard, "/lancamentos": transactions, "/dividas": debts, "/categorias": categories, "/notas": notes, "/exportar": exportPage, "/importar": importPage, "/metas": goals, "/analise": insights, "/chat": advisor };
ROUTES["/contas"] = accounts;
if (device.isApp) Object.assign(ROUTES, { "/configuracoes": devicePage, "/oauth": oauthPage });

const root = document.getElementById("app");
let ledger = null;
let navigationPending = false;
let server = null; // computador pareado (só no app do celular)
let signedIn = false; // site: conta Google ligada e sessão ativa (sem isso, nenhuma tela do app aparece)
let expired = false; // site: a sessão venceu por falta de uso
let booted = false; // as regras (WebAssembly) já carregaram e a primeira tela foi desenhada
let changedDuringBoot = false; // chegaram dados novos enquanto o app iniciava
let dirty = false; // há um formulário sendo preenchido: não redesenhar por baixo
let rerenderPending = false;

// ---------- status da sincronização ----------

// O status aparece no topo (celular) e no fim do menu lateral (computador, com o horário).
const pills = [...document.querySelectorAll("[data-sync-status]")];
const LABELS = {
  ok: () => "Sincronizado",
  syncing: () => "Sincronizando…",
  offline: (s) => s.pending ? `Offline · ${s.pending} pendente(s)` : "Offline",
  login: () => device.isApp ? "Pareie de novo" : "Entre de novo para sincronizar",
  unpaired: () => device.isSite ? "Só neste navegador" : "Só neste celular", // não é erro: toca para conectar a um computador
  google: () => "Entre de novo com Google",
  error: () => "Erro ao sincronizar",
};
function showStatus(s) {
  const hhmm = s.lastSync?.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const title = s.status === "offline"
    ? "Sem conexão com o computador. Tudo que você fizer fica salvo neste aparelho e é enviado quando a conexão voltar."
    : s.message || (s.lastSync ? `Última sincronização: ${s.lastSync.toLocaleTimeString("pt-BR")}` : "");
  const action = device.isApp && (s.status === "login" || s.status === "unpaired" || s.status === "google") ? () => navigate("/configuracoes")
    : s.status === "login" ? () => { location.href = "/entrar?volta=" + encodeURIComponent(location.pathname); } : null;
  for (const pill of pills) {
    pill.hidden = false;
    pill.dataset.status = s.status;
    pill.textContent = LABELS[s.status](s) + (pill.closest(".nav-foot") && s.status === "ok" && hhmm ? ` · ${hhmm}` : "");
    pill.title = title;
    pill.onclick = action;
    pill.style.cursor = action ? "pointer" : "";
  }
}
window.addEventListener("finan-sync", async (e) => {
  showStatus(e.detail);
  if (e.detail.dataChanged && root) {
    if (booted) await reloadAndRender();
    else changedDuringBoot = true; // relê assim que terminar de iniciar
  }
  if (e.detail.notice) flash(e.detail.notice, "err"); // ex.: categoria apagada aqui, mas usada em outro aparelho
});

// O Consultor chama isto antes de perguntar, para a IA ver os dados mais recentes.
window.finanSync = () => sync.sync();

// Ao sair da conta (acesso ao computador pela rede), apaga os dados deste
// aparelho, mas só depois de tudo o que foi feito aqui chegar ao computador:
// com alteração na fila, não apaga nada e avisa.
document.querySelectorAll('form[action="/sair"]').forEach((form) => form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const left = await sync.flushBeforeLeaving();
  if (left > 0) {
    flash(`${left} ${left === 1 ? "alteração deste aparelho ainda não chegou" : "alterações deste aparelho ainda não chegaram"} ao computador. Conecte-se e tente sair de novo; nada foi apagado.`, "err");
    return;
  }
  advisor.clearDraft();
  importPage.clearReview();
  await sharedDocuments.clear();
  await db.wipe();
  form.submit();
}));

sync.start();

// ---------- telas de dados ----------

function context(path, params) {
  return {
    ledger,
    server,
    params,
    month: /^\d{4}-\d{2}$/.test(params.get("mes") || "") ? params.get("mes") : currentMonth(),
    // save valida (mesma regra do servidor), grava no aparelho e agenda o envio.
    async save(type, partial, message, { rerender = true } = {}) {
      const list = listOf(type);
      const previous = list.find((r) => r.id === partial.id);
      const record = { ...(previous || {}), ...partial, id: partial.id || newId(), deleted: false };
      record.updatedAt = sync.stamp(previous?.updatedAt || 0);
      delete record.deleted;
      const normalized = finance.validate(type, record);
      await db.saveLocal(type, normalized);
      upsert(list, normalized);
      if (type === "recurring") await applyRecurring();
      if (["debt", "goal", "recurring", "transaction"].includes(type)) scheduleReminders(ledger).catch(() => {}); // só reagenda se o texto mudar
      sync.soon();
      if (rerender) render(message);
    },
    async remove(type, record, message) {
      const gone = { ...record, deleted: true, updatedAt: sync.stamp(record.updatedAt) };
      await db.saveLocal(type, gone);
      upsert(listOf(type), gone);
      sync.soon();
      render(message);
    },
    async refresh(message) { await reloadAndRender(message); },
    go(url) { navigate(url); },
    error(err) { flash(err.message.replace(/^registro inválido: /, ""), "err"); },
    flash(message) { flash(message); },
    rerender() { render(); }, // redesenha sem reler os dados (estado só da tela mudou)
  };
}

const listOf = (type) => ({
  category: ledger.categories, transaction: ledger.transactions, debt: ledger.debts, pref: ledger.prefs,
  note: ledger.notes, goal: ledger.goals, recurring: ledger.recurring,
  account: ledger.accounts, transfer: ledger.transfers,
})[type];
function upsert(list, record) {
  const i = list.findIndex((r) => r.id === record.id);
  if (i >= 0) list[i] = record; else list.push(record);
}

function render(message) {
  const path = location.pathname;
  if (path !== "/importar") importPage.cancelReading();
  const page = ROUTES[path];
  // Site: a moldura do app fica escondida até aqui (app.css), para não piscar o
  // menu antes de decidir entre a landing e o Painel.
  if (ledger || !page) document.documentElement.dataset.ready = "";
  if (!page || !ledger) return;
  root?.querySelectorAll('.modal:not([hidden])').forEach(closeModal);
  refreshBell();
  document.body.classList.remove("landing-mode", "login-mode");
  if (device.isSite && !signedIn && path !== "/oauth") {
    advisor.clearDraft();
    importPage.clearReview();
    // Site sem login: nenhuma tela do app, nem por endereço digitado. Endereço
    // de dentro do app (/dividas…) vira o login; "/" mostra a landing.
    if (path !== "/") history.replaceState(null, "", "/?entrar=1");
    const ctx = { ...context("/", new URLSearchParams(location.search)), expired };
    const view = landing.show(ctx, false) ? landing : start;
    if (view === start) document.body.classList.add("login-mode"); // login sem o menu do app
    root.innerHTML = `<p id="flash" hidden></p>` + toString(view.render(ctx));
    view.bind(root, ctx);
    window.finanTheme?.apply();
    focusNavigation();
    return;
  }
  if (!ledger.categories.length && page.needsData !== false && device.isSite) {
    root.innerHTML = `<p class="muted loading">Trazendo seus dados do Google Drive…</p>`;
    return;
  }
  if (!ledger.categories.length && page.needsData !== false) {
    const ctx = context(path, new URLSearchParams(location.search));
    root.innerHTML = device.isApp && !server
      ? firstRun()
      : sync.state.status === "offline"
        ? `<p class="notice warn">Este aparelho ainda não tem seus dados. Conecte-se ao computador onde a Rich está aberta uma vez para baixá-los; depois ele funciona sem conexão.</p>`
        : `<p class="muted loading">Baixando seus dados…</p>`;
    root.querySelector(".first-run [data-action=solo]")?.addEventListener("click", (e) => {
      e.currentTarget.disabled = true; // um toque só: as categorias são criadas uma vez
      devicePage.startSolo(ctx, "/");
    });
    sharedDocuments.mount(root, ctx);
    focusNavigation();
    return;
  }
  const ctx = context(path, new URLSearchParams(location.search));
  root.innerHTML = `<p id="flash" hidden></p>` + toString(page.render(ctx));
  page.bind?.(root, ctx);
  sharedDocuments.mount(root, ctx);
  charts.mount(root);
  dirty = false;
  rerenderPending = false;
  document.querySelectorAll("nav.tabs a:not(.side-brand)").forEach((a) => {
    if (new URL(a.href).pathname === path) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  updateCrumb();
  window.finanTheme?.apply();
  if (message) flash(message);
  focusNavigation();
}

// Primeiro uso no app, sem computador: começar só no celular é o caminho principal (quem
// baixa pelo site quase nunca tem o programa do computador); conectar fica em segundo.
function firstRun() {
  return `<p id="flash" hidden></p>` + toString(html`${dashboard.pageHead("Seu dinheiro, aqui no celular.", null, {
    kicker: "Boas-vindas", sub: "Lançamentos, dívidas e metas ficam guardados neste celular e funcionam sem internet.",
  })}
    <section class="panel empty-state first-run">
      <strong>Comece agora, sem criar conta.</strong>
      <span class="muted small">As categorias e a divisão do salário já vêm prontas. Dá para mudar tudo depois.</span>
      <div class="row-actions"><button type="button" data-action="solo">Começar a usar</button></div>
      <span class="small muted">Este celular ainda não está conectado ao computador. Usa a Rich no computador? <a href="/configuracoes">Conectar agora</a></span>
    </section>`);
}

function focusNavigation() {
  if (!navigationPending || !root?.querySelector("h1")) return;
  navigationPending = false;
  focusPage(root);
}

// O caminho no topo do computador ("Seu espaço / Painel"): o nome da tela aberta no menu.
function updateCrumb() {
  const crumb = document.querySelector("[data-crumb]");
  const current = document.querySelector("nav.tabs a[aria-current=page]:not(.side-brand)");
  if (crumb) crumb.textContent = current?.querySelector(".tab-long, span")?.textContent || "";
}
updateCrumb();

// A IA dentro do celular (wllama) saiu em 11/2026: o modelo que alguém tenha
// baixado (~470 MB, na pasta "cache" do armazenamento do app) é apagado aqui.
if (device.isApp) navigator.storage?.getDirectory?.().then((dir) => dir.removeEntry("cache", { recursive: true })).catch(() => {});
newVersion().then((v) => v && toast(`Versão nova da Rich (${v}): baixe em Ajustes.`));

async function load(activate = false) {
  [ledger, server] = await Promise.all([db.loadLedger(), device.server()]);
  if (device.isSite) {
    ({ signedIn, expired } = await google.session());
    // Abrir o site conta como uso; dados que chegam pela sincronização, não.
    if (signedIn && activate && !(await google.markActive(true))) [signedIn, expired] = [false, true];
    if (!signedIn) {
      advisor.clearDraft();
      return;
    }
  }
  await applyRecurring();
  scheduleReminders(ledger).catch(() => {}); // no app: os lembretes do time
  refreshBell();
}

// O sininho (bell.js): site sem login não mostra; limpar grava a preferência sincronizada.
const refreshBell = () => bell.update(device.isSite && !signedIn ? null : ledger, openFinance.pending());
// Open Finance: busca sozinho de tempos em tempos (openfinance.js); o que chega
// espera a revisão, com aviso no sininho.
const autoBank = () => openFinance.autoFetch(ledger).then(refreshBell, () => {});
bell.mount({
  save: async (ids) => {
    await context("/", new URLSearchParams()).save("pref", { id: "avisos-limpos", value: ids }, null, { rerender: false });
    refreshBell();
  },
  go: (url) => {
    const u = new URL(url, location.href);
    if (root && ROUTES[u.pathname]) navigate(u.href);
    else location.assign(u.href);
  },
});

// applyRecurring grava os lançamentos recorrentes que já venceram e ainda não
// existem. O ID é fixo por recorrência e mês: outro aparelho que gerar o mesmo
// lançamento não duplica.
async function applyRecurring() {
  const due = finance.recurringDue(ledger, today());
  if (!due.length) return 0;
  const stamp = sync.stamp(0);
  const items = due.map((t) => ({ type: "transaction", record: finance.validate("transaction", { ...t, updatedAt: stamp }) }));
  await db.saveManyLocal(items);
  for (const { record } of items) upsert(ledger.transactions, record);
  sync.soon();
  return items.length;
}

// Voltar para a Rich aberta em segundo plano (inclusive pelo toque num lembrete): o dia pode ter
// virado, então as recorrências vencidas entram e a tela e o sininho se atualizam.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !ledger || (device.isSite && !signedIn)) return;
  const added = await applyRecurring().catch(() => 0);
  // Com uma janela aberta, não redesenha: perderia o que a pessoa está digitando.
  if (added && !root?.querySelector(".modal:not([hidden])")) render();
  else refreshBell();
});

async function reloadAndRender(message) {
  await load();
  if (dirty && !message && (!device.isSite || signedIn)) {
    rerenderPending = true; // redesenha quando o usuário terminar de preencher
    return;
  }
  render(message);
}

// Navegação entre as telas de dados sem recarregar a página (funciona offline).
function navigate(url, replace = false) {
  const u = new URL(url, location.href);
  if (replace) history.replaceState(null, "", u);
  else history.pushState(null, "", u);
  navigationPending = true;
  render();
  // Link para um trecho da tela (/configuracoes#sozinho): abre nele, não no topo.
  const target = u.hash && document.getElementById(u.hash.slice(1));
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

// Site: com a página aberta e parada, a sessão vence sozinha e a tela vira o login.
let sessionCheck = null;
let revalidatingSession = false;

function closeSession() {
  signedIn = false;
  expired = true;
  dirty = false;
  rerenderPending = false;
  advisor.clearDraft();
  importPage.clearReview();
  history.replaceState(null, "", "/?entrar=1"); // o login com o aviso; o ícone da pantera ainda leva à landing
  render();
}

function checkSiteSession(renew = false) {
  if (!signedIn) return Promise.resolve(false);
  if (sessionCheck) return sessionCheck;
  if (google.needsSessionCheck()) revalidatingSession = true;
  sessionCheck = (async () => {
    try {
      const valid = renew ? await google.markActive() : (await google.session()).signedIn;
      if (!valid) closeSession();
      return valid;
    } catch {
      closeSession();
      return false;
    } finally {
      revalidatingSession = false;
      sessionCheck = null;
    }
  })();
  return sessionCheck;
}

// Outra aba assumiu o banco (db.js): esta para de gravar e oferece voltar.
window.addEventListener("finan-db-elsewhere", () => {
  document.body.insertAdjacentHTML("beforeend", `<div class="modal" id="elsewhere"><div class="modal-scrim"></div>
    <div class="modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="elsewhere-title"><div class="modal-form">
      <div class="modal-head"><h2 id="elsewhere-title">A Rich está aberta em outra aba</h2></div>
      <p class="muted">Para não misturar os dados, só uma aba usa o banco por vez.</p>
      <div class="modal-foot"><button type="button" data-use-here>Usar aqui</button></div>
    </div></div></div>`);
  document.querySelector("[data-use-here]").addEventListener("click", () => location.reload());
  document.querySelector("[data-use-here]").focus();
});
// Esta aba espera outra soltar o banco (db.js, db-idb.js) e a outra demora a responder.
window.addEventListener("finan-db-wait", ({ detail: waiting }) => {
  document.getElementById("db-wait")?.remove();
  if (!waiting) return;
  document.body.insertAdjacentHTML("beforeend", `<div class="modal" id="db-wait"><div class="modal-scrim"></div>
    <div class="modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="db-wait-title"><div class="modal-form">
      <div class="modal-head"><h2 id="db-wait-title">A Rich está aberta em outra aba</h2></div>
      <p class="muted">Esperando a outra aba soltar os dados. Se ela não responder (aberta em segundo plano no celular, ou ainda na versão anterior da Rich), recarregue ou feche essa aba.</p>
    </div></div></div>`);
});

if (device.isSite) {
  setInterval(() => checkSiteSession(), 15_000);
  window.addEventListener("finan-session-expired", closeSession);
  window.addEventListener("focus", () => checkSiteSession());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkSiteSession(); });
  // Clique, tecla ou envio conta como uso (a sessão vence após google.IDLE_MS parado).
  // Passado o prazo guardado, o gesto é barrado até o banco confirmar a sessão:
  // um clique depois de vencer não age nem a renova.
  for (const eventName of ["click", "keydown", "submit"]) {
    document.addEventListener(eventName, (event) => {
      if (!signedIn) return;
      if (revalidatingSession || google.needsSessionCheck()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        revalidatingSession = true;
      }
      checkSiteSession(true);
    }, { capture: true });
  }
}

// Teclado aberto no celular: campo de texto em foco e a tela 20% mais baixa que a maior já
// vista (o app encolhe a página). app.css esconde a barra de baixo, que subiria junto e
// cobriria o formulário. Só o foco não basta: o "voltar" do Android fecha o teclado e o
// campo continua em foco.
const TYPING = "textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=reset], [type=file], [type=color], [type=image], [type=hidden])";
let tallest = 0, screenWidth = 0;
function keyboardCheck() {
  const height = window.visualViewport?.height ?? innerHeight;
  if (innerWidth !== screenWidth) [screenWidth, tallest] = [innerWidth, height]; // girou a tela
  tallest = Math.max(tallest, height);
  document.body.classList.toggle("typing", !!document.activeElement?.matches?.(TYPING) && height < tallest * 0.8);
}
keyboardCheck();
window.visualViewport?.addEventListener("resize", keyboardCheck);
addEventListener("resize", keyboardCheck);
document.addEventListener("focusin", keyboardCheck);
document.addEventListener("focusout", () => setTimeout(keyboardCheck));

document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href]");
  if (!a || !root || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  if (a.getAttribute("href").startsWith("#")) return; // âncora na mesma página (landing): o navegador rola
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !ROUTES[u.pathname]) return;
  e.preventDefault();
  navigate(u.href);
});
window.addEventListener("popstate", () => {
  navigationPending = true;
  render();
});

if (root) {
  root.addEventListener("input", () => { dirty = true; });
  root.addEventListener("focusout", () => {
    setTimeout(() => {
      if (rerenderPending && !root.contains(document.activeElement)) render();
    }, 0);
  });
  // Primeiro as regras; só depois lê os dados, para pegar também o que uma
  // sincronização que terminou durante a carga já gravou no aparelho.
  finance.load()
    .then(() => load(true))
    .then(async () => {
      await sharedDocuments.start();
      booted = true;
      render();
      if (changedDuringBoot) reloadAndRender();
      autoBank();
      setInterval(autoBank, 30 * 60_000); // os prazos ficam no openfinance.js
    })
    .catch((err) => {
      if (device.isSite && err.kind === "login") return closeSession(); // a sessão venceu no meio da carga
      root.innerHTML = `<p class="notice warn">Não foi possível iniciar o app: ${String(err.message || err).replace(/</g, "&lt;")}</p>`;
    });
} else if (document.querySelector("[data-bell]")) {
  // Telas do servidor (Ajustes no computador): as regras só para o sininho.
  finance.load().then(() => load(true)).then(autoBank).catch(() => {});
}

// App do celular: links finanrich://parear?url=...&codigo=... (QR code do
// computador) abrem a tela de Ajustes já preenchida, para a pessoa confirmar.
// Tocar num lembrete do time abre a tela dele.
if (device.isApp) onReminderTap((link) => ROUTES[link] && navigate(link));

const capApp = window.Capacitor?.Plugins?.App;
if (device.isApp && capApp) {
  const openLink = (link) => {
    // Volta do login com Google (o site repassa para cá): termina em /oauth.
    if (link?.startsWith("finanrich://google?")) return navigate("/oauth?" + link.slice("finanrich://google?".length));
    const p = link && device.pairingLink(link);
    if (p) navigate("/configuracoes?" + new URLSearchParams({ url: p.url, codigo: p.code }));
  };
  capApp.addListener("appUrlOpen", (e) => openLink(e.url));
  capApp.getLaunchUrl().then((r) => openLink(r?.url)).catch(() => {});
  // Voltar do Android: volta uma tela; na primeira, fecha o app.
  capApp.addListener("backButton", ({ canGoBack }) => (canGoBack ? history.back() : capApp.exitApp()));
}
