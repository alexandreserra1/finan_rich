// serve sobe um servidor de teste e espera o /healthz. Se a porta já tem dono, se o programa cai ao
// subir ou no meio do teste, o erro aparece com o fim do que ele escreveu, em vez de um
// ERR_CONNECTION_REFUSED sem causa ou de um teste rodando contra o servidor de outro.
import { spawn } from "node:child_process";

const answers = (base) => fetch(`${base}/healthz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

export async function serve(bin, args, base, options = {}) {
  if (await answers(base)) throw new Error(`a porta de ${base} já está em uso por outro servidor (use PORT_OFFSET ou encerre o antigo)`);
  const child = spawn(bin, args, { ...options, stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  child.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  let failure = null;
  child.on("error", (err) => { failure = err.message; });
  // "close" só vem depois de todo o stderr lido.
  child.on("close", (code, signal) => { failure ??= `o servidor encerrou com código ${code ?? signal}`; });
  const describe = () => `${failure}\n${log.trim() || "(sem saída de erro)"}`;
  let up = false;
  for (let i = 0; i < 100 && !failure && !up; i++) {
    up = await answers(base);
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  if (!up || failure) {
    child.kill();
    throw new Error(failure ? describe() : `o servidor não respondeu em ${base}\n${log.trim()}`);
  }
  // Cair no meio do teste (sem ninguém ter mandado parar) derruba o teste na hora.
  child.on("close", () => {
    if (child.killed) return;
    console.error(`FALHA ${describe()}`);
    process.exit(1);
  });
  return child;
}
