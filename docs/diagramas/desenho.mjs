// Traço de mão no estilo do Excalidraw, sem dependências: caixas, grupos, setas e
// textos viram SVG. A aleatoriedade é fixa (a semente vem do nome de cada peça), então
// gerar de novo dá os mesmos arquivos e o git só mostra o que mudou de verdade.

const FONTE = `"Excalifont","Virgil","Segoe Print","Bradley Hand","Chalkboard SE","Marker Felt","Comic Neue","Comic Sans MS","Ink Free",cursive`;
const MONO = `ui-monospace,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace`;

// Cores do Excalidraw (traço forte, fundo suave). `s` é o traço e `f` o preenchimento.
export const TEMAS = {
  claro: {
    papel: "#fffdf8", tinta: "#1e1e1e", suave: "#495057",
    cores: {
      azul: { s: "#1971c2", f: "#d0ebff" }, verde: { s: "#2f9e44", f: "#d3f9d8" },
      amarelo: { s: "#c77700", f: "#fff3bf" }, vermelho: { s: "#e03131", f: "#ffe3e3" },
      roxo: { s: "#6741d9", f: "#e5dbff" }, laranja: { s: "#e8590c", f: "#ffe8cc" },
      turquesa: { s: "#0c8599", f: "#c5f6fa" }, cinza: { s: "#495057", f: "#f1f3f5" },
      rosa: { s: "#c2255c", f: "#ffdeeb" },
    },
  },
  escuro: {
    papel: "#17181c", tinta: "#f1f3f5", suave: "#adb5bd",
    cores: {
      azul: { s: "#74c0fc", f: "#17324a" }, verde: { s: "#69db7c", f: "#173a22" },
      amarelo: { s: "#ffd43b", f: "#3d3410" }, vermelho: { s: "#ff8787", f: "#4a1d1d" },
      roxo: { s: "#b197fc", f: "#2b2250" }, laranja: { s: "#ffa94d", f: "#46280f" },
      turquesa: { s: "#66d9e8", f: "#12383f" }, cinza: { s: "#adb5bd", f: "#25272c" },
      rosa: { s: "#faa2c1", f: "#451a2b" },
    },
  },
};

