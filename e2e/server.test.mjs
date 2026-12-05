// O arranque dos servidores de teste precisa dizer o que deu errado, e não testar o servidor de outro.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { serve } from "./server.mjs";

const PORT = 18140 + Number(process.env.PORT_OFFSET || 0);
const B = `http://127.0.0.1:${PORT}`;
const node = (code) => serve(process.execPath, ["-e", code], B);

const other = createServer((_, res) => res.end("ok"));
await new Promise((r) => other.listen(PORT, "127.0.0.1", r));
await assert.rejects(node("setTimeout(() => {}, 5000)"), /porta.*já está em uso/);
await new Promise((r) => other.close(r));
console.log("OK    porta ocupada interrompe o teste, em vez de usar o servidor alheio");

await assert.rejects(node("console.error('banco travado'); process.exit(3)"), /código 3[\s\S]*banco travado/);
console.log("OK    servidor que cai ao subir mostra o código e o erro dele");

const server = await node(`require("http").createServer((q, s) => s.end("ok")).listen(${PORT}, "127.0.0.1")`);
assert.equal(await (await fetch(`${B}/healthz`)).text(), "ok");
server.kill();
console.log("OK    servidor que sobe é devolvido e pode ser encerrado");
console.log("Tudo certo.");
