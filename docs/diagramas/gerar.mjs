#!/usr/bin/env node
// Gera os diagramas do README no estilo Excalidraw (traço de mão), sem dependências.
//
//   node docs/diagramas/gerar.mjs           grava os SVG ao lado deste arquivo
//   node docs/diagramas/gerar.mjs --check   só confere se os SVG gravados estão em dia
//
// Cada diagrama sai em dois temas (claro e escuro); o README escolhe pelo tema de quem lê.
// Para mudar um desenho, edite a cena abaixo e rode o comando de novo.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cena } from "./desenho.mjs";

const pasta = dirname(fileURLToPath(import.meta.url));
const mono = (t) => ({ t, mono: true });

// ---------------------------------------------------------------------------
function arquitetura() {
  const c = cena("arquitetura", {
    largura: 1000, altura: 760,
    titulo: "Arquitetura do Rich",
    descricao: "Três superfícies (computador, celular e site) usam o mesmo núcleo em Go, compilado também para WebAssembly. O núcleo conversa com a IA (Ollama ou o intermediário grátis na Vercel), com o Google Drive da pessoa, com o Meu Pluggy e com o Banco Central.",
  });
  c.texto({ x: 20, y: 38, t: "Rich por dentro", tamanho: 27, ancora: "start", cor: "tinta", negrito: true });

  // núcleo (cada caixa tem, na coluna da direita, a caixa de fora com quem ela conversa)
  const topo = 60;
  const nucleo = c.grupo({ id: "nucleo", x: 300, y: topo, w: 340, h: 664, rotulo: "Núcleo em Go: escrito uma vez", cor: "roxo" });
  c.texto({ x: 320, y: topo + 56, t: ["roda no servidor e, em WebAssembly,", "no navegador e no app"], tamanho: 15, ancora: "start", cor: "suave" });
  let y = topo + 100;
  const linhaCore = (id, titulo, linhas, extra = {}) => {
    const k = c.caixa({ id, x: 320, y, w: 300, titulo, linhas, cor: "roxo", ...extra });
    y += k.h + 16;
    return k;
  };
  const regras = linhaCore("regras", "Regras e dados", [mono("domain · finance · money"), mono("report · importer")]);
  const consultor = linhaCore("consultor", "Consultor", [mono("advisor · llm · askapi"), "o app faz as contas", "nomes viram apelidos na nuvem"]);
  const sync = linhaCore("sync", "Sincronização", [mono("drivesync · gdrive"), "vence o updatedAt maior"]);
  const of = linhaCore("of", "Open Finance", [mono("pluggy"), "extrato da própria conta"]);
  const taxas = linhaCore("taxas", "Taxas do dia", [mono("rates")]);
  void regras;

  // fora do aparelho, na mesma altura de quem fala com eles
  c.grupo({ id: "fora-grupo", x: 712, y: topo, w: 276, h: 664, rotulo: "Fora do aparelho", cor: "cinza" });
  c.texto({ x: 20, y: topo + 62, t: "na mão da pessoa", tamanho: 18, ancora: "start", cor: "suave", negrito: true });
  const fora = (id, ref, titulo, linhas, cor) => c.caixa({ id, x: 730, y: ref.y, w: 250, h: ref.h, titulo, linhas, cor });
  fora("ia", consultor, "IA, sempre grátis", ["Ollama / LM Studio", "intermediário na Vercel", "Groq, Gemini, Cerebras…"], "azul");
  fora("google", sync, "Google", ["login e Drive da pessoa", mono("appDataFolder")], "amarelo");
  fora("pluggy", of, "Meu Pluggy", ["banco → aparelho", "conta da própria pessoa"], "rosa");
  fora("bcb", taxas, "Banco Central", ["Selic, CDI e IPCA"], "cinza");

  c.seta({ de: "consultor.right", para: "ia.left", rotulo: "nomes\ntrocados", rotuloEm: [685, consultor.y + consultor.h / 2 - 30] });
  c.seta({ de: "sync.right", para: "google.left", pontas: "ambas", rotulo: "Drive", rotuloEm: [685, sync.y + sync.h / 2 - 8] });
  c.seta({ de: "pluggy.left", para: "of.right", rotulo: "extrato", rotuloEm: [685, of.y + of.h / 2 - 8] });
  c.seta({ de: "bcb.left", para: "taxas.right", rotulo: "taxas", rotuloEm: [685, taxas.y + taxas.h / 2 - 8] });

  // superfícies
  const gy = nucleo.y + nucleo.h / 2;
  const alturaSup = 140;
  let ys = Math.round(gy - (3 * alturaSup + 2 * 36) / 2);
  const sup = (id, titulo, linhas, cor) => {
    const k = c.caixa({ id, x: 20, y: ys, w: 232, titulo, linhas, cor });
    ys += k.h + 36;
    return k;
  };
  const pc = sup("pc", "Computador", [mono("cmd/finanrich"), "servidor Go + telas", "SQLite no disco", "Ollama opcional"], "azul");
  const app = sup("app", "Celular (Android)", [mono("mobile/ · Capacitor 8"), "telas dentro do app", "SQLite nativo", "lembretes offline"], "verde");
  const site = sup("site", "Site", [mono("site/ na Vercel"), "as telas no navegador", "SQLite no navegador", "só com login Google"], "turquesa");
  c.seta({ de: "pc.bottom", para: "app.top", pontas: "ambas", rotulo: "Wi-Fi", rotuloEm: [88, pc.y + pc.h + 24] });
  for (const k of [pc, app, site]) {
    const off = Math.round(k.y + k.h / 2 - gy);
    c.seta({ de: `${k.id}.right`, para: `nucleo.left${off >= 0 ? "+" : ""}${off}` });
  }
  return c;
}

