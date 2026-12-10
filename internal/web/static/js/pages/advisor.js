// Consultor IA, a mesma tela no computador, no app do celular e no site.
// No computador (navegador), fala sempre com a IA dele pela /api/chat. No app:
// - pelo computador pareado (a IA roda lá; precisa estar ao alcance);
// - pela nuvem, direto do celular, com os nomes anonimizados (cloud-ai.js);
// - sem internet, a resposta pronta do app (regras em Go).
import * as cloud from "../cloud-ai.js";
import * as db from "../db.js";
import * as finance from "../finance.js";
import { endpoint, here, isApp } from "../device.js";
import { applyProposal, proposalButton, proposalKind, saveNote } from "../notes-save.js";
import { closeModal, html, openModal, raw, today } from "../ui.js";

export const needsData = false;

let chat = null; // { history: [{role, content, proposals, agent}], suggest, model, ready, problem, busy, error, cloud, aiLocal, use }
let pendingDraft = null;
let controller = null; // a pergunta em andamento pelo computador: o "Parar" cancela por aqui
let sendClickAt = -Infinity; // último clique em Enviar/Parar; digitar zera (ver bind)

export function stageDraft(message) {
  const text = String(message).trim().slice(0, 500);
  if (!text || (pendingDraft && pendingDraft !== text) || (chat?.draft && chat.draft !== text) || chat?.busy) return false;
  pendingDraft = text;
  return true;
}

export function clearDraft() {
  pendingDraft = null;
  if (chat) chat.draft = "";
}

// O time: cada personagem aconselha do seu jeito (internal/advisor/personas.go).
// As sugestões vêm dos dados da pessoa (finance.Suggestions, em Go).
const suggestionsFor = (ctx, agent) => {
  try { return finance.suggestions(ctx.ledger, today(), agent); } catch { return []; }
};
const AGENT_KEY = "consultor-agente";
let team = [];
let agentId = "otavio"; // com quem a pessoa está falando (lembrado entre aberturas)
const member = (id) => team.find((a) => a.id === id) || team[0];
const face = (a, size) => html`<img class="face" src="/static/img/time/${a.id}-mini.webp" alt="" width="${size}" height="${size}">`;

const mdHTML = (text) => window.Finan?.markdown ? window.Finan.markdown(text) : text.replace(/</g, "&lt;");
const md = (text) => raw(mdHTML(text));
// partialHTML: a resposta ainda pela metade. Sem "*" no fim; negrito aberto na última linha é fechado
// só na tela (a resposta final chega inteira).
function partialHTML(text) {
  const lines = text.replace(/\*+$/, "").split("\n");
  if (/^\s*\|/.test(lines.at(-1)) && !/^\s*\|.*\S.*\|\s*$/.test(lines.at(-1))) lines.pop(); // linha de tabela pela metade: espera fechar
  if (lines.length && lines.at(-1).split("**").length % 2 === 0) lines[lines.length - 1] += "**";
  return mdHTML(lines.join("\n"));
}

// say: aviso curto para o leitor de tela ("Otávio está escrevendo…", "Otávio respondeu."). A região
// fica fora da tela redesenhada: uma região nova a cada redesenho não seria anunciada.
function statusBox() {
  let box = document.querySelector("[data-chat-status]");
  if (!box) {
    box = Object.assign(document.createElement("p"), { className: "sr-only" });
    box.setAttribute("role", "status");
    box.dataset.chatStatus = "";
    document.body.append(box);
  }
  return box;
}
const say = (text) => { statusBox().textContent = text; };

