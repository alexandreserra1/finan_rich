// Primeiro uso: sem nenhum lançamento, o Painel mostra um passo a passo curto
// em vez de uma tela vazia. Cada passo grava com o mesmo ctx.save (e as mesmas
// regras em Go) das outras telas: conta, renda e gastos fixos (recorrências),
// divisão do salário, dívida e meta. Tudo é opcional. O passo fica no endereço
// (?passo=2), então voltar funciona. Cada formulário tem um ID fixo por
// desenho da tela: clique repetido ou reenvio gravam o mesmo registro.
import * as finance from "../finance.js";
import * as lock from "../lock.js";
import { isApp } from "../device.js";
import { BUCKETS, SPENDING, currentMonth, html, newId, today } from "../ui.js";
import { ACCOUNT_KINDS } from "./accounts.js";

// Preferência sincronizada: o guia terminou (ou foi pulado) em algum aparelho.
const DONE = "primeiro-uso";
const STEPS = ["Sua conta", "Sua renda", "Gastos fixos", "Orçamento", "Dívidas", "Objetivos"];
const KINDS = ["corrente", "poupanca", "carteira"]; // cartão tem fatura e fechamento: fica em Contas

export function show({ ledger, params }) {
  if (params.get("passo")) return true;
  return !ledger.transactions.some((t) => !t.deleted) && !ledger.recurring.some((r) => !r.deleted) &&
    !ledger.prefs.some((p) => p.id === DONE && !p.deleted);
}

const stepOf = (params) => Math.min(Math.max(Number(params.get("passo")) || 1, 1), STEPS.length);

function splitOf(ledger) {
  return ledger.prefs.find((p) => p.id === "split" && !p.deleted)?.value || { necessidades: 50, desejos: 30, investimentos: 20 };
}

const HINTS = {
  necessidades: "moradia, mercado, contas, transporte",
  desejos: "lazer, restaurantes, compras",
  investimentos: "reserva de emergência e investimentos",
};


const live = (list) => list.filter((x) => !x.deleted);

// O motor em Go diz se uma recorrência com este dia já geraria o lançamento hoje.
// Ele limita 29 a 31 ao último dia do mês curto; copiar essa conta aqui divergiria.
const dueToday = (day) => day >= 1 && day <= 31 &&
  finance.recurringDue({ recurring: [{ id: "onb", day, start: currentMonth() }], transactions: [] }, today()).length > 0;

const same = (a, b) => String(a).trim().toLocaleLowerCase("pt-BR") === String(b).trim().toLocaleLowerCase("pt-BR");

// Mês seguinte a um AAAA-MM.
function nextMonth(key) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Dinheiro com sinal opcional ("-350,00": conta no negativo), como em Contas.
function signedMoney(text, label) {
  const t = text.trim();
  if (!t) return 0;
  try { return finance.parseMoney(t.replace(/^-/, "")) * (t.startsWith("-") ? -1 : 1); } catch (err) { throw new Error(`${label}: ${err.message}`); }
}

// O que já está cadastrado neste passo (vindo do guia ou de antes), com
// "Continuar" em destaque e o formulário recolhido para adicionar outro.
function withList(items, empty, addLabel, form, primary = { action: "next", label: "Continuar" }) {
  if (!items.length) return html`<p class="muted small">${empty}</p>${form}`;
  return html`
    <ul class="onb-list" aria-label="Já cadastrado">${items.map((i) => html`<li><strong>${i.title}</strong><span class="muted small">${i.detail}</span></li>`)}</ul>
    <p><button type="button" data-action="${primary.action}">${primary.label}</button></p>
    <details class="onb-more"><summary>${addLabel}</summary>${form}</details>`;
}

const accountSelect = (accounts, label, pick) => accounts.length
  ? html`<label class="wide">${label}
      <select name="account_id"><option value="">Sem conta</option>${accounts.map((a) => html`<option value="${a.id}" ${a.id === pick ? "selected" : ""}>${a.name}</option>`)}</select></label>` : "";