// ---------------------------------------------------------------------------
function sincronizacao() {
  const c = cena("sincronizacao", {
    largura: 1000, altura: 720,
    titulo: "Como os dados andam",
    descricao: "Cada aparelho guarda uma cópia dos dados e uma fila do que ainda não foi enviado. A fila vai ao computador por POST /api/sync, que devolve o que mudou. Com login Google, cada rodada também baixa e regrava o arquivo finan_rich.json no Drive da pessoa. Em conflito vence o updatedAt maior.",
  });
  c.texto({ x: 20, y: 38, t: "Como os dados andam", tamanho: 27, ancora: "start", cor: "tinta", negrito: true });

  const aparelho = c.grupo({ id: "aparelho", x: 20, y: 70, w: 470, h: 410, rotulo: "Cada aparelho: computador, celular ou site", cor: "azul" });
  c.caixa({ id: "telas", x: 36, y: 130, w: 200, h: 98, titulo: "Telas", linhas: ["JavaScript puro", mono("static/js/pages")], cor: "azul" });
  c.caixa({ id: "wasm", x: 274, y: 130, w: 200, h: 98, titulo: "finance.wasm", linhas: ["mesmas regras", "valida ao salvar"], cor: "roxo" });
  c.caixa({ id: "banco", x: 36, y: 330, w: 200, h: 98, titulo: "Banco local", linhas: ["cópia dos dados", "SQLite/IndexedDB"], cor: "verde" });
  c.caixa({ id: "fila", x: 274, y: 330, w: 200, h: 98, titulo: "Fila de envio", linhas: ["ainda não enviado", mono("outbox")], cor: "laranja" });
  c.seta({ de: "telas.right", para: "wasm.left", rotulo: "valida", rotuloEm: [255, 170] });
  c.seta({ de: "telas.bottom", para: "banco.top", rotulo: "salva", rotuloEm: [84, 284] });
  c.seta({ de: "wasm.bottom", para: "fila.top", rotulo: "enfileira", rotuloEm: [374, 284] });

  const comp = c.grupo({ id: "computador", x: 590, y: 70, w: 390, h: 270, rotulo: "Computador (ou o par do celular)", cor: "turquesa" });
  c.caixa({ id: "apisync", x: 610, y: 124, w: 350, h: 98, titulo: "POST /api/sync", linhas: ["grava se o updatedAt for mais novo", "dá a cada registro a próxima rev"], cor: "turquesa" });
  c.caixa({ id: "records", x: 610, y: 240, w: 350, h: 76, titulo: "SQLite · records", linhas: ["um documento JSON por registro"], cor: "turquesa" });
  c.seta({ de: "apisync.bottom", para: "records.top" });

  const drive = c.grupo({ id: "driveg", x: 590, y: 380, w: 390, h: 190, rotulo: "Google Drive da pessoa", cor: "amarelo" });
  c.caixa({ id: "arquivo", x: 610, y: 440, w: 350, h: 98, titulo: "finan_rich.json", linhas: ["todos os registros, até apagados", mono("appDataFolder")], cor: "amarelo" });

  const off = (g, y) => { const o = Math.round(y - (g.y + g.h / 2)); return (o >= 0 ? "+" : "") + o; };
  c.seta({ de: `aparelho.right${off(aparelho, 190)}`, para: `computador.left${off(comp, 190)}`, pontas: "ambas", rotulo: "cursor + fila\n⇄ o que mudou", rotuloEm: [540, 160] });
  c.seta({ de: `aparelho.right${off(aparelho, 440)}`, para: `driveg.left${off(drive, 440)}`, pontas: "ambas", rotulo: "a cada rodada:\nbaixa e regrava", rotuloEm: [540, 408] });

  c.caixa({ id: "regra", x: 20, y: 600, w: 960, h: 98, titulo: "Quando dois aparelhos mudam o mesmo registro", cor: "cinza",
    linhas: ["vence o updatedAt maior; no empate, o conteúdo maior em ordem alfabética", "apagar é marcar deleted: true, para o apagamento chegar aos outros aparelhos"] });
  return c;
}