const SEND_ICON = "M12 19V5M5 12l7-7 7 7";
const icon = (d, size = 18) => html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`;

// numbersCard: as contas do app, que chegam na hora; depois da resposta da IA, ficam recolhidas.
// i: a mensagem da conversa, para lembrar se a pessoa abriu ou fechou o cartão (bind).
const numbersCard = (text, open, i) => html`<details class="numbers"${i === undefined ? "" : raw(` data-numbers="${i}"`)}${open ? " open" : ""}><summary>Os números do app</summary><div class="md">${md(text)}</div></details>`;

// answerBody: a resposta com o cartão dos números em cima. Se a IA falhou, o
// texto termina com os mesmos números: o cartão é a resposta (sem repetir).
function answerBody(m, i) {
  const n = m.numbers;
  if (n && m.app && m.content.endsWith(n)) return html`${md(m.content.slice(0, -n.length))}${numbersCard(n, m.numbersOpen ?? true, i)}`;
  return html`${n ? numbersCard(n, m.numbersOpen ?? false, i) : ""}${md(m.content)}`;
}

// where: onde roda a IA, para os avisos de falta dela (deste computador, do computador pareado ou na nuvem).
const where = () => (chat.cloud || !chat.aiLocal ? "na nuvem" : isApp ? "do computador" : "deste computador");

// aiState: o estado da IA no cabeçalho (pronta, sem IA ou sem conexão).
function aiState() {
  if (chat.offline) return ["off", "Sem conexão com o computador"];
  if (chat.problem) return ["none", `Sem a IA ${where()} agora`];
  if (!isApp) return ["ok", chat.model + (chat.aiLocal ? "" : " · na nuvem")];
  return ["ok", chat.model + (chat.cloud ? " · na nuvem" : " · no computador")];
}

const TRASH = "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6";
const STOP_ICON = "M7 7h10v10H7z";

// clearModal: "Nova conversa" pede confirmação na janela do app (openModal: Esc, fundo e foco).
const clearModal = () => html`<div class="modal" id="clear-chat" hidden>
  <div class="modal-scrim" data-close></div>
  <div class="modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="clear-chat-title" aria-describedby="clear-chat-desc"><div class="modal-form">
    <div class="modal-head"><h2 id="clear-chat-title">Apagar toda a conversa?</h2></div>
    <p id="clear-chat-desc" class="muted">As mensagens com o time saem daqui. Não dá para desfazer.</p>
    <div class="modal-foot"><span class="spacer"></span><button type="button" class="secondary" data-close autofocus>Cancelar</button><button type="button" class="secondary danger" data-clear-confirm>Apagar conversa</button></div>
  </div></div>