// Se o dia deste mês já passou, a recorrência geraria o lançamento de hoje.
// Quem já contou isso no saldo da conta escolhe começar só no mês seguinte.
const inBalance = (checkedYes) => html`
  <fieldset class="wide onb-balance" data-in-balance hidden>
    <legend>O valor deste mês já passou do dia. Ele já está no saldo da conta?</legend>
    <label class="check"><input type="radio" name="in_balance" value="sim" ${checkedYes ? "checked" : ""}> Já está no saldo: só começa a contar no mês que vem (não entra nos totais deste mês)</label>
    <label class="check"><input type="radio" name="in_balance" value="nao" ${checkedYes ? "" : "checked"}> Ainda não está, ou ainda não paguei: lançar agora, no dia do vencimento</label>
  </fieldset>`;

function body(step, ledger) {
  const accounts = live(ledger.accounts);
  const nonCard = accounts.filter((a) => a.kind !== "cartao");
  const id = newId(); // um por desenho da tela: reenvio grava o mesmo registro
  switch (step) {
    case 1: {
      const form = html`
        <form data-form="welcome" class="grid-form" data-id="${id}">
          <label class="wide">Nome da conta <input name="name" required maxlength="60" placeholder="Ex.: Nubank, Itaú, Carteira" autocomplete="off"></label>
          <label class="half">Tipo <select name="kind">${KINDS.map((k) => html`<option value="${k}">${ACCOUNT_KINDS[k]}</option>`)}</select></label>
          <label class="half">Saldo hoje (R$) <input name="initial" inputmode="decimal" placeholder="0,00"></label>
          <p class="wide small muted onb-note">Saldo é o que tem nela agora, já com tudo que entrou ou saiu este mês. O app soma os próximos lançamentos a partir daí. Pode ser negativo.</p>
          <button type="submit">Salvar conta</button>
        </form>`;
      return html`
        <h2 tabindex="-1">Onde fica o seu dinheiro?</h2>
        <p class="muted">Comece pela conta que você mais usa. Cartão de crédito e outras contas você adiciona depois em Contas.</p>
        ${withList(accounts.map((a) => ({ title: a.name, detail: `${ACCOUNT_KINDS[a.kind]} · saldo inicial ${finance.money(a.initialCents || 0)}` })),
          "Se preferir, pule: dá para cadastrar a conta depois.", "Adicionar outra conta", form)}`;
    }
    case 2: {
      const incomes = live(ledger.recurring).filter((r) => r.kind === "entrada");
      const form = html`
        <form data-form="welcome" class="grid-form" data-id="${id}">
          <label class="wide">De onde vem <input name="description" required maxlength="80" value="${incomes.length ? "" : "Salário"}" placeholder="Ex.: Salário, PJ, Aluguel recebido"></label>
          <label class="half">Valor líquido (R$) <input name="amount" required inputmode="decimal" placeholder="3.500,00"></label>
          <label class="half">Dia do pagamento <input type="number" name="day" min="1" max="31" value="5" required></label>
          ${accountSelect(nonCard, "Cai em qual conta?", nonCard[0]?.id)}
          ${inBalance(nonCard.length > 0)}
          <button type="submit">Salvar renda</button>
        </form>`;
      return html`
        <h2 tabindex="-1">Quanto entra por mês?</h2>
        <p class="muted">Vira um lançamento que entra sozinho todo mês, no dia do pagamento. Tem mais de uma fonte, como CLT e PJ? Cadastre uma de cada vez.</p>
        ${withList(incomes.map((r) => ({ title: r.description, detail: `${finance.money(r.amountCents)} · todo dia ${r.day}` })),
          "Se preferir, pule: você pode lançar a renda depois.", "Adicionar outra renda", form)}`;
    }
    case 3: {
      const fixed = live(ledger.recurring).filter((r) => r.kind === "saida");
      const cats = live(ledger.categories).filter((c) => c.bucket !== "renda").sort((a, b) => SPENDING.indexOf(a.bucket) - SPENDING.indexOf(b.bucket)); // essenciais primeiro: é onde moram aluguel e contas
      const form = html`
        <form data-form="welcome" class="grid-form" data-id="${id}">
          <label class="wide">O que é <input name="description" required maxlength="80" placeholder="Ex.: Aluguel, Internet, Streaming"></label>
          <label class="half">Valor (R$) <input name="amount" required inputmode="decimal" placeholder="1.200,00"></label>
          <label class="half">Dia do vencimento <input type="number" name="day" min="1" max="31" value="5" required></label>
          <label class="wide">Categoria <select name="category_id">${cats.map((c) => html`<option value="${c.id}">${c.name} · ${BUCKETS[c.bucket]}</option>`)}</select></label>
          ${accountSelect(accounts, "Sai de qual conta?", nonCard[0]?.id)}
          ${inBalance(accounts.length > 0)}
          <button type="submit">Salvar gasto fixo</button>
        </form>`;
      return html`
        <h2 tabindex="-1">O que você paga todo mês?</h2>
        <p class="muted">Aluguel, internet, energia, assinaturas. O app lança cada um no dia do vencimento e você acompanha o que pesa no mês. Nada é cadastrado por você sem pedir.</p>
        ${withList(fixed.map((r) => ({ title: r.description, detail: `${finance.money(r.amountCents)} · todo dia ${r.day}` })),
          "Se preferir, pule: dá para adicionar em Lançamentos, na aba Recorrências.", "Adicionar outro gasto fixo", form)}`;
    }
    case 4: {
      const split = splitOf(ledger);
      return html`
        <h2 tabindex="-1">Como dividir o salário?</h2>
        <p class="muted">A regra 50/30/20 é um bom começo: metade para o essencial, 30% para o que você gosta e 20% para guardar. Ajuste se a sua realidade for outra (a soma precisa dar 100%).</p>
        <form data-form="welcome" class="grid-form">
          ${SPENDING.map((b) => html`<label class="half">${BUCKETS[b]} (%) <input type="number" name="${b}" min="0" max="100" value="${split[b] ?? 0}" required>
            <small class="muted">${HINTS[b]}</small></label>`)}
          <button type="submit">Continuar</button>
        </form>`;
    }
    case 5: {
      const form = html`
        <form data-form="welcome" class="grid-form" data-id="${id}">
          <label>Nome <input name="name" required placeholder="Ex.: Cartão de crédito"></label>
          <label class="half">Quanto deve (R$) <input name="balance" required inputmode="decimal"></label>
          <label class="half">Juros ao mês (%) <input name="rate" inputmode="decimal" placeholder="Ex.: 12,5"></label>
          <label class="half">Parcela mínima (R$) <input name="min_payment" inputmode="decimal"></label>
          <label class="half">Dia do vencimento <input type="number" name="due_day" min="1" max="31"></label>
          <button type="submit">Cadastrar dívida</button>
        </form>`;
      const debts = live(ledger.debts);
      return html`
        <h2 tabindex="-1">Tem alguma dívida?</h2>
        <p class="muted">Cartão, empréstimo, cheque especial… Cadastrando, o app mostra quanto de juros ela gera e qual pagar primeiro. Tem mais de uma? Cadastre a maior agora e as outras em Dívidas.</p>
        ${withList(debts.map((d) => ({ title: d.name, detail: `${finance.money(d.balanceCents)} · juros ${(d.monthlyRateBp / 100).toLocaleString("pt-BR")}% ao mês` })),
          "Nenhuma dívida cadastrada ainda.", "Adicionar outra dívida", form)}
        ${debts.length ? "" : html`<p><button type="button" class="secondary" data-action="next">Não tenho dívidas</button></p>`}`;
    }
    default: {
      const form = html`
        <form data-form="welcome" class="grid-form" data-id="${id}">
          <label class="wide">Nome <input name="name" required maxlength="80" value="Reserva de emergência"></label>
          <label class="half">Quanto quer juntar (R$) <input name="target" required inputmode="decimal" placeholder="10.000,00"></label>
          <label class="half">Prazo <input type="month" name="deadline"></label>
          <button type="submit">Criar meta e terminar</button>
        </form>`;
      return html`
        <h2 tabindex="-1">Um objetivo para começar</h2>
        <p class="muted">Se não sabe por onde começar, a reserva de emergência (3 a 6 meses dos seus gastos) é a primeira meta de quase todo mundo.</p>
        ${withList(live(ledger.goals).map((g) => ({ title: g.name, detail: `meta de ${finance.money(g.targetCents)}` })),
          "Nenhuma meta criada ainda.", "Adicionar outra meta", form, { action: "finish-summary", label: "Terminar" })}`;
    }
  }
}