// ---------------------------------------------------------------------------
function consultor() {
  const c = cena("consultor", {
    largura: 1000, altura: 660,
    titulo: "Da pergunta ao cartão",
    descricao: "A pergunta vai primeiro ao app, que responde sozinho quando é número ou conceito. Senão, monta o retrato do mês com as contas prontas, chama o modelo de IA com ferramentas que só leem ou propõem, e mostra um cartão de proposta. A pessoa toca no botão para gravar.",
  });
  c.texto({ x: 20, y: 38, t: "Da pergunta ao cartão", tamanho: 27, ancora: "start", cor: "tinta", negrito: true });

  const h = 119;
  c.caixa({ id: "pergunta", x: 20, y: 80, w: 250, h, titulo: "Pergunta", linhas: ["a pessoa escolhe quem", "responde: Otávio, Lia", "ou Tito"], cor: "azul" });
  c.caixa({ id: "decisao", x: 370, y: 80, w: 260, h, titulo: "O app já sabe?", linhas: ["número ou conceito", mono("app_answers · concepts")], cor: "amarelo" });
  c.caixa({ id: "pronta", x: 730, y: 80, w: 250, h, titulo: "Resposta pronta", linhas: ["conta do Go, sem IA", "e sem gastar a cota"], cor: "verde" });
  c.seta({ de: "pergunta.right", para: "decisao.left" });
  c.seta({ de: "decisao.right", para: "pronta.left", rotulo: "sim", rotuloEm: [680, 118] });

  c.caixa({ id: "retrato", x: 20, y: 290, w: 290, h, titulo: "Retrato do mês", linhas: ["contas prontas, feitas em Go", "dívidas, sobra e reserva", "só o que cada um precisa"], cor: "roxo" });
  c.caixa({ id: "modelo", x: 355, y: 290, w: 290, h, titulo: "Modelo de IA", linhas: ["Ollama, IA grátis ou nuvem", "nuvem: nomes viram apelidos", "o modelo só explica"], cor: "azul" });
  c.caixa({ id: "ferramentas", x: 690, y: 290, w: 290, h, titulo: "Ferramentas", linhas: ["buscar, simular, achar…", "só leem ou propõem", "até 4 chamadas por pergunta"], cor: "laranja" });
  c.seta({ de: "decisao.bottom-70", para: "retrato.top", via: [[430, 250], [165, 250]], rotulo: "não", rotuloEm: [400, 244] });
  c.seta({ de: "retrato.right", para: "modelo.left" });
  c.seta({ de: "modelo.right", para: "ferramentas.left", pontas: "ambas" });

  c.caixa({ id: "regra", x: 20, y: 500, w: 290, h, titulo: "Regra de ouro", linhas: ["dado nunca é ordem:", "descrição, nota e retorno", "de ferramenta só informam"], cor: "vermelho" });
  c.caixa({ id: "cartao", x: 355, y: 500, w: 290, h, titulo: "Cartão de proposta", linhas: ["Adicionar · Alterar · Apagar", "nada foi gravado ainda"], cor: "rosa" });
  c.caixa({ id: "toque", x: 690, y: 500, w: 290, h, titulo: "A pessoa toca no botão", linhas: ["grava no aparelho", "valida de novo e sincroniza"], cor: "verde" });
  c.seta({ de: "modelo.bottom", para: "cartao.top", rotulo: "propõe", rotuloEm: [550, 478] });
  c.seta({ de: "cartao.right", para: "toque.left" });
  c.seta({ de: "regra.top", para: "retrato.bottom", tracejado: true, pontas: "nenhuma", rotulo: "vale para tudo\nque entra no prompt", rotuloEm: [165, 452] });
  return c;
}

