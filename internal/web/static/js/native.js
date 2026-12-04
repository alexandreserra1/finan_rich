// Recursos do celular no app (Capacitor): leitor de QR code e os lembretes do
// time (vencimentos, achados da semana, balanço das metas). No navegador, os lembretes não existem.
import { getMeta, setMeta } from "./db.js";
import { isApp, pairingLink } from "./device.js";
import { SERVER } from "./google.js";
import { cameraAvailable, scanQR } from "./qrscan.js";

const plugins = () => window.Capacitor?.Plugins || {};

export const canScan = cameraAvailable;

// O APK mais recente: a Release publica no Cloudflare Pages e o site aponta para lá
// (site/download.go). Abre no navegador do celular, que baixa e instala por cima.
export const APP_DOWNLOAD = `${SERVER}/baixar/android`;

// newVersion devolve o nome da versão nova do app Android, ou null (já está na última,
// fora do Android ou sem conexão). Compara o versionCode, que só cresce.
export async function newVersion() {
  if (!isApp || window.Capacitor?.getPlatform?.() !== "android" || !plugins().App) return null;
  try {
    const [info, res] = await Promise.all([plugins().App.getInfo(), fetch(`${SERVER}/baixar/versao`, { cache: "no-store" })]);
    const latest = res.ok ? await res.json() : null;
    return latest && Number(latest.versionCode) > Number(info.build) ? String(latest.versionName) : null;
  } catch {
    return null;
  }
}

// scanPairingQR abre a câmera e lê o QR code dos Ajustes do computador.
// Devolve { url, code }, null se a pessoa cancelar, ou lança erro se o QR
// não for o de pareamento.
export async function scanPairingQR() {
  const text = await scanQR("Aponte para o QR code em Ajustes → App do celular, no computador");
  if (text == null) return null;
  const found = parsePairingQR(text);
  if (!found) throw new Error("esse QR code não é o de pareamento da Rich");
  return found;
}

// O QR leva a http://computador:porta/parear?codigo=...; também aceitamos o
// link finanrich://parear?url=...&codigo=....
export function parsePairingQR(text) {
  if (!text) return null;
  const link = pairingLink(text);
  if (link) return link;
  try {
    const u = new URL(text);
    if (u.pathname === "/parear" && u.searchParams.get("codigo")) return { url: u.origin, code: u.searchParams.get("codigo") };
  } catch {}
  return null;
}

// ---- lembretes do time ----

const KINDS = ["debt-due", "team"]; // os nossos (os de vencimento antigos eram "debt-due")
const ours = async (notif) => (await notif.getPending()).notifications.filter((n) => KINDS.includes(n.extra?.kind));

