// Medição de acessibilidade que roda dentro da página, compartilhada pelos testes que olham telas
// (a11y.test.mjs, no programa do computador, e site.test.mjs, na landing): `page.evaluate(audit)`
// devolve contraste, estados ARIA, nomes e rolagem lateral; `problemsOf` vira o resultado em frases.
// A função tem de ser autossuficiente: o Playwright a serializa e a roda no navegador.

// audit roda dentro da página e devolve o que está fora do padrão (mode "focus": descreve o
// controle que está com o foco, para o `walk`).
export function audit(mode) {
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
  // Fundo de verdade em cinco pontos do texto (centro e cantos): para cada ponto, as camadas
  // translúcidas de baixo para cima, até a primeira opaca, contando só quem de fato cobre aquele
  // ponto (um rótulo posicionado fora da caixa do pai, como o mês embaixo de uma barra, não está
  // sobre o fundo do pai). Degradê linear vira a cor dele em cada ponto; null quando o fundo é
  // uma imagem ou um degradê que a medição não entende (esse texto não é medido).
  const backdrop = (el) => {
    const box = visibleBox(el);
    if (!box) return null;
    const points = [[0.5, 0.5], [0.05, 0.1], [0.95, 0.1], [0.05, 0.9], [0.95, 0.9]].map(([fx, fy]) => [box.left + box.width * fx, box.top + box.height * fy]);
    const chain = [];
    for (let n = el; n; n = n.parentElement) {
      const style = getComputedStyle(n);
      let gradient = null;
      // O <select> usa dois degradês só para desenhar a setinha; o texto fica sobre a cor de fundo.
      if (style.backgroundImage !== "none" && n.tagName !== "SELECT") gradient = gradientAt(style.backgroundImage, n.getBoundingClientRect()) ?? "unknown";
      // Quem rola (overflow auto ou scroll) mostra o próprio fundo atrás do conteúdo que passa pela janela dele.
      const scroller = [style.overflowX, style.overflowY].some((v) => v === "auto" || v === "scroll");
      chain.push({ rect: n.getBoundingClientRect(), bg: parse(style.backgroundColor), gradient, scroller });
    }
    const covers = (rect, x, y) => x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1;
    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    const backs = [];
    for (const [px, py] of points) {
      let x = px, y = py;
      const layers = [];
      for (const { rect, bg, gradient, scroller } of chain) {
        // Acima de quem rola, o conteúdo é visto pela janela dele: o ponto vale como o mais próximo dentro dela.
        if (scroller) { x = clamp(x, rect.left, rect.right); y = clamp(y, rect.top, rect.bottom); } else if (!covers(rect, x, y)) continue;
        if (gradient === "unknown") return null;
        let opaque = bg[3] === 1;
        if (gradient) { layers.push({ at: gradient, x, y }); opaque = opaque || gradient.opaque; }
        if (bg[3] > 0) layers.push({ color: bg });
        if (opaque) break;
      }
      let base = [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) {
        const [r, g, b, a] = layers[i].at ? layers[i].at(layers[i].x, layers[i].y) : layers[i].color;
        base = over([r, g, b], base, a);
      }
      backs.push(base);
    }
    return backs;
  };
  const opacity = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  // A parte da caixa do elemento que aparece de verdade: o que passa de um elemento em volta com
  // overflow hidden ou clip não se vê (a faixa que corre na landing tem texto entrando e saindo
  // pelas pontas). Vazia (null): o elemento inteiro está cortado.
  const visibleBox = (el) => {
    let { left, top, right, bottom } = el.getBoundingClientRect();
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const hx = cs.overflowX === "hidden" || cs.overflowX === "clip";
      const hy = cs.overflowY === "hidden" || cs.overflowY === "clip";
      if (!hx && !hy) continue;
      const r = n.getBoundingClientRect();
      if (hx) { left = Math.max(left, r.left); right = Math.min(right, r.right); }
      if (hy) { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
    }
    return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
  };
  const shown = (el) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility === "visible" && box.width > 1 && box.height > 1 && !el.closest("[hidden]") && opacity(el) >= 0.05 && visibleBox(el) !== null;
  };

  // Modo "foco": descreve o controle que acabou de receber o foco pelo teclado.
  if (mode === "focus") {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    window.__a11yFocused = el; // o teste confere depois se a tela o trocou por outro (isConnected)
    // Identidade do controle, não texto nem posição: vários controles iguais (a lista de "levers") ficam no
    // mesmo lugar da tela depois da rolagem, e a chave "caminho + texto + posição" os confundia, encerrando a
    // caminhada no meio da tela, sem avisar, conforme o pixel do dia.
    const repeated = el.__a11yStop !== undefined;
    if (!repeated) el.__a11yStop = (window.__a11yStops = (window.__a11yStops || 0) + 1);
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
      repeated, order: el.__a11yStop,
    };
  }

  // O conteúdo de um <details> fechado não aparece; abre todos durante a medição, para o texto de
  // dentro também ser conferido, e fecha de volta no fim (ninguém escuta o evento toggle).
  const measure = () => {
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
  };
  const opened = [...document.querySelectorAll("details:not([open])")];
  for (const details of opened) details.open = true;
  try {
    return measure();
  } finally {
    for (const details of opened) details.open = false;
  }
}

// problemsOf transforma o resultado de audit() em frases (lista vazia = tudo certo).
export const problemsOf = (r) => [
  ...r.contrast.map((c) => `contraste ${c.ratio}:1 (mínimo ${c.need}) em ${c.where}: «${c.text}»`),
  ...r.aria.map((a) => `ARIA em ${a.where}: ${a.problem}`),
  ...r.names.map((n) => `${n.problem}: ${n.where}`),
  ...(r.scroll > 0 ? [`rola ${r.scroll}px para o lado`] : []),
];