const STEP_HINTS = ["Onde o seu dinheiro fica e quanto tem hoje.", "Quanto entra por mês, de uma ou mais fontes.", "Aluguel, internet, assinaturas.",
  "50/30/20 ou a sua: essencial, desejos e guardar.", "Mostra os juros e qual pagar primeiro.", "A reserva de emergência é o começo de quase todo mundo."];

export function render({ ledger, params }) {
  // Sem passo escolhido: o estado vazio do Painel, com o começo do guia.
  if (!params.get("passo")) {
    return html`
      <div class="page-head"><div class="title"><span class="kicker">Visão do mês</span><h1>Painel</h1></div></div>
      <section class="welcome welcome-empty">
        <div class="card hero first-use">
          <span class="hero-label caps">Primeiro uso</span>
          <div class="first-use-text">
            <h2>Como você quer começar?</h2>
            <p>Importe um extrato, registre um movimento ou siga o guia opcional. Não precisa configurar tudo agora.</p>
          </div>
          ${isApp ? html`<p class="lock-offer small" data-lock-offer><strong>Seus dados ficam neste aparelho.</strong> Proteja o app com a digital, o rosto ou uma senha: <a href="/configuracoes?bloquear=1">proteger agora</a>.</p>` : ""}
          <div class="first-use-actions">
            <a class="btn" href="/?passo=1">Começar agora</a>
            <a class="btn secondary" href="/importar">Importar e revisar um extrato</a>
            <a class="btn secondary" href="/lancamentos?novo=1">Registrar um movimento</a>
            <button type="button" class="link plain" data-action="finish">Pular e ir para o Painel</button>
          </div>
        </div>
        <ol class="panel step-list">
          ${STEPS.map((title, i) => html`<li><span class="step-n">${i + 1}</span><span><strong>${title}</strong><span class="muted small">${STEP_HINTS[i]}</span></span></li>`)}
        </ol>
      </section>`;
  }
  const step = stepOf(params);
  return html`
    <div class="page-head"><div class="title"><span class="kicker">Primeiro uso · passo ${step} de ${STEPS.length}</span><h1>Bem-vindo à Rich</h1></div></div>
    <section class="panel welcome">
      <ol class="steps" aria-label="Passos">
        ${STEPS.map((s, i) => html`<li class="${i + 1 < step ? "done" : ""}" ${i + 1 === step ? html`aria-current="step"` : ""}>${s}</li>`)}
      </ol>
      <p class="small muted">Passo ${step} de ${STEPS.length} · tudo é opcional</p>
      ${body(step, ledger)}
      <div class="row welcome-skip">
        ${step < STEPS.length ? html`<button type="button" class="link plain" data-action="next">Pular este passo</button>` : ""}
        <button type="button" class="link plain" data-action="finish">${step < STEPS.length ? "Pular tudo" : "Pular"} e ir para o Painel</button>
      </div>
    </section>`;
}

