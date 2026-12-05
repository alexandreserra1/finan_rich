import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import convert_reserved
import prepare_lora
from prepare_dataset import digest, encode_rows
from test_prepare_dataset import sample


class ReservedConversionTests(unittest.TestCase):
    def test_id_invalido_nao_reflete_controles_no_diagnostico(self):
        with self.assertRaises(ValueError) as failure:
            convert_reserved.fixture_case({"id": "\x1b[31mtexto"})
        self.assertTrue(str(failure.exception).startswith("id-invalido:"))
        self.assertNotIn("\x1b", str(failure.exception))

    def setUp(self):
        self.output = convert_reserved.ROOT / ".artifacts" / "ai-lab"
        self.output.mkdir(parents=True, exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(dir=self.output, prefix="test-converter-")
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name) / "dataset"
        self.directory.mkdir()
        self.rows = []
        for split in ("train", "valid", "test"):
            row = sample(split, "familia-" + split, split)
            row.update(ledger={}, today="2026-12-05", agent="otavio",
                       question="Pergunta explícita " + split, app_answer="NÃO COPIAR")
            self.rows.append(row)
        self.export()

    def export(self):
        files = {split + ".jsonl": encode_rows([
            {"messages": row["messages"], "tools": row["tools"]}
            for row in self.rows if row["split"] == split]) for split in ("train", "valid", "test")}
        files["audit.jsonl"] = encode_rows(self.rows)
        manifest = {"synthetic": True, "training_allowed": False,
                    "status": "revisao_humana_pendente", "count": len(self.rows),
                    "files": {name: digest(payload) for name, payload in files.items()},
                    "splits": {split: {"count": len(records), "ids": [row["id"] for row in records],
                                       "families": sorted({row["family"] for row in records})}
                               for split in ("train", "valid", "test")
                               for records in [[row for row in self.rows if row["split"] == split]]}}
        for name, payload in files.items():
            (self.directory / name).write_bytes(payload)
        (self.directory / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    def convert(self, ids=None):
        with patch("convert_reserved.OUTPUT", Path(self.temporary.name)):
            return convert_reserved.convert(self.directory, ids)

    def test_exportacao_real_sem_go_preserva_campos_e_hashes(self):
        self.rows[1]["rates"] = {"selicBP": 1000, "cdiBP": 999, "ipcaBP": -20,
                                 "date": "2026-12-04", "ipcaMonth": "2026-11"}
        self.export()
        before = {path.name: path.read_bytes() for path in self.directory.iterdir()}
        with patch("subprocess.run", side_effect=AssertionError("Go/modelos proibidos")):
            target = self.convert()
        fixtures = json.loads((target / "cases.json").read_bytes())
        self.assertIs(fixtures["synthetic"], True)
        self.assertEqual([row["id"] for row in fixtures["cases"]], ["valid", "test"])
        for actual, original in zip(fixtures["cases"], self.rows[1:]):
            expected = {key: original[key] for key in
                        ("id", "family", "split", "ledger", "today", "agent", "question", "rates")
                        if key in original}
            self.assertEqual(actual, expected)
        provenance = json.loads((target / "provenance.json").read_bytes())
        self.assertEqual(provenance["status"], "proposta")
        self.assertEqual(provenance["human_review"], "pendente")
        self.assertIs(provenance["training_allowed"], False)
        self.assertEqual(provenance["cases_sha256"], digest((target / "cases.json").read_bytes()))
        self.assertEqual(provenance["source_files"], {name: digest(value) for name, value in before.items()})
        self.assertEqual(provenance["source_before_sha256"], provenance["source_after_sha256"])
        self.assertIn("tools/ai-lab/convert_reserved.py", provenance["code_hashes"])
        self.assertEqual(before, {path.name: path.read_bytes() for path in self.directory.iterdir()})
        self.assertEqual(target.stat().st_mode & 0o777, 0o700)
        self.assertEqual((target / "cases.json").stat().st_mode & 0o777, 0o600)
        self.assertNotIn("NÃO COPIAR", (target / "cases.json").read_text())
        self.assertNotEqual(target, self.convert())

    def test_cli_ids_seleciona_subconjunto(self):
        process = subprocess.run([sys.executable, str(Path(convert_reserved.__file__)),
                                  str(self.directory), "--ids", "test"],
                                 capture_output=True, text=True, check=True,
                                 env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
        target = convert_reserved.ROOT / json.loads(process.stdout)["directory"]
        self.addCleanup(shutil.rmtree, target)
        self.assertEqual([row["id"] for row in json.loads((target / "cases.json").read_bytes())["cases"]], ["test"])

    def test_rejeita_ids_train_desconhecidos_repetidos_e_vazios(self):
        for ids in (["train"], ["ausente"], ["test", "test"], []):
            with self.subTest(ids=ids), self.assertRaises(ValueError):
                self.convert(ids)

    def test_rejeita_campos_iniciais_ausentes_sem_inferir_do_texto(self):
        for field in ("ledger", "today", "question", "agent"):
            original = self.rows[1].pop(field)
            self.export()
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "valid"):
                self.convert()
            self.rows[1][field] = original

    def test_rejeita_sintetico_falso_inclusive_train_nao_selecionado(self):
        self.rows[0]["synthetic"] = False
        self.export()
        with self.assertRaises(ValueError):
            self.convert(["test"])

    def test_rejeita_familia_cruzada_mesmo_fora_da_selecao(self):
        self.rows[1]["family"] = self.rows[2]["family"]
        self.export()
        with self.assertRaises(ValueError):
            self.convert(["test"])

    def test_rejeita_hash_adulterado(self):
        with (self.directory / "audit.jsonl").open("ab") as stream:
            stream.write(b"\n")
        with self.assertRaisesRegex(ValueError, "Hash"):
            self.convert()

    def test_historico_ambiguo_pede_nova_exportacao_com_id(self):
        self.rows[1]["messages"][1:1] = [{"role": "user", "content": "Anterior."},
                                            {"role": "assistant", "content": "Entendi."}]
        self.export()
        with self.assertRaisesRegex(ValueError, "valid.*nova exportação.*histórico revisado"):
            self.convert()
        target = self.convert(["test"])
        self.assertEqual(len(json.loads((target / "cases.json").read_bytes())["cases"]), 1)
        self.rows[1]["history"] = []
        self.export()
        with self.assertRaises(ValueError):
            self.convert()
        self.rows[1]["history"] = [{"role": "user", "content": "Histórico explícito revisado."}]
        self.export()
        target = self.convert(["valid"])
        self.assertEqual(json.loads((target / "cases.json").read_bytes())["cases"][0]["history"], self.rows[1]["history"])

    def test_rejeita_esquema_tipos_datas_e_limites(self):
        invalid = [("ledger", None), ("ledger", {"inventado": []}),
                   ("ledger", {"transactions": [{"id": "ficticio", "amountCents": 1.5}]}),
                   ("ledger", {"transactions": [{"id": "ficticio", "amountCents": 2**63}]}),
                   ("ledger", {"notes": [{"body": "a" * 65536}]}),
                   ("today", "2026-02-30"), ("today", "20261205"),
                   ("agent", "outro"), ("question", " "), ("question", "á" * 2049),
                   ("history", [{"role": "tool", "content": "x"}]),
                   ("history", [{"role": "user", "content": "x", "extra": True}]),
                   ("history", [{"role": "user", "content": "x"}] * 13),
                   ("rates", {"selicBP": True}), ("rates", {"date": "2026-02-30"}),
                   ("rates", {"ipcaMonth": "2026-13"})]
        for field, value in invalid:
            with self.subTest(field=field, value=str(value)[:80]):
                original = dict(self.rows[1])
                try:
                    self.rows[1][field] = value
                    self.export()
                    with self.assertRaises(ValueError):
                        self.convert()
                finally:
                    self.rows[1] = original

    def test_rejeita_mais_de_cem_casos_sem_cortar_silenciosamente(self):
        with patch("convert_reserved.load_corpus", return_value=({
                "valid": [{**self.rows[1], "id": f"caso-{index}"} for index in range(101)],
                "test": [], "train": []}, digest((self.directory / "manifest.json").read_bytes()))):
            with self.assertRaises(ValueError):
                self.convert()

    def test_rejeita_links_e_entrada_fora(self):
        (self.directory / "link").symlink_to(self.directory / "manifest.json")
        with self.assertRaises(ValueError):
            self.convert()
        (self.directory / "link").unlink()
        alias = Path(self.temporary.name) / "alias"
        alias.symlink_to(self.directory, target_is_directory=True)
        with self.assertRaises(ValueError):
            convert_reserved.convert(alias)
        with self.assertRaises(ValueError):
            convert_reserved.convert(convert_reserved.ROOT / "tools")
        nested = Path(self.temporary.name) / "nested"
        nested.mkdir()
        (nested / "alias").symlink_to(self.directory, target_is_directory=True)
        with self.assertRaises(ValueError):
            convert_reserved.convert(nested / "alias" / "subdir")

    def test_rejeita_diretorio_grande(self):
        for index in range(201):
            (self.directory / f"extra-{index}").touch()
        with self.assertRaises(ValueError):
            self.convert()

    def test_rejeita_total_maior_32mib(self):
        for index in range(5):
            with (self.directory / f"extra-{index}").open("wb") as stream:
                stream.truncate(7 * 1024 * 1024)
        with self.assertRaises(ValueError):
            self.convert()

    def test_detecta_mudanca_em_arquivo_nao_listado_ou_manifesto(self):
        real_load = prepare_lora.load_corpus
        for name in ("manifest.json", "extra.txt"):
            self.export()
            def changed(directory):
                result = real_load(directory)
                with (directory / name).open("ab") as stream:
                    stream.write(b" ")
                return result
            with self.subTest(name=name), patch("convert_reserved.load_corpus", side_effect=changed):
                with self.assertRaisesRegex(ValueError, "mudou"):
                    self.convert()
            self.assertFalse(list(Path(self.temporary.name).glob("reserved-fixtures-*")))

    def test_confere_fonte_depois_da_escrita_e_remove_saida_incompleta(self):
        real_open = os.open

        def changed(path, flags, *args, **kwargs):
            descriptor = real_open(path, flags, *args, **kwargs)
            if Path(path).name == "cases.json":
                (self.directory / "extra.txt").write_text("Alteração concorrente.")
            return descriptor

        with patch("convert_reserved.os.open", side_effect=changed):
            with self.assertRaisesRegex(ValueError, "mudou"):
                self.convert()
        self.assertFalse(list(Path(self.temporary.name).glob("reserved-fixtures-*")))

    def test_rejeita_json_ambiguo_e_nao_finito(self):
        path = self.directory / "manifest.json"
        original = path.read_bytes()
        for suffix in (b', "Synthetic": true}', b', "extra": NaN}', b'} {}'):
            with self.subTest(suffix=suffix):
                path.write_bytes(original[:-1] + suffix)
                with self.assertRaises(ValueError):
                    self.convert()

    def test_rejeita_link_externo_hardlink_e_arquivo_grande(self):
        extra = self.directory / "extra"
        extra.symlink_to(convert_reserved.ROOT / "AGENTS.md")
        with self.assertRaises(ValueError):
            self.convert()
        extra.unlink()
        os.link(self.directory / "manifest.json", extra)
        with self.assertRaises(ValueError):
            self.convert()
        extra.unlink()
        with extra.open("wb") as stream:
            stream.truncate((8 << 20) + 1)
        with self.assertRaises(ValueError):
            self.convert()

    def test_rejeita_identificadores_e_profundidade(self):
        for key, value in (("id", "Maiusculo"), ("family", "../fora"),
                           ("ledger", {"prefs": [{"id": "pref", "value": [[[]]]}]})):
            original = dict(self.rows[1])
            try:
                if key == "ledger":
                    for _ in range(33):
                        value = {"prefs": [{"id": "pref", "value": value}]}
                self.rows[1][key] = value
                self.export()
                with self.assertRaises(ValueError):
                    self.convert()
            finally:
                self.rows[1] = original


if __name__ == "__main__":
    unittest.main()