// teamReminders monta os lembretes, todos às 9h e repetindo sozinhos (o
// próprio Android avisa, mesmo offline):
// - Otávio: cada dívida com vencimento e cada fatura de cartão, dois dias antes, todo mês;
// - Lia: toda segunda, os achados da semana (se há lançamentos);
// - no dia do salário: com dívida, Otávio leva ao plano do mês; sem dívida, Tito faz o balanço
//   das metas (se há metas).
// O texto é fixo: a conta de verdade aparece ao abrir (cartão "O que o time viu").
function teamReminders(ledger) {
  const live = (list) => list.filter((r) => !r.deleted);
  const out = live(ledger.debts).filter((d) => d.dueDay > 0 && d.balanceCents > 0).map((d, i) => ({
    id: 7100 + i,
    title: `Otávio: ${d.name} vence dia ${d.dueDay}`,
    body: "Abra a Rich para ver a parcela e o plano para quitar.",
    schedule: { on: { day: Math.max(1, d.dueDay - 2), hour: 9, minute: 0 }, allowWhileIdle: true },
    extra: { kind: "team", link: "/dividas" },
  }));
  live(ledger.accounts || []).filter((a) => a.kind === "cartao" && a.dueDay > 0).forEach((a, i) => out.push({
    id: 7200 + i,
    title: `Otávio: fatura ${a.name} vence dia ${a.dueDay}`,
    body: "Abra a Rich para ver quanto falta e se o saldo dá para pagar inteira.",
    schedule: { on: { day: Math.max(1, a.dueDay - 2), hour: 9, minute: 0 }, allowWhileIdle: true },
    extra: { kind: "team", link: "/contas" },
  }));
  if (live(ledger.transactions).length) {
    out.push({ id: 7300, title: "Lia: os achados da semana", body: "Veja para onde foi o dinheiro e onde dá para guardar.",
      schedule: { on: { weekday: 2, hour: 9, minute: 0 }, allowWhileIdle: true }, extra: { kind: "team", link: "/analise" } }); // weekday 2 = segunda
  }
  // No dia do salário vai um aviso só: com dívida em aberto, o plano do mês (que já fala da reserva);
  // sem dívida, o balanço das metas.
  const salary = live(ledger.recurring || []).find((r) => r.kind === "entrada" && r.day > 0 && !r.paused);
  const payday = (day, title, body, link) => out.push({ id: 7301, title, body,
    schedule: { on: { day: Math.min(day, 28), hour: 9, minute: 0 }, allowWhileIdle: true }, extra: { kind: "team", link } });
  if (salary && live(ledger.debts).some((d) => d.balanceCents > 0)) {
    payday(salary.day, "Otávio: dia do salário, veja o plano do mês", "Abra a Rich para ver quanto guardar e quanto pagar a mais antes de gastar.", "/dividas");
  } else if (live(ledger.goals).length) {
    payday(salary?.day || 1, "Tito: balanço das metas", "Veja quanto guardar este mês para chegar no prazo de cada meta.", "/metas");
  }
  return out;
}

// scheduleReminders reagenda os lembretes do time quando o que eles dizem muda. Não precisam
// de hora exata (às 9h, alguns minutos depois serve): com alarme exato, o plugin abre no
// Android 12+ a tela de sistema "Alarmes e lembretes" sem explicação (emulador, 23/11/2026).
export async function scheduleReminders(ledger) {
  const notif = plugins().LocalNotifications;
  if (!isApp || !notif) return;
  if ((await getMeta("reminders", "on")) !== "on") return;
  const list = teamReminders(ledger).map((n) => ({ ...n, isExactNotification: false }));
  const signature = JSON.stringify(list.map((n) => [n.id, n.title, n.schedule.on]));
  if (signature === (await getMeta("reminders-sig", ""))) return;

  if (list.length) {
    let perm = await notif.checkPermissions();
    if (perm.display === "prompt" || perm.display === "prompt-with-rationale") perm = await notif.requestPermissions();
    // Sem permissão, os lembretes ficam desligados: o app não pergunta de novo a cada lançamento
    // salvo, e os Ajustes mostram desligado (ligar de novo pede a permissão).
    if (perm.display !== "granted") return setMeta("reminders", "off");
  }
  const old = await ours(notif);
  if (old.length) await notif.cancel({ notifications: old.map((n) => ({ id: n.id })) });
  if (list.length) await notif.schedule({ notifications: list });
  await setMeta("reminders-sig", signature);
}

// onReminderTap: tocar num lembrete abre a tela dele.
export function onReminderTap(open) {
  plugins().LocalNotifications?.addListener?.("localNotificationActionPerformed", (e) => {
    const link = e?.notification?.extra?.link;
    if (link) open(link);
  });
}

export async function setRemindersEnabled(on, ledger) {
  await setMeta("reminders", on ? "on" : "off");
  await setMeta("reminders-sig", "");
  if (on) return scheduleReminders(ledger);
  const notif = plugins().LocalNotifications;
  if (!notif) return;
  const old = await ours(notif);
  if (old.length) await notif.cancel({ notifications: old.map((n) => ({ id: n.id })) });
}

export const remindersEnabled = async () => isApp && !!plugins().LocalNotifications && (await getMeta("reminders", "on")) === "on";
export const hasReminders = () => isApp && !!plugins().LocalNotifications;