export function bind(root, ctx) {
  const step = stepOf(ctx.params);
  const next = () => ctx.go(`/?passo=${step + 1}`);
  const finish = async (message) => {
    await ctx.save("pref", { id: DONE, value: true }, null, { rerender: false });
    ctx.go("/");
    if (message) ctx.flash(message);
  };
  root.querySelectorAll('[data-action="next"]').forEach((b) => b.addEventListener("click", next));
  root.querySelectorAll('[data-action="finish-summary"]').forEach((b) => b.addEventListener("click", () => finish(summary(ctx.ledger)).catch((err) => ctx.error(err))));
  root.querySelectorAll('[data-action="finish"]').forEach((b) => b.addEventListener("click", () => finish().catch((err) => ctx.error(err))));

  // Com o bloqueio já ligado, o convite para proteger o app não aparece.
  const offer = root.querySelector("[data-lock-offer]");
  if (offer) lock.status().then((s) => { if (s.on) offer.remove(); }).catch(() => {});

  root.querySelector(".welcome h2")?.focus({ preventScroll: true }); // teclado e leitor de tela começam no título do passo

  const form = root.querySelector('[data-form="welcome"]');
  if (!form) return; // estado vazio: só o "Começar agora" e o "Pular"
  const f = form.elements;

  // Dia que já passou neste mês: pergunta se o valor já está no saldo.
  const ask = form.querySelector("[data-in-balance]");
  if (ask) {
    const sync = () => { ask.hidden = !(f.account_id?.value && dueToday(Number(f.day.value))); };
    f.day.addEventListener("input", sync);
    f.account_id?.addEventListener("change", sync);
    sync();
  }
  // Com o valor já no saldo, começa só no mês seguinte; senão, neste mês.
  const startFor = () => (ask && !ask.hidden && f.in_balance.value === "sim" ? nextMonth(currentMonth()) : currentMonth());

  let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const id = form.dataset.id || undefined;
    const money = (input, label) => {
      if (!input.value.trim()) return 0;
      try { return finance.parseMoney(input.value); } catch (err) { throw new Error(`${label}: ${err.message}`); }
    };
    const quiet = { rerender: false };
    try {
      const other = (list) => live(list).filter((x) => x.id !== id); // o mesmo registro reenviado não conta como repetido
      if (step === 1) {
        if (other(ctx.ledger.accounts).some((a) => same(a.name, f.name.value))) throw new Error(`Você já tem a conta "${f.name.value.trim()}". Use outro nome ou ajuste em Contas.`);
        await ctx.save("account", { id, name: f.name.value.trim(), kind: f.kind.value, initialCents: signedMoney(f.initial.value, "saldo") }, null);
        return; // a tela se redesenha com a conta na lista
      }
      if (step === 2 || step === 3) {
        const income = step === 2;
        let categoryId = f.category_id?.value;
        if (income) {
          const cats = ctx.ledger.categories.filter((c) => !c.deleted && c.bucket === "renda");
          const salary = cats.find((c) => /sal[aá]rio/i.test(c.name)) || cats[0];
          if (!salary) throw new Error("crie uma categoria de renda em Categorias antes");
          categoryId = salary.id;
        }
        const amountCents = money(f.amount, "valor");
        if (other(ctx.ledger.recurring).some((r) => r.kind === (income ? "entrada" : "saida") && same(r.description, f.description.value) && r.amountCents === amountCents && r.day === Number(f.day.value))) {
          throw new Error(`"${f.description.value.trim()}" já está na lista, com o mesmo valor e dia.`);
        }
        await ctx.save("recurring", {
          id, kind: income ? "entrada" : "saida", description: f.description.value.trim(), amountCents,
          categoryId, day: Number(f.day.value), start: startFor(), accountId: f.account_id?.value || undefined,
        }, null);
        return;
      }
      if (step === 4) {
        const value = Object.fromEntries(SPENDING.map((b) => [b, Number(f[b].value)]));
        await ctx.save("pref", { id: "split", value }, null, quiet);
        next();
      } else if (step === 5) {
        if (other(ctx.ledger.debts).some((d) => same(d.name, f.name.value))) throw new Error(`Você já cadastrou a dívida "${f.name.value.trim()}". Use outro nome ou ajuste em Dívidas.`);
        await ctx.save("debt", {
          id, name: f.name.value.trim(), creditor: "", balanceCents: money(f.balance, "quanto deve"),
          monthlyRateBp: money(f.rate, "juros"), // "12,5" → 1250 pontos-base, como na tela de Dívidas
          minPaymentCents: money(f.min_payment, "parcela"), dueDay: Number(f.due_day.value) || 0,
        }, null, quiet);
        next();
      } else {
        if (other(ctx.ledger.goals).some((g) => same(g.name, f.name.value))) throw new Error(`Você já criou a meta "${f.name.value.trim()}". Use outro nome ou ajuste em Metas.`);
        await ctx.save("goal", {
          id, name: f.name.value.trim(), targetCents: money(f.target, "valor da meta"), savedCents: 0,
          deadline: f.deadline.value || undefined, startDate: today(),
        }, null, quiet);
        await finish(summary(ctx.ledger));
      }
    } catch (err) {
      ctx.error(err);
      busy = false;
      button.disabled = false;
    }
  });
}

// Confirmação ao terminar: diz o que ficou montado, só com o que existe.
function summary(ledger) {
  const n = (list) => live(list).length;
  const parts = [[n(ledger.accounts), "conta", "contas"], [live(ledger.recurring).filter((r) => r.kind === "entrada").length, "renda", "rendas"],
    [live(ledger.recurring).filter((r) => r.kind === "saida").length, "gasto fixo", "gastos fixos"], [n(ledger.debts), "dívida", "dívidas"], [n(ledger.goals), "meta", "metas"]]
    .filter(([c]) => c > 0).map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
  return `Pronto! Seu painel está montado${parts.length ? `: ${parts.join(", ")}` : ""}. Agora é só lançar os gastos do dia a dia.`;
}