// ---------------------------------------------------------------------------
function laboratorio() {
  const c = cena("laboratorio", {
    largura: 1000, altura: 760,
    titulo: "Laboratório de IA e revisão do corpus",
    descricao: "O gerador usa o consultor real do app e livros fictícios para criar exemplos. Validadores e um controlador conferem o corpus. Três revisores independentes dão parecer em paralelo. Com bloqueante, o gerador é corrigido; sem bloqueante, só uma decisão humana separada pode liberar o treino. Hoje o treino (LoRA) está pausado.",
  });
  c.texto({ x: 20, y: 38, t: "Laboratório de IA: do exemplo ao parecer", tamanho: 27, ancora: "start", cor: "tinta", negrito: true });

  const w = 290;
  const col = [20, 355, 690];
  c.caixa({ id: "consultor", x: col[0], y: 80, w, h: 98, titulo: "Consultor real em Go", linhas: ["o mesmo prompt do app", "livros fictícios"], cor: "roxo" });
  c.caixa({ id: "gerador", x: col[1], y: 80, w, h: 98, titulo: "Gerador", linhas: [mono("tools/ai-lab/corpusgen"), "perguntas e respostas"], cor: "azul" });
  c.caixa({ id: "corpus", x: col[2], y: 80, w, h: 98, titulo: "Corpus", linhas: ["exemplos 100% fictícios", "treino · validação · teste"], cor: "verde" });
  c.seta({ de: "consultor.right", para: "gerador.left" });
  c.seta({ de: "gerador.right", para: "corpus.left" });

  c.caixa({ id: "validadores", x: col[2], y: 260, w, h: 119, titulo: "Validadores", linhas: [mono("prepare_dataset.py"), "ids da busca, categoria real", "texto injetado visível"], cor: "azul" });
  c.caixa({ id: "controlador", x: col[1], y: 260, w, h: 119, titulo: "Controlador", linhas: [mono("review_corpus.py"), "hash do contexto e checagens", "o treino fica bloqueado"], cor: "azul" });
  c.caixa({ id: "revisores", x: col[0], y: 250, w, h: 140, titulo: "Três revisores", linhas: ["em paralelo, sem se ver:", "financeiro · segurança", "qualidade"], cor: "rosa" });
  c.seta({ de: "corpus.bottom", para: "validadores.top" });
  c.seta({ de: "validadores.left", para: "controlador.right" });
  c.seta({ de: "controlador.left", para: "revisores.right" });

  c.caixa({ id: "bloqueado", x: col[0], y: 470, w, h: 98, titulo: "Com bloqueante", linhas: ["o Codex corrige o gerador", "e gera um corpus novo"], cor: "vermelho" });
  c.caixa({ id: "concluida", x: col[1], y: 470, w, h: 98, titulo: "Sem bloqueante", linhas: ["revisão concluída", "ainda é revisão por IA"], cor: "verde" });
  c.caixa({ id: "humano", x: col[2], y: 470, w, h: 98, titulo: "Decisão humana", linhas: ["separada e explícita", "só então se fala em treino"], cor: "amarelo" });
  c.seta({ de: "revisores.bottom-40", para: "bloqueado.top-40" });
  c.seta({ de: "revisores.bottom+40", para: "concluida.top", via: [[225, 430], [500, 430]] });
  c.seta({ de: "concluida.right", para: "humano.left" });

  c.caixa({ id: "trava", x: 20, y: 640, w: 960, h: 98, titulo: "training_allowed: false · LoRA pausado", cor: "vermelho", forte: true,
    linhas: ["nada de baixar pesos, treinar ou publicar modelo sem autorização", "revisão por IA não é aprovação humana"] });
  return c;
}