</div>`;

function head() {
  return html`<div class="page-head consultor-head"><div class="title"><h1>Seu dinheiro tem com quem conversar.</h1>
    <p class="sub">Um time para ajudar a transformar números em próximos passos.</p></div></div>`;
}

// chatTop: quem está conversando, o estado da IA e o "Nova conversa".
function chatTop(me) {
  const [state, text] = chat.setup ? ["none", "IA desligada"] : aiState();
  return html`<div class="chat-top"><div class="consultor-id">${face(me, 58)}<div><h2>${me.name}</h2><span class="ai-state" data-state="${state}"><i></i>${me.role} · ${text}</span></div></div>
    ${chat.history?.length ? html`<button type="button" class="iconbtn" data-action="clear" aria-label="Nova conversa com ${me.name}" title="Nova conversa">${icon(TRASH)}</button>` : ""}</div>`;
}

function teamColumn(me) {
  return html`<aside class="panel specialists">
    <div class="team-pick" role="group" aria-label="Com quem do time falar">
      ${team.map((a) => html`<button type="button" class="team-member" data-agent="${a.id}" aria-pressed="${a.id === me.id ? "true" : "false"}">${face(a, 42)}<span><strong>${a.name}</strong><small>${a.role}</small></span></button>`)}
    </div>
    <p class="faint tiny team-note">Personagens virtuais com retratos gerados por IA. As contas são do app; a IA explica e aconselha.</p>
  </aside>`;
}

export function render(ctx) {
  if (!chat) return html`<section class="panel"><h2>Consultor</h2><p class="muted loading">Abrindo o consultor…</p></section>`;
  const me = member(agentId);
  if (chat.setup) {
    return html`${head()}<div class="chat-layout">${teamColumn(me)}<section class="panel chat">${chatTop(me)}
      <div class="notice warn ai-setup"><strong>A IA do Consultor está desligada.</strong>
      A IA grátis da Rich não precisa de conta nem de chave: as perguntas vão com os nomes trocados por apelidos.
      <span class="row-actions tight"><button type="button" data-action="ai-on">Ligar a IA grátis</button>
      <a href="/configuracoes#ia-nuvem">Usar a minha própria chave</a></span>
      <span class="small muted">Ou conecte este aparelho a um computador com a Rich. O resto do app funciona normalmente sem IA.</span></div>
      ${pendingDraft !== null ? html`<div class="home-draft"><label for="prepared-message">Sua mensagem preparada, só nesta aba</label>
        <textarea id="prepared-message" data-draft-input maxlength="500" autocomplete="off">${pendingDraft}</textarea>
        <p class="small muted">Nada foi enviado ou registrado. Você pode copiar o texto ou usar o formulário sem IA.</p>
        <a class="btn secondary" href="/lancamentos?novo=1">Registrar manualmente</a></div>` : ""}</section></div>`;
  }
  return html`
    ${head()}
    <div class="chat-layout">
    ${teamColumn(me)}
    <section class="panel chat">
      ${chatTop(me)}
      ${!isApp ? deskNotes() : chat.problem ? html`<p class="notice warn">${chat.problem}</p>` : chat.cloud
        ? html`<p class="small muted chat-where">Usando ${chat.model} na nuvem, a partir ${here.replace(/^neste/, "deste")}. Nomes de lojas, dívidas e metas vão com apelidos, e as notas não vão; a IA vê só valores, datas e categorias.</p>`
        : html`<p class="small muted chat-where">Usando ${chat.model} no computador. O consultor vê seus números, metas e notas a cada pergunta.</p>`}
      <div class="messages" aria-busy="${chat.busy ? "true" : "false"}">
        ${!chat.history.length && !chat.busy ? html`<div class="chat-empty">
          <h2>Vamos dar um próximo passo?</h2>
          <p class="quote">“${me.quote}”</p>
          <p class="small muted">${me.name} vê seus lançamentos, dívidas, metas e notas. As contas são feitas pelo app; a IA interpreta e aconselha. Para lançar algo, vem um cartão e você confirma.</p>
        </div>` : ""}
        ${chat.history.map((m, i) => m.role === "user" ? html`<div class="msg user">${md(m.content)}</div>` : html`<div class="msg assistant">
          <span class="msg-who">${face(member(m.agent), 28)}${member(m.agent).name} · ${member(m.agent).role}</span>${answerBody(m, i)}
          ${m.app ? html`<p class="small muted app-answer">${m.aiError ? `Resposta do app, sem IA. A IA ${where()} não respondeu: ${m.aiError.replace(/\.$/, "")}.` : "Resposta do app, sem IA."}</p>` : ""}
          ${m.app && !m.limit && i === chat.history.length - 1 && !chat.busy ? html`<button type="button" class="small-btn secondary" data-retry="${i}">${m.aiError ? "Tentar de novo com a IA" : "Perguntar à IA"}</button>` : ""}
          ${m.limit ? limitNotice() : ""}
          ${m.proposals?.length ? html`<div class="proposals">${m.proposals.map((p, j) => html`<div class="proposal"><span><small>${proposalKind(p)}</small>${p.label}</span>
            <button type="button" class="small-btn${p.action === "apagar" ? " danger" : ""}" data-propose="${i}:${j}" ${p.applied ? "disabled" : ""}>${proposalButton(p)[p.applied ? 1 : 0]}</button></div>`)}</div>` : ""}
          <div class="msg-actions"><button type="button" class="link plain save-note" data-save="${i}">Salvar como nota</button>
          ${navigator.clipboard ? html`<button type="button" class="link plain save-note" data-copy="${i}">Copiar resposta</button>` : ""}</div></div>`)}
        ${chat.stopped ? html`<div class="msg user">${md(chat.stopped.question)}</div><div class="msg assistant stopped">
          <span class="msg-who">${face(member(chat.stopped.agent), 28)}${member(chat.stopped.agent).name} · ${member(chat.stopped.agent).role}</span>
          ${chat.stopped.partial ? html`<div class="md">${raw(partialHTML(chat.stopped.partial))}</div>` : ""}
          <p class="small muted app-answer">Interrompida. Não fica no histórico.</p></div>` : ""}
        ${chat.busy ? html`<div class="msg assistant pending"><span class="msg-who">${face(me, 28)}${me.name} · ${me.role}</span>
          ${chat.numbers ? numbersCard(chat.numbers, true) : ""}
          <div class="partial">${chat.partial ? raw(partialHTML(chat.partial)) : ""}</div>
          ${chat.partial ? "" : html`<div class="thinking"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>${chat.numbers ? "Os números já estão aí. A IA está escrevendo a explicação…" : "Lendo seus lançamentos e fazendo as contas…"}</div>
          <p class="small faint slow-note">${chat.cloud ? "Na nuvem, a resposta leva alguns segundos." : "No computador, a primeira resposta pode demorar enquanto o modelo carrega."}</p>`}</div>` : ""}
        ${chat.error ? html`<div class="msg error" role="alert"><span>Não deu para responder agora: ${chat.error.replace(/\.$/, "")}.</span>
          <button type="button" class="small-btn secondary" data-retry-error>Tentar de novo</button></div>` : ""}
        ${chat.suggest && !chat.busy ? html`<div class="handoff">${face(member(chat.suggest.agent), 28)}<span>Isso é com ${member(chat.suggest.agent).name} (${member(chat.suggest.agent).role}).</span>
          <button type="button" class="small-btn secondary" data-handoff>Perguntar para ${member(chat.suggest.agent).name}</button></div>` : ""}
      </div>
      <div class="suggestions${chat.busy ? " waiting" : ""}">${suggestionsFor(ctx, me.id).map((s) => html`<button type="button" data-suggest="${s}">${s}</button>`)}</div>
      <form data-form="ask" class="chat-form" autocomplete="off">
        <div class="composer">
          <textarea name="message" rows="1" placeholder="Fale com ${me.name}…" aria-label="Mensagem para ${me.name}" required ${chat.busy ? "disabled" : ""}>${chat.draft || ""}</textarea>
          ${chat.busy && controller ? html`<button type="button" class="send stop" data-stop aria-label="Parar resposta" title="Parar">${icon(STOP_ICON, 16)}</button>`
            : html`<button type="submit" class="send" aria-label="Enviar" ${chat.busy ? "disabled" : ""}>${icon(SEND_ICON, 16)}</button>`}
        </div>
        <p class="composer-hint"><span class="desk-only">Enter envia · Shift+Enter quebra a linha · </span>O cálculo aparece primeiro. Nada é lançado sem você confirmar.</p>
      </form>
      ${chat.history.length ? clearModal() : ""}
    </section>
    </div>`;
}

// deskNotes: no computador, o aviso da IA que não está pronta (com o "Usar …" de um
// modelo já baixado; baixar e instalar ficam nos Ajustes) e onde a IA roda.
function deskNotes() {
  const use = chat.use;
  return html`${chat.problem ? html`<div class="notice warn"><strong>${chat.problem}</strong>
      ${use ? html`<p class="small">Ou use um que já está neste computador, sem baixar nada:</p>
      <div class="row-actions">${use.models.map((m) => html`<form method="post" action="/configuracoes"><input type="hidden" name="preset" value="${use.preset}"><input type="hidden" name="base_url" value="${use.baseURL}"><input type="hidden" name="model" value="${m}"><input type="hidden" name="volta" value="/chat"><button type="submit" class="secondary">Usar ${m}</button></form>`)}</div>` : ""}
      ${chat.free ? html`<form method="post" action="/configuracoes" class="row-actions free-ai"><input type="hidden" name="preset" value="${chat.free.preset}"><input type="hidden" name="base_url" value="${chat.free.baseURL}"><input type="hidden" name="model" value="auto"><input type="hidden" name="volta" value="/chat"><button type="submit">Usar a IA grátis da Rich (sem chave)</button></form>
      <p class="small muted">Na nuvem, com os nomes de lojas, dívidas e metas trocados por apelidos. Dá para trocar depois nos Ajustes.</p>` : ""}
      <p class="small">Para resolver, abra os <a href="/configuracoes#ia">Ajustes</a>.</p></div>` : ""}
    <p class="small muted chat-where">${chat.aiLocal ? "A IA roda neste computador: nada sai daqui." : "Na nuvem, nomes de lojas, dívidas e metas vão com apelidos."} O consultor vê seus números atuais a cada pergunta. <a href="/configuracoes">Trocar o modelo</a></p>`;
}

// limitNotice: acabou o grátis do finan_rich; o caminho para a chave grátis da própria pessoa.
function limitNotice() {
  return chat.cloud
    ? html`<p class="notice warn">O grátis da Rich chegou ao limite por agora. Para seguir com IA, use sua própria chave grátis (o Gemini dá uma de graça) em
      <a href="/configuracoes#ia-nuvem">Ajustes → Consultor sem computador</a>.</p>`
    : !isApp
    ? html`<p class="notice warn">O grátis da Rich chegou ao limite por agora. Para seguir com IA, use sua própria chave grátis (o Gemini dá uma de graça) em <a href="/configuracoes#ia">Ajustes</a>.</p>`
    : html`<p class="notice warn">O grátis da Rich chegou ao limite por agora. Para seguir com IA, use sua própria chave grátis nos Ajustes do computador.</p>`;
}

async function call(path, init = {}) {
  const api = await endpoint(path);
  const res = await fetch(api.url, { ...api.init, ...init, headers: { ...api.init.headers, ...(init.headers || {}) } });
  return res;
}

async function loadChat(ctx) {
  team = finance.team();
  agentId = await db.getMeta(AGENT_KEY, "otavio").catch(() => "otavio");
  await openChat(ctx);
}

async function openChat(ctx) {
  // No computador (isApp falso), a IA é sempre a dele: vai direto para a /api/chat.
  const cfg = isApp ? await cloud.config().catch(() => null) : null;
  if (cloud.ready(cfg) && (cfg.enabled || !ctx.server)) {
    const history = await cloud.loadChat();
    for (const m of history) {
      for (const p of m.proposals || []) p.applied = await cloud.applied(ctx.ledger, p).catch(() => false);
    }
    chat = { history, model: cfg.preset === "finan" ? "IA grátis da Rich" : `${cfg.preset} · ${cfg.model}`, ready: true, problem: "", busy: false, error: "", cloud: true };
    ctx.rerender();
    return;
  }
  if (isApp && !ctx.server) {
    chat = { setup: true };
    ctx.rerender();
    return;
  }
  try {
    const res = await call("/api/chat");
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    chat = { history: body.history, model: body.model, ready: body.ready, problem: body.problem || "", busy: false, error: "", aiLocal: body.local, use: body.use, free: body.free };
  } catch (err) {
    const offline = err instanceof TypeError;
    const noLink = isApp ? "Sem conexão com o computador. O consultor funciona quando o celular estiver no mesmo Wi-Fi e a Rich aberta lá."
      : "Sem conexão com a Rich. Confira se ela está aberta no computador e recarregue a página.";
    chat = { history: [], model: "", ready: false, offline, problem: offline ? noLink : err.message, busy: false, error: "" };
  }
  ctx.rerender();
}

// showPartial mostra a resposta enquanto ela é gerada, sem redesenhar a tela toda. Os pedaços que
// chegam no mesmo quadro viram uma atualização só; o negrito ainda aberto é fechado só na tela
// (sem "**" solto), e a resposta final chega inteira.
let frame = 0;
function showPartial(text) {
  const first = !chat.partial;
  chat.partial = text;
  if (first) document.querySelectorAll(".msg.pending .thinking, .msg.pending .slow-note").forEach((x) => x.remove());
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    const el = document.querySelector(".msg.pending .partial");
    if (el && chat?.partial) el.innerHTML = partialHTML(chat.partial);
  });
}

// askAI: o "Perguntar à IA" (e o "Tentar de novo com a IA"): vai para a IA mesmo quando o
// app tem a resposta. Sem o cartão dos números: a resposta do app está logo acima.
async function ask(ctx, question, askAI = false) {
  const agent = agentId;
  // Quem escreve pelo teclado (computador) volta para a caixa no fim; no toque, não: o teclado
  // da tela cobriria a resposta.
  const typed = document.activeElement?.name === "message" && matchMedia("(pointer: fine)").matches;
  say(`${member(agent).name} está escrevendo…`);
  chat.stopped = null;
  chat.history.push({ role: "user", content: question });
  chat.busy = true;
  chat.draft = "";
  chat.error = "";
  chat.suggest = null;
  chat.offline = false;
  chat.numbers = "";
  chat.scroll = true; // cada redesenho desta pergunta mostra o fim da conversa
  ctx.rerender();
  // Os números do app aparecem na hora; a resposta da IA chega embaixo deles.
  // No computador, eles vêm do servidor, no primeiro evento da resposta.
  chat.numbers = isApp && !askAI ? await cloud.numbers(ctx.ledger, question, agent).catch(() => "") : "";
  if (chat.numbers) ctx.rerender();
  try {
    if (chat.cloud) {
      let streamed = ""; // a resposta aos poucos; no fim vale a resposta inteira (reply)
      const reply = await cloud.ask(ctx.ledger, chat.history.slice(0, -1), question, agent, (t) => showPartial((streamed += t)), askAI);
      chat.partial = "";
      chat.history.push(assistantMessage(reply, agent, chat.numbers));
      suggestHandoff(question, agent, askAI);
      await cloud.saveChat(chat.history);
      finish(ctx, agent, typed);
      return;
    }
    // No navegador do computador dá para parar: cancelar a requisição cancela a IA lá, e o servidor
    // não grava nada. No app pareado não: o fetch é o CapacitorHttp, que ignora o cancelamento.
    if (!isApp) {
      controller = new AbortController();
      ctx.rerender(); // o botão de enviar vira "Parar"
    }
    await window.finanSync?.(); // a IA vê os lançamentos mais recentes deste aparelho
    const res = await call("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: question, agent, askAI }), signal: controller?.signal });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    let answer = "";
    let app = null; // resposta do app, sem IA: { text, reason, limit }
    const proposals = []; // lançamentos que a IA propôs: entram só com o "Adicionar"
    // A resposta vem em eventos "data: {...}", mostrados conforme chegam (no app, chega tudo de uma vez).
    await window.Finan.readSSE(res, (ev) => {
      if (ev.text) showPartial((answer += ev.text));
      if (ev.proposal) proposals.push(ev.proposal);
      if (ev.app) app = ev.app;
      if (ev.numbers && !chat.numbers) {
        chat.numbers = ev.numbers;
        ctx.rerender();
      }
    });
    chat.partial = "";
    chat.history.push(assistantMessage(app ? { answer: app.text, proposals, app: true, aiError: app.reason, limit: app.limit } : { answer, proposals }, agent, chat.numbers));
    suggestHandoff(question, agent, askAI);
  } catch (err) {
    if (err.name === "AbortError") { // "Parar": o parcial fica na tela, fora do histórico; a pergunta volta para a caixa
      chat.history.pop();
      chat.stopped = { question, agent, partial: chat.partial };
      chat.partial = "";
      chat.draft = question;
      return finish(ctx, agent, typed);
    }
    chat.partial = "";
    // TypeError: fetch daqui; "network error": fetch do Go (IA na nuvem) que caiu no meio.
    const reason = err instanceof TypeError || /network error/.test(err.message) ? (chat.cloud ? "sem internet" : "sem conexão com o computador") : err.message;
    // Sem IA, o personagem responde com as contas do app (só onde há o advisor.wasm: app e site).
    const reply = isApp ? await cloud.offline(ctx.ledger, question, agent).catch(() => null) : null;
    if (!chat.cloud && err instanceof TypeError) chat.offline = true;
    if (reply) {
      chat.history.push(assistantMessage({ ...reply, aiError: reason }, agent, chat.numbers));
      if (chat.cloud) await cloud.saveChat(chat.history).catch(() => {});
    } else {
      chat.history.pop();
      chat.error = reason;
      chat.failed = question; // o "Tentar de novo" manda esta
      chat.draft = question; // a pergunta não foi salva: volta para a caixa, para tentar de novo
    }
  }
  finish(ctx, agent, typed);
}

// finish: fim da pergunta (com resposta, resposta do app ou erro): avisa e devolve o foco.
function finish(ctx, agent, typed) {
  chat.busy = false;
  controller = null;
  // Só se o foco não foi para outro lugar durante a geração (o redesenho do #app o perde de qualquer jeito).
  chat.refocus = typed && (document.activeElement === document.body || !!document.activeElement?.closest("#app"));
  say(chat.error ? "" : chat.stopped ? "Resposta interrompida." : `${member(agent).name} respondeu.`);
  ctx.rerender();
}

// assistantMessage: a resposta para a conversa; app/aiError/limit marcam a resposta sem IA;
// numbers são as contas do app mostradas antes da resposta (ficam no cartão recolhível).
function assistantMessage({ answer, proposals = [], app, aiError, limit }, agent, numbers) {
  const m = { role: "assistant", content: answer, proposals, agent };
  if (numbers) m.numbers = numbers;
  if (app) Object.assign(m, { app: true, aiError: aiError || "", limit: !!limit });
  return m;
}

// suggestHandoff: se o assunto é de outro do time, oferece perguntar para ele (do mesmo jeito:
// askAI segue). Não depois da resposta que o app deu sozinho: a conta é a mesma para todo o time.
function suggestHandoff(question, agent, askAI) {
  const other = finance.route(question), last = chat.history.at(-1);
  chat.suggest = other && other !== agent && !(last?.app && !last.aiError) ? { agent: other, question, askAI } : null;
}

// pick troca quem responde. O que já estava escrito continua na caixa (lido só
// agora: a pessoa pode ter digitado enquanto a escolha era guardada).
async function pick(ctx, agent) {
  agentId = agent;
  chat.suggest = null;
  await db.setMeta(AGENT_KEY, agent).catch(() => {});
  chat.draft = document.querySelector('[data-form="ask"] [name=message]')?.value || "";
  ctx.rerender();
}

export function bind(root, ctx) {
  if (!chat) {
    loadChat(ctx);
    return;
  }
  // A IA desligada: um toque liga a grátis da Rich ali mesmo (sem conta, sem chave).
  root.querySelector('[data-action="ai-on"]')?.addEventListener("click", async () => {
    await cloud.saveConfig({ preset: "finan", model: "", enabled: false, apiKey: "" });
    await openChat(ctx);
  });
  const prepared = root.querySelector("[data-draft-input]");
  prepared?.addEventListener("input", () => { pendingDraft = prepared.value.slice(0, 500); });
  const form = root.querySelector('[data-form="ask"]');
  if (!form) return; // só o aviso de configurar a IA
  statusBox(); // vazia antes do primeiro aviso: região que já nasce com texto não é anunciada
  if (pendingDraft !== null) {
    chat.draft = pendingDraft;
    pendingDraft = null;
    chat.suggest = null;
    ctx.rerender();
    return;
  }
  // Vindo do "Perguntar para ..." do Painel: quem avisou e a pergunta já escrita.
  const want = ctx.params.get("agente"), question = ctx.params.get("pergunta");
  if (want !== null || question !== null) {
    history.replaceState(null, "", "/chat"); // recarregar não escreve a pergunta de novo
    if (team.some((a) => a.id === want)) {
      agentId = want;
      db.setMeta(AGENT_KEY, want).catch(() => {});
    }
    chat.draft = (question || "").slice(0, 500);
    chat.suggest = null;
    ctx.rerender();
    return;
  }
  if (chat.scroll) {
    root.querySelector(".messages > :last-child")?.scrollIntoView({ block: "end" });
    chat.scroll = chat.busy;
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = form.elements.message.value.trim();
    if (q && !chat.busy) ask(ctx, q);
  });
  form.elements.message.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  form.elements.message.addEventListener("input", (e) => {
    chat.draft = form.elements.message.value;
    if (e.isTrusted) sendClickAt = -Infinity; // digitou: o próximo clique é outro envio, não um duplo
  });
  // Safari não tem field-sizing (app.css): aqui a caixa cresce com o texto.
  if (!CSS.supports("field-sizing", "content")) {
    const box = form.elements.message;
    box.addEventListener("input", () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 160)}px`; });
  }
  if (chat.refocus && !chat.busy) {
    chat.refocus = false;
    form.elements.message.focus({ preventScroll: true });
  }
  if (chat.draft) { // a pergunta do Painel (ou a que já estava escrita), pronta para enviar ou mudar
    const box = form.elements.message;
    box.dispatchEvent(new Event("input"));
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
  // O cartão dos números fica como a pessoa deixou quando a tela é redesenhada.
  root.querySelectorAll("details[data-numbers]").forEach((d) => d.addEventListener("toggle", () => {
    const m = chat.history[d.dataset.numbers];
    if (m) m.numbersOpen = d.open;
  }));
  root.querySelectorAll("[data-agent]").forEach((b) => b.addEventListener("click", () => !chat.busy && pick(ctx, b.dataset.agent)));
  root.querySelector("[data-handoff]")?.addEventListener("click", async () => {
    const { agent, question, askAI } = chat.suggest;
    await pick(ctx, agent);
    ask(ctx, question, askAI);
  });
  root.querySelectorAll("[data-suggest]").forEach((b) => b.addEventListener("click", () => ask(ctx, b.dataset.suggest)));
  // Perguntar à IA / Tentar de novo: a mesma pergunta, agora para a IA (a resposta do app continua na conversa).
  root.querySelector("[data-retry]")?.addEventListener("click", (e) => !chat.busy && ask(ctx, chat.history[e.currentTarget.dataset.retry - 1].content, true));
  root.querySelector("[data-retry-error]")?.addEventListener("click", () => !chat.busy && chat.failed && ask(ctx, chat.failed));
  // "Enviar" e "Parar" ficam no mesmo lugar: o segundo toque de um clique duplo não reenvia a
  // pergunta parada nem para a que acabou de sair. (e.detail não serve: zera quando o botão troca.)
  form.querySelector(".send").addEventListener("click", (e) => {
    const double = e.timeStamp - sendClickAt < 500;
    sendClickAt = e.timeStamp;
    if (double) return e.preventDefault();
    if ("stop" in e.currentTarget.dataset) controller?.abort();
  });
  const clearDialog = root.querySelector("#clear-chat");
  root.querySelector('[data-action="clear"]')?.addEventListener("click", (e) => openModal(clearDialog, e.currentTarget));
  root.querySelector("[data-clear-confirm]")?.addEventListener("click", async () => {
    if (chat.cloud) await cloud.saveChat([]);
    else await call("/api/chat/limpar", { method: "POST" }).catch(() => {});
    chat.history = [];
    chat.stopped = null;
    closeModal(clearDialog);
    chat.refocus = true; // a janela e o botão somem: o foco vai para a caixa de mensagem
    ctx.rerender();
  });
  root.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(chat.history[Number(b.dataset.copy)].content);
      b.textContent = "Copiado";
      say("Resposta copiada.");
      setTimeout(() => { if (b.isConnected) b.textContent = "Copiar resposta"; }, 2000);
    } catch {
      ctx.error(new Error("Não deu para copiar a resposta."));
    }
  }));
  root.querySelectorAll("[data-propose]").forEach((b) => b.addEventListener("click", async () => {
    const [i, j] = b.dataset.propose.split(":").map(Number);
    const p = chat.history[i].proposals[j];
    try {
      await applyProposal(p);
      p.applied = true;
      await ctx.refresh("Pronto: " + p.label);
    } catch (err) {
      ctx.error(err);
    }
  }));
  root.querySelectorAll("[data-save]").forEach((b) => b.addEventListener("click", async () => {
    const i = Number(b.dataset.save);
    try {
      await saveNote(chat.history[i - 1]?.content, chat.history[i].content);
      await ctx.refresh("Resposta salva em Notas.");
    } catch (err) {
      ctx.error(err);
    }
  }));
}

// Os Ajustes mudaram a IA: a próxima abertura do consultor relê a configuração.
export function resetChat() { chat = null; pendingDraft = null; }
