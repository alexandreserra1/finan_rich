// Funções compartilhadas entre as páginas.
window.Finan = (function () {
  // postSSE faz um POST e chama onEvent para cada evento "data: {json}" recebido.
  // Rejeita se o servidor enviar {"error": "..."}.
  async function postSSE(url, body, onEvent) {
    const res = await fetch(url, { method: "POST", body });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    return readSSE(res, onEvent);
  }

  // readSSE lê os eventos de uma resposta conforme eles chegam (o Consultor usa direto).
  async function readSSE(res, onEvent) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (!chunk.startsWith("data: ")) continue;
        const ev = JSON.parse(chunk.slice(6));
        if (ev.error) throw new Error(ev.error);
        onEvent(ev);
      }
    }
  }

  // Markdown mínimo e seguro: escapa o HTML antes de aplicar a formatação. Para continuar seguro,
  // nenhum texto da IA pode ir para um atributo (link ou imagem pediriam lista de esquemas e aspas escapadas).
  function markdown(text) {
    const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const inline = (s) => s
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/R\$ [-−]?\d[\d.,]*/g, (v) => `<span class="nowrap">${v}</span>`); // "R$" não fica numa linha e o valor na outra
    let html = "", list = null, table = null;
    // Tabela (| a | b |): a primeira linha é o cabeçalho; números ficam à direita.
    const cell = (tag, c) => `<${tag}${/^[-+−]?\s*(R\$\s*)?[\d.,]+\s*%?$/.test(c) ? ' class="num"' : ""}>${inline(c)}</${tag}>`;
    const flushTable = () => {
      if (!table) return;
      const [head, ...rows] = table;
      html += `<div class="md-table" tabindex="0" role="region" aria-label="Tabela (rola para o lado)"><table><thead><tr>${head.map((c) => cell("th", c)).join("")}</tr></thead><tbody>` +
        rows.map((r) => `<tr>${r.map((c) => cell("td", c)).join("")}</tr>`).join("") + "</tbody></table></div>";
      table = null;
    };
    for (const line of esc.split("\n")) {
      const row = line.match(/^\s*\|(.*)\|\s*$/);
      if (row) {
        if (list) { html += `</${list}>`; list = null; }
        if (!/^[\s|:-]+$/.test(row[1])) (table ||= []).push(row[1].split("|").map((c) => c.trim()));
        continue;
      }
      flushTable();
      const ul = line.match(/^\s*[-*]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/);
      const kind = ul ? "ul" : ol ? "ol" : null;
      if (list && kind !== list) { html += `</${list}>`; list = null; }
      if (kind) {
        if (!list) { html += `<${kind}>`; list = kind; }
        html += `<li>${inline((ul || ol)[1])}</li>`;
      } else if (/^#{1,4}\s/.test(line)) {
        html += `<h4>${inline(line.replace(/^#+\s/, ""))}</h4>`;
      } else if (/^\s*&gt;/.test(line)) {
        html += `<blockquote>${inline(line.replace(/^\s*&gt;\s?/, ""))}</blockquote>`;
      } else if (line.trim() !== "") {
        html += `<p>${inline(line)}</p>`;
      }
    }
    if (list) html += `</${list}>`;
    flushTable();
    return html;
  }

  function formatBytes(n) {
    return n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.round(n / 1e6) + " MB";
  }

  // Botão "Baixar modelo": mostra o progresso e recarrega a página ao terminar.
  document.querySelectorAll("[data-pull]").forEach((button) => {
    const box = button.closest(".notice");
    const status = box.querySelector(".pull-status");
    const bar = box.querySelector(".pull-bar");
    button.addEventListener("click", async () => {
      button.disabled = true;
      bar.hidden = false;
      try {
        await postSSE("/configuracoes/baixar-modelo", null, (ev) => {
          if (ev.done) return;
          if (ev.total) {
            bar.value = Math.floor((ev.completed / ev.total) * 100);
            status.textContent = `Baixando: ${formatBytes(ev.completed || 0)} de ${formatBytes(ev.total)}`;
          } else {
            status.textContent = ev.status;
          }
        });
        status.textContent = "Pronto! Recarregando…";
        location.reload();
      } catch (err) {
        status.textContent = "Erro: " + err.message;
        button.disabled = false;
      }
    });
  });

  // PWA: o service worker só funciona em https ou no próprio computador
  // (localhost); pelo Wi-Fi em http o navegador ignora, e o app segue normal.
  // No app do celular as telas já vêm dentro do app: não precisa.
  const inApp = document.documentElement.dataset.app === "mobile";
  if ("serviceWorker" in navigator && window.isSecureContext && !inApp && location.pathname !== "/entrar") {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  // Botão "Instalar app" (Chrome, Edge e Android avisam quando dá para instalar).
  const installButton = document.querySelector("[data-install]");
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
    if (installButton) installButton.hidden = false;
  });
  installButton?.addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    installButton.hidden = true;
  });

  // Formulários com data-confirm pedem confirmação antes de enviar (no lugar
  // de onsubmit="", que a CSP não deixa rodar).
  document.querySelectorAll("form[data-confirm]").forEach((form) => form.addEventListener("submit", (e) => {
    if (!confirm(form.dataset.confirm)) e.preventDefault();
  }));

  return { postSSE, readSSE, markdown };
})();

// Menu "Mais" (celular): abre a lateral com todas as telas; fecha no Esc, ao tocar
// fora dela ou ao escolher uma tela.
(function () {
  const button = document.querySelector("[data-menu]");
  if (!button) return;
  const isOpen = () => document.body.classList.contains("menu-open");
  const set = (open) => {
    document.body.classList.toggle("menu-open", open);
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => set(!isOpen()));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen()) { set(false); button.focus(); }
  });
  document.addEventListener("click", (e) => {
    if (isOpen() && (e.target.closest("#menu a") || !e.target.closest("#menu"))) set(false);
  });
})();
