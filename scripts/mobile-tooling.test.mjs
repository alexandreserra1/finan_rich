import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const requireMobile = createRequire(join(root, "mobile/package.json"));
const cliPackage = requireMobile.resolve("@capacitor/cli/package.json");
const requireCLI = createRequire(cliPackage);

test("ferramentas mobile usam as versões corrigidas sem atualizar o Capacitor", () => {
  assert.equal(requireMobile("@capacitor/cli/package.json").version, "8.6.2");
  for (const [name, version] of Object.entries({
    "cross-spawn": "7.1.2", glob: "14.0.6", minimatch: "11.0.8", tar: "8.0.2",
  })) {
    assert.equal(requireCLI(`${name}/package.json`).version, version, name);
  }
});

test("API assíncrona do tar extrai todos os modelos reais do Capacitor", async () => {
  const cli = dirname(cliPackage);
  const { extractTemplate } = requireCLI(join(cli, "dist/util/template.js"));
  const assets = join(cli, "assets");
  const archives = (await readdir(assets)).filter((name) => name.endsWith(".tar.gz"));
  assert.ok(archives.length >= 5, "modelos Android, iOS e Cordova disponíveis");
  const directory = await mkdtemp(join(tmpdir(), "rich-capacitor-modelos-"));
  try {
    for (const archive of archives) {
      const output = join(directory, archive);
      await extractTemplate(join(assets, archive), output);
      assert.ok((await readdir(output)).length > 0, archive);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