const n2 = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function semente(texto) {
  let h = 2166136261;
  for (const c of texto) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function sorteio(texto) {
  let a = semente(texto);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Largura estimada do texto. Fontes de letra manuscrita variam de um aparelho para o
// outro; por isso a conta é folgada e as caixas nunca ficam justas.
const FATOR = 0.58;
export function larguraTexto(texto, tamanho, mono = false) {
  return texto.length * tamanho * (mono ? 0.62 : FATOR);
}

// ---------- contornos ----------

// Pontos ao longo do contorno de um retângulo de cantos redondos, de uns 14 px em 14 px.
function contorno(x, y, w, h, raio) {
  const r = Math.max(0, Math.min(raio, w / 2 - 1, h / 2 - 1));
  const pts = [];
  const lado = (x1, y1, x2, y2) => {
    const passos = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 14));
    for (let i = 0; i < passos; i++) pts.push([x1 + ((x2 - x1) * i) / passos, y1 + ((y2 - y1) * i) / passos]);
  };
  const canto = (cx, cy, a0) => {
    for (let k = 0; k <= 4; k++) {
      const a = a0 + (k * Math.PI) / 8;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  lado(x + r, y, x + w - r, y);
  canto(x + w - r, y + r, -Math.PI / 2);
  lado(x + w, y + r, x + w, y + h - r);
  canto(x + w - r, y + h - r, 0);
  lado(x + w - r, y + h, x + r, y + h);
  canto(x + r, y + h - r, Math.PI / 2);
  lado(x, y + h - r, x, y + r);
  canto(x + r, y + r, Math.PI);
  return pts;
}

function tremer(pts, amp, rnd) {
  return pts.map(([px, py]) => [px + (rnd() * 2 - 1) * amp, py + (rnd() * 2 - 1) * amp]);
}

function curvaFechada(pts, deslocar = 0) {
  const n = pts.length;
  const p = (i) => pts[(i + deslocar + n * 4) % n];
  let d = `M${n2(p(0)[0])} ${n2(p(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    d += `C${n2(b[0] + (c[0] - a[0]) / 6)} ${n2(b[1] + (c[1] - a[1]) / 6)} ${n2(c[0] - (e[0] - b[0]) / 6)} ${n2(c[1] - (e[1] - b[1]) / 6)} ${n2(c[0])} ${n2(c[1])}`;
  }
  return d + "Z";
}

function curvaAberta(pts) {
  const n = pts.length;
  const p = (i) => pts[Math.max(0, Math.min(n - 1, i))];
  let d = `M${n2(p(0)[0])} ${n2(p(0)[1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, e] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    d += `C${n2(b[0] + (c[0] - a[0]) / 6)} ${n2(b[1] + (c[1] - a[1]) / 6)} ${n2(c[0] - (e[0] - b[0]) / 6)} ${n2(c[1] - (e[1] - b[1]) / 6)} ${n2(c[0])} ${n2(c[1])}`;
  }
  return d;
}

// Linha de uma peça só (seta), com uma barriga leve, como se fosse feita à mão.
function pontosDaLinha(pontos, raioCurva, rnd) {
  // cantos arredondados nos pontos do meio
  const seg = [];
  const passo = 12;
  const amostra = (a, b) => {
    const comp = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.round(comp / passo));
    for (let i = 0; i < k; i++) seg.push([a[0] + ((b[0] - a[0]) * i) / k, a[1] + ((b[1] - a[1]) * i) / k]);
  };
  let ant = pontos[0];
  for (let i = 1; i < pontos.length; i++) {
    const atual = pontos[i];
    if (i < pontos.length - 1) {
      const prox = pontos[i + 1];
      const d1 = Math.hypot(atual[0] - ant[0], atual[1] - ant[1]);
      const d2 = Math.hypot(prox[0] - atual[0], prox[1] - atual[1]);
      const r = Math.min(raioCurva, d1 / 2, d2 / 2);
      const ini = [atual[0] - ((atual[0] - ant[0]) / d1) * r, atual[1] - ((atual[1] - ant[1]) / d1) * r];
      const fim = [atual[0] + ((prox[0] - atual[0]) / d2) * r, atual[1] + ((prox[1] - atual[1]) / d2) * r];
      amostra(ant, ini);
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        seg.push([(1 - t) * (1 - t) * ini[0] + 2 * (1 - t) * t * atual[0] + t * t * fim[0], (1 - t) * (1 - t) * ini[1] + 2 * (1 - t) * t * atual[1] + t * t * fim[1]]);
      }
      ant = fim;
    } else {
      amostra(ant, atual);
      seg.push(atual);
    }
  }
  // barriga: desloca o miolo na perpendicular da linha toda
  const [a, b] = [pontos[0], pontos[pontos.length - 1]];
  const comp = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / comp;
  const ny = (b[0] - a[0]) / comp;
  const barriga = (rnd() * 2 - 1) * Math.min(4, comp * 0.012);
  const total = seg.length - 1 || 1;
  return seg.map(([px, py], i) => {
    const s = Math.sin((Math.PI * i) / total) * barriga;
    const tremor = i === 0 || i === total ? 0 : 0.7;
    return [px + nx * s + (rnd() * 2 - 1) * tremor, py + ny * s + (rnd() * 2 - 1) * tremor];
  });
}

// ---------- cena ----------

export function cena(nome, { largura, altura, titulo, descricao }) {
  const pecas = [];
  const caixas = new Map();
  let contador = 0;
  const chave = (id) => `${nome}:${id ?? `p${contador++}`}`;

  const api = {
    nome, largura, altura, titulo, descricao, pecas, caixas,

    grupo({ id, x, y, w, h, rotulo, cor = "cinza", tracejado = true, raio = 18, tamanho = 19 }) {
      const caixa = { id, x, y, w, h, grupo: true };
      if (id) caixas.set(id, caixa);
      pecas.push({ tipo: "grupo", chave: chave(id), x, y, w, h, rotulo, cor, tracejado, raio, tamanho });
      return caixa;
    },

    caixa({ id, x, y, w, h, titulo: t, linhas = [], cor = "azul", raio = 14, tamTitulo = 20, tamLinha = 16, forte = false }) {
      const linhasTxt = linhas.map((l) => (typeof l === "string" ? { t: l, mono: l.startsWith("`") && l.endsWith("`") } : l))
        .map((l) => ({ ...l, t: l.mono ? l.t.replace(/^`|`$/g, "") : l.t }));
      const folga = 30;
      let larguraNecessaria = t ? larguraTexto(t, tamTitulo) + folga : 0;
      for (const l of linhasTxt) larguraNecessaria = Math.max(larguraNecessaria, larguraTexto(l.t, l.mono ? tamLinha - 1.5 : tamLinha, l.mono) + folga);
      const altNecessaria = 18 + (t ? tamTitulo * 1.25 : 0) + linhasTxt.length * tamLinha * 1.32 + 12;
      const largFinal = w ?? Math.ceil(larguraNecessaria);
      const altFinal = h ?? Math.ceil(altNecessaria);
      if (w && larguraNecessaria > w + 0.5) throw new Error(`[${nome}] "${id ?? t}": texto precisa de ~${Math.ceil(larguraNecessaria)}px e a caixa tem ${w}px`);
      if (h && altNecessaria > h + 0.5) throw new Error(`[${nome}] "${id ?? t}": texto precisa de ~${Math.ceil(altNecessaria)}px de altura e a caixa tem ${h}px`);
      const caixa = { id, x, y, w: largFinal, h: altFinal };
      if (id) caixas.set(id, caixa);
      pecas.push({ tipo: "caixa", chave: chave(id), x, y, w: largFinal, h: altFinal, titulo: t, linhas: linhasTxt, cor, raio, tamTitulo, tamLinha, forte });
      return caixa;
    },

    texto({ x, y, t, tamanho = 17, ancora = "middle", cor = "suave", mono = false, rotacao = 0, negrito = false }) {
      const linhas = Array.isArray(t) ? t : [t];
      pecas.push({ tipo: "texto", chave: chave(), x, y, linhas, tamanho, ancora, cor, mono, rotacao, negrito });
    },

    // `de` e `para` são "id.lado" ou "id.lado+deslocamento" (lado: top, bottom, left, right).
    seta({ id, de, para, via = [], rotulo, rotuloEm, tracejado = false, pontas = "fim", cor = "tinta", tamRotulo = 15.5 }) {
      pecas.push({ tipo: "seta", chave: chave(id), de, para, via, rotulo, rotuloEm, tracejado, pontas, cor, tamRotulo });
    },

    linha({ id, pontos, tracejado = true, cor = "suave" }) {
      pecas.push({ tipo: "linha", chave: chave(id), pontos, tracejado, cor });
    },

    ponto(ref) {
      const m = /^([\w-]+)\.(top|bottom|left|right)(?:([+-]\d+(?:\.\d+)?))?$/.exec(ref);
      if (!m) throw new Error(`[${nome}] ponto inválido: ${ref}`);
      const c = caixas.get(m[1]);
      if (!c) throw new Error(`[${nome}] caixa inexistente: ${m[1]}`);
      const off = Number(m[3] ?? 0);
      switch (m[2]) {
        case "top": return [c.x + c.w / 2 + off, c.y];
        case "bottom": return [c.x + c.w / 2 + off, c.y + c.h];
        case "left": return [c.x, c.y + c.h / 2 + off];
        default: return [c.x + c.w, c.y + c.h / 2 + off];
      }
    },

    conferir() {
      const erros = [];
      const lista = [...caixas.values()];
      for (const c of lista) {
        if (c.x < 4 || c.y < 4 || c.x + c.w > largura - 4 || c.y + c.h > altura - 4) erros.push(`"${c.id}" sai da tela`);
      }
      const folhas = lista.filter((c) => !c.grupo);
      for (let i = 0; i < folhas.length; i++) {
        for (let j = i + 1; j < folhas.length; j++) {
          const [a, b] = [folhas[i], folhas[j]];
          if (a.x < b.x + b.w + 6 && b.x < a.x + a.w + 6 && a.y < b.y + b.h + 6 && b.y < a.y + a.h + 6) erros.push(`"${a.id}" encosta em "${b.id}"`);
        }
      }
      for (const p of pecas) {
        if (p.tipo !== "seta") continue;
        for (const ref of [p.de, p.para]) {
          try { api.ponto(ref); } catch (e) { erros.push(e.message); }
        }
      }
      if (erros.length) throw new Error(`[${nome}] ${erros.join("; ")}`);
    },

    svg(tema) {
      const T = TEMAS[tema];
      const cor = (nomeCor) => T.cores[nomeCor] ?? { s: T[nomeCor] ?? nomeCor, f: T.papel };
      const partes = [];
      const textoSvg = (x, y, linhas, { tamanho, ancora = "middle", preenchimento, mono = false, negrito = false, halo = false, rotacao = 0 }) => {
        const fam = mono ? MONO : FONTE;
        const atrib = `font-family='${fam.replace(/'/g, "&apos;")}' font-size="${tamanho}" text-anchor="${ancora}" fill="${preenchimento}"${negrito ? ' font-weight="700"' : ""}${halo ? ` stroke="${T.papel}" stroke-width="6" stroke-linejoin="round" paint-order="stroke"` : ""}`;
        const giro = rotacao ? ` transform="rotate(${rotacao} ${x} ${y})"` : "";
        const tspans = linhas.map((l, i) => `<tspan x="${n2(x)}" dy="${i === 0 ? 0 : n2(tamanho * 1.3)}">${esc(l)}</tspan>`).join("");
        return `<text x="${n2(x)}" y="${n2(y)}" ${atrib}${giro}>${tspans}</text>`;
      };

      for (const p of pecas) {
        const rnd = sorteio(p.chave);
        if (p.tipo === "grupo") {
          const c = cor(p.cor);
          const base = contorno(p.x, p.y, p.w, p.h, p.raio);
          partes.push(`<path d="${curvaFechada(tremer(base, 1.2, rnd))}" fill="${c.f}" fill-opacity="${tema === "claro" ? 0.45 : 0.55}" stroke="none"/>`);
          const tr = p.tracejado ? ' stroke-dasharray="9 8"' : "";
          partes.push(`<path d="${curvaFechada(tremer(base, 1.3, rnd))}" fill="none" stroke="${c.s}" stroke-width="2"${tr} stroke-linecap="round" stroke-linejoin="round"/>`);
          if (p.rotulo) partes.push(textoSvg(p.x + 20, p.y + 30, [p.rotulo], { tamanho: p.tamanho, ancora: "start", preenchimento: c.s, negrito: true }));
        } else if (p.tipo === "caixa") {
          const c = cor(p.cor);
          const base = contorno(p.x, p.y, p.w, p.h, p.raio);
          partes.push(`<path d="${curvaFechada(tremer(base, 1.1, rnd))}" fill="${c.f}" stroke="none"/>`);
          const largura = p.forte ? 2.8 : 2;
          partes.push(`<path d="${curvaFechada(tremer(base, 1.2, rnd))}" fill="none" stroke="${c.s}" stroke-width="${largura}" stroke-linecap="round" stroke-linejoin="round"/>`);
          partes.push(`<path d="${curvaFechada(tremer(base, 1.2, rnd), 7)}" fill="none" stroke="${c.s}" stroke-width="${largura * 0.7}" stroke-opacity="0.55" stroke-linecap="round" stroke-linejoin="round"/>`);
          const cx = p.x + p.w / 2;
          let y = p.y + 14 + p.tamTitulo * 0.82;
          if (p.titulo) {
            partes.push(textoSvg(cx, y, [p.titulo], { tamanho: p.tamTitulo, preenchimento: T.tinta, negrito: true }));
            y += p.tamTitulo * 0.5;
          }
          for (const l of p.linhas) {
            y += p.tamLinha * 1.32;
            partes.push(textoSvg(cx, y, [l.t], { tamanho: l.mono ? p.tamLinha - 1.5 : p.tamLinha, preenchimento: l.mono ? c.s : T.suave, mono: l.mono }));
          }
        } else if (p.tipo === "texto") {
          partes.push(textoSvg(p.x, p.y, p.linhas, { tamanho: p.tamanho, ancora: p.ancora, preenchimento: cor(p.cor).s, mono: p.mono, rotacao: p.rotacao, negrito: p.negrito }));
        } else if (p.tipo === "linha") {
          const c = cor(p.cor);
          const pts = pontosDaLinha(p.pontos, 10, rnd);
          const tr = p.tracejado ? ' stroke-dasharray="8 8"' : "";
          partes.push(`<path d="${curvaAberta(pts)}" fill="none" stroke="${c.s}" stroke-width="2"${tr} stroke-linecap="round" stroke-linejoin="round"/>`);
        } else if (p.tipo === "seta") {
          const c = cor(p.cor);
          const pontos = [api.ponto(p.de), ...p.via, api.ponto(p.para)];
          const pts = pontosDaLinha(pontos, 14, rnd);
          const tr = p.tracejado ? ' stroke-dasharray="9 8"' : "";
          partes.push(`<path d="${curvaAberta(pts)}" fill="none" stroke="${c.s}" stroke-width="2.2"${tr} stroke-linecap="round" stroke-linejoin="round"/>`);
          const ponta = (pos, ref) => {
            const [tx, ty] = pos;
            const dx = tx - ref[0];
            const dy = ty - ref[1];
            const comp = Math.hypot(dx, dy) || 1;
            const ang = Math.atan2(dy, dx);
            const tam = 15;
            const abertura = 0.46;
            const lado = (s) => [tx - tam * Math.cos(ang + s * abertura) + (rnd() - 0.5) * 1.5, ty - tam * Math.sin(ang + s * abertura) + (rnd() - 0.5) * 1.5];
            const [a1, a2] = [lado(1), lado(-1)];
            void comp;
            return `<path d="M${n2(a1[0])} ${n2(a1[1])}L${n2(tx)} ${n2(ty)}L${n2(a2[0])} ${n2(a2[1])}" fill="none" stroke="${c.s}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
          };
          const ult = pts.length - 1;
          const antes = pts[Math.max(0, ult - 3)];
          if (p.pontas === "fim" || p.pontas === "ambas") partes.push(ponta(pts[ult], antes));
          if (p.pontas === "ambas") partes.push(ponta(pts[0], pts[Math.min(ult, 3)]));
          if (p.rotulo) {
            let [lx, ly] = p.rotuloEm ?? meio(pts);
            partes.push(textoSvg(lx, ly, p.rotulo.split("\n"), { tamanho: p.tamRotulo, preenchimento: c.s === T.tinta ? T.tinta : c.s, halo: true }));
          }
        }
      }

      return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largura} ${altura}" width="${largura}" height="${altura}" role="img" aria-labelledby="t d">`,
        `<title id="t">${esc(titulo)}</title>`,
        `<desc id="d">${esc(descricao)}</desc>`,
        `<rect width="${largura}" height="${altura}" rx="14" fill="${T.papel}"/>`,
        ...partes,
        `</svg>`,
        "",
      ].join("\n");
    },
  };
  return api;
}

function meio(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc + d >= total / 2) {
      const t = (total / 2 - acc) / (d || 1);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t - 6];
    }
    acc += d;
  }
  return pts[0];
}
