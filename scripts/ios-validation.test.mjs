import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "../tools/engineering/node_modules/yaml/dist/index.js";
import { selectIOSSimulator } from "./select-ios-simulator.mjs";

const first = "12345678-1234-1234-1234-123456789012";
const second = "87654321-4321-4321-4321-210987654321";
const device = (name, udid = first, state = "Shutdown") => ({ name, udid, state, isAvailable: true });

test("seleciona apenas iPhone disponível de runtime iOS", () => {
  assert.equal(selectIOSSimulator({ devices: {
    "com.apple.CoreSimulator.SimRuntime.tvOS-26": [device("iPhone falso")],
    "com.apple.CoreSimulator.SimRuntime.iOS-26": [
      device("iPad Pro"), { ...device("iPhone indisponível"), isAvailable: false },
      device("iPhone inválido", "valor; comando"), device("iPhone de teste", second),
    ],
  } }), second);
});

test("prefere um iPhone já aberto sem alterar a lista recebida", () => {
  const devices = [device("iPhone A"), device("iPhone B", second, "Booted")];
  assert.equal(selectIOSSimulator({ devices: { "runtime.iOS-26": devices } }), second);
  assert.equal(devices[0].udid, first);
});

test("sem simulador ou com resposta inválida reprova em vez de pular", () => {
  for (const value of [null, {}, { devices: null }, { devices: [] }, { devices: {} }]) {
    assert.throws(() => selectIOSSimulator(value), /simulador|resposta/i);
  }
});

test("a branch de validação não faz deploy nem desliga produção", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(config.git.deploymentEnabled, { "codex/validacao-ios-sem-xcode": false });
});

// O passo "Abre e navega no iPhone simulado" do ci.yml, executado de verdade com um xcodebuild falso:
// a saída e o código de saída vêm do teste, e o passo decide se repete, avisa ou falha (ENG-008).
const step = parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"))
  .jobs.ios.steps.find((item) => item.name === "Abre e navega no iPhone simulado");

function rodaPasso(saidaDoXcodebuild, codigoDoXcodebuild) {
  assert.ok(step?.run, "O passo do iPhone não está mais no ci.yml com esse nome.");
  const raiz = mkdtempSync(join(tmpdir(), "rich-passo-ios-"));
  try {
    for (const pasta of ["bin", "mobile", "scripts", ".artifacts/ios-validation"]) mkdirSync(join(raiz, pasta), { recursive: true });
    copyFileSync(new URL("./select-ios-simulator.mjs", import.meta.url), join(raiz, "scripts/select-ios-simulator.mjs"));
    const falso = (nome, corpo) => { writeFileSync(join(raiz, "bin", nome), `#!/bin/sh\n${corpo}\n`); chmodSync(join(raiz, "bin", nome), 0o755); };
    falso("xcrun", `echo '${JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-26": [device("iPhone de teste", first, "Booted")] } })}'`);
    falso("xcodebuild", `echo "$@" > "${join(raiz, "argumentos.txt")}"\ncat <<'FIM'\n${saidaDoXcodebuild}\nFIM\nexit ${codigoDoXcodebuild}`);
    const resultado = spawnSync("bash", ["-e", "-c", step.run], {
      cwd: join(raiz, "mobile"), encoding: "utf8",
      env: { ...process.env, PATH: `${join(raiz, "bin")}:${process.env.PATH}`, RUNNER_TEMP: raiz },
    });
    return { status: resultado.status, saida: resultado.stdout, argumentos: readFileSync(join(raiz, "argumentos.txt"), "utf8") };
  } finally { rmSync(raiz, { recursive: true, force: true }); }
}

const caiu = "Test Case '-[AppUITests.AppUITests testAbreConfiguracoesSemConectarConta]' failed (95.9 seconds).";
const passou = "Test Case '-[AppUITests.AppUITests testAbreConfiguracoesSemConectarConta]' passed (69.4 seconds).";

test("o passo do iPhone pede ao xcodebuild que repita o teste que cair, uma vez", () => {
  const { argumentos } = rodaPasso(passou, 0);
  assert.match(argumentos, /-retry-tests-on-failure/);
  assert.match(argumentos, /-test-iterations 2(\s|$)/);
  assert.match(argumentos, /-only-testing:AppUITests/);
});

test("passou na repetição: o job fica verde e o aviso deixa a falha à vista", () => {
  const { status, saida } = rodaPasso(`${caiu}\n${passou}`, 0);
  assert.equal(status, 0);
  assert.match(saida, /::warning title=Teste do iPhone repetido::/);
});

test("passou de primeira: sem aviso", () => {
  const { status, saida } = rodaPasso(passou, 0);
  assert.equal(status, 0);
  assert.doesNotMatch(saida, /::warning/);
});

test("caiu nas duas tentativas: o passo falha e não avisa nada", () => {
  const { status, saida } = rodaPasso(`${caiu}\n${caiu}`, 65);
  assert.notEqual(status, 0);
  assert.doesNotMatch(saida, /::warning/);
});