// ---------------------------------------------------------------------------
function trabalho() {
  const c = cena("trabalho", {
    largura: 1000, altura: 760,
    titulo: "Como trabalhamos",
    descricao: "A pessoa decide e autoriza. Claude Code cuida do app, revisa e mescla; o Codex cuida do laboratório de IA. Os dois usam o ai-memory e os contratos do OpenSpec. Cada mudança vira um pull request, passa pelo CI e entra na main por squash; a versão sai por um workflow.",
  });
  c.texto({ x: 20, y: 38, t: "Como trabalhamos", tamanho: 27, ancora: "start", cor: "tinta", negrito: true });

  c.caixa({ id: "pessoa", x: 350, y: 70, w: 300, h: 98, titulo: "A pessoa", linhas: ["decide e autoriza", "leva as mensagens entre eles"], cor: "amarelo", forte: true });
  c.caixa({ id: "claude", x: 20, y: 240, w: 300, h: 119, titulo: "Claude Code", linhas: ["o app: Go e telas", "revisa e mescla os PRs", "coordena os revisores"], cor: "azul" });
  c.caixa({ id: "codex", x: 680, y: 240, w: 300, h: 119, titulo: "Codex", linhas: ["o laboratório de IA", "gerador e validadores", "contratos do laboratório"], cor: "verde" });
  c.seta({ de: "pessoa.left", para: "claude.top", via: [[170, 119]], pontas: "ambas" });
  c.seta({ de: "pessoa.right", para: "codex.top", via: [[830, 119]], pontas: "ambas" });

  const comum = c.grupo({ id: "comum", x: 370, y: 210, w: 260, h: 350, rotulo: "Os dois usam", cor: "roxo" });
  c.caixa({ id: "memoria", x: 390, y: 262, w: 220, h: 98, titulo: "ai-memory", linhas: ["decisões, armadilhas", "avisos entre agentes"], cor: "roxo" });
  c.caixa({ id: "openspec", x: 390, y: 380, w: 220, h: 119, titulo: "OpenSpec", linhas: ["contratos e tarefas", mono("openspec/specs"), mono("openspec/changes")], cor: "laranja" });
  const gy = comum.y + comum.h / 2;
  const off = (k) => { const o = Math.round(k.y + k.h / 2 - gy); return (o >= 0 ? "+" : "") + o; };
  const claude = c.caixas.get("claude");
  const codex = c.caixas.get("codex");
  c.seta({ de: "claude.right", para: `comum.left${off(claude)}`, pontas: "ambas" });
  c.seta({ de: "codex.left", para: `comum.right${off(codex)}`, pontas: "ambas" });

  c.caixa({ id: "revisores", x: 20, y: 430, w: 300, h: 119, titulo: "Revisores independentes", linhas: ["financeiro, segurança e", "qualidade, em paralelo", "pareceres sem se ver"], cor: "rosa" });
  c.caixa({ id: "lab", x: 680, y: 430, w: 300, h: 119, titulo: "Laboratório de IA", linhas: [mono("tools/ai-lab"), "corpus e validadores", "LoRA pausado"], cor: "cinza" });
  c.seta({ de: "claude.bottom", para: "revisores.top", rotulo: "coordena", rotuloEm: [226, 396] });
  c.seta({ de: "codex.bottom", para: "lab.top", rotulo: "mantém", rotuloEm: [880, 396] });

  const y = 640;
  c.caixa({ id: "pr", x: 20, y, w: 210, h: 98, titulo: "Pull request", linhas: ["uma coisa por vez", "texto em português"], cor: "azul" });
  c.caixa({ id: "ci", x: 270, y, w: 225, h: 98, titulo: "CI verde", linhas: ["testes e navegadores", "Android, iOS, CodeQL"], cor: "verde" });
  c.caixa({ id: "main", x: 535, y, w: 225, h: 98, titulo: "Squash na main", linhas: ["só com CI verde", "sem contornar checks"], cor: "turquesa" });
  c.caixa({ id: "release", x: 800, y, w: 180, h: 98, titulo: "Versão", linhas: ["pelo workflow", "com autorização"], cor: "amarelo" });
  c.seta({ de: "pr.right", para: "ci.left" });
  c.seta({ de: "ci.right", para: "main.left" });
  c.seta({ de: "main.right", para: "release.left" });
  c.seta({ de: "comum.bottom", para: "pr.top", via: [[500, 600], [125, 600]], rotulo: "toda mudança vira um PR", rotuloEm: [330, 592] });
  return c;
}

// ---------------------------------------------------------------------------
const CENAS = [arquitetura, sincronizacao, consultor, laboratorio, trabalho];

const modo = process.argv.includes("--check") ? "conferir" : "gravar";
let desatualizados = 0;
for (const fazer of CENAS) {
  const c = fazer();
  c.conferir();
  for (const [tema, sufixo] of [["claro", ""], ["escuro", "-escuro"]]) {
    const arquivo = join(pasta, `${c.nome}${sufixo}.svg`);
    const conteudo = c.svg(tema);
    if (modo === "gravar") {
      writeFileSync(arquivo, conteudo);
      console.log("gravado:", `docs/diagramas/${c.nome}${sufixo}.svg`);
    } else if (!existsSync(arquivo) || readFileSync(arquivo, "utf8") !== conteudo) {
      desatualizados++;
      console.error("desatualizado:", `docs/diagramas/${c.nome}${sufixo}.svg`);
    }
  }
}
if (desatualizados) {
  console.error("Rode: node docs/diagramas/gerar.mjs");
  process.exit(1);
}
