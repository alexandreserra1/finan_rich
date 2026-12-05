import argparse
from datetime import date
import json
import os
from pathlib import Path
import re
import stat
import tempfile

from evaluate import OUTPUT, ROOT
from prepare_dataset import digest
from prepare_lora import load_corpus


MAX_FILE = 8 << 20
IDENTIFIER = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
FIELDS = ("id", "family", "split", "ledger", "today", "agent", "question")
META = {"id": str, "updatedAt": int, "deleted": bool}
LEDGER = {
    "categories": {"name": str, "bucket": str, "budgetCents": int},
    "transactions": {"kind": str, "description": str, "amountCents": int,
                     "categoryId": str, "date": str, "accountId": str},
    "debts": {"name": str, "creditor": str, "balanceCents": int,
              "monthlyRateBp": int, "minPaymentCents": int, "dueDay": int},
    "prefs": {"value": object},
    "notes": {"title": str, "body": str, "pinned": bool},
    "goals": {"name": str, "targetCents": int, "savedCents": int,
              "deadline": str, "categoryId": str, "startDate": str},
    "recurring": {"kind": str, "description": str, "amountCents": int,
                  "categoryId": str, "day": int, "start": str, "end": str,
                  "paused": bool, "accountId": str},
    "accounts": {"name": str, "kind": str, "initialCents": int,
                 "closingDay": int, "dueDay": int},
    "transfers": {"fromAccountId": str, "toAccountId": str, "amountCents": int,
                  "date": str, "description": str},
}


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2,
                       allow_nan=False) + "\n").encode("utf-8")


def unique_keys(pairs):
    result, seen = {}, set()
    for key, value in pairs:
        if key.lower() in seen:
            raise ValueError("Chave JSON repetida ou ambígua.")
        seen.add(key.lower())
        result[key] = value
    return result


def reject_constant(value):
    raise ValueError("Número JSON não finito.")


def strict_json(payload):
    try:
        value = json.loads(payload, object_pairs_hook=unique_keys, parse_constant=reject_constant)
        check_depth(value)
        return value
    except (UnicodeError, RecursionError) as error:
        raise ValueError("JSON inválido ou profundo demais.") from error


def check_depth(value, depth=0):
    if depth > 32:
        raise ValueError("JSON profundo demais.")
    children = value.values() if isinstance(value, dict) else value if isinstance(value, list) else ()
    for child in children:
        check_depth(child, depth + 1)


def local_directory(directory):
    root = ROOT.resolve()
    output = Path(os.path.abspath(OUTPUT))
    directory = Path(os.path.abspath(directory))
    if not output.is_relative_to(root) or not directory.is_relative_to(output) or directory == output:
        raise ValueError("Use um diretório dentro de .artifacts/ai-lab.")
    for component in (directory, *directory.parents):
        if component == root:
            break
        if component.is_symlink():
            raise ValueError("Links não são permitidos no caminho de entrada ou saída.")
    if not directory.is_dir():
        raise ValueError("Diretório de entrada ausente.")
    return directory


def bounded_bytes(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > MAX_FILE:
            raise ValueError("Entrada não regular, link ou maior que 8 MiB.")
        payload = stream.read(MAX_FILE + 1)
    if len(payload) > MAX_FILE:
        raise ValueError("Arquivo excedeu 8 MiB.")
    return payload


def snapshot(directory):
    files, directories, total = {}, [], 0
    pending = [directory]
    while pending:
        current = pending.pop()
        for path in sorted(current.iterdir()):
            info = path.lstat()
            relative = path.relative_to(directory).as_posix()
            if stat.S_ISDIR(info.st_mode):
                directories.append(relative)
                if len(directories) > 200:
                    raise ValueError("Diretório excedeu 200 subdiretórios.")
                pending.append(path)
            elif stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
                if len(files) >= 200:
                    raise ValueError("Diretório excedeu 200 arquivos.")
                payload = bounded_bytes(path)
                total += len(payload)
                if total > 32 << 20:
                    raise ValueError("Diretório excedeu 32 MiB.")
                files[relative] = digest(payload)
            else:
                raise ValueError("Diretório exige arquivos regulares, sem links.")
    if not files:
        raise ValueError("Diretório vazio.")
    return files, sorted(directories)


def typed_object(value, schema):
    if not isinstance(value, dict) or set(value) - set(schema):
        raise ValueError("Objeto fora do esquema da fixture.")
    for key, item in value.items():
        expected = schema[key]
        if expected is object:
            continue
        if type(item) is not expected:
            raise ValueError("Tipo fora do esquema da fixture: " + key)
        if expected is int and not -(2**63) <= item < 2**63:
            raise ValueError("Inteiro fora de int64: " + key)


def valid_date(value, month=False):
    pattern = r"[0-9]{4}-[0-9]{2}" if month else r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
    if not isinstance(value, str) or re.fullmatch(pattern, value) is None:
        raise ValueError("Data fora do formato estrito.")
    date.fromisoformat(value + "-01" if month else value)


def text(value):
    if not isinstance(value, str) or not value.strip() or len(value.encode("utf-8")) > 4096:
        raise ValueError("Texto vazio ou maior que 4.096 bytes.")


def fixture_case(row):
    identifier = row.get("id", "sem-id")
    if not isinstance(identifier, str) or IDENTIFIER.fullmatch(identifier) is None:
        identifier = "id-invalido"
    try:
        if any(key not in row for key in FIELDS):
            raise ValueError("Estado inicial ausente; peça nova exportação com ledger/today e campos explícitos.")
        case = {key: row[key] for key in FIELDS}
        for key in ("id", "family"):
            if not isinstance(case[key], str) or IDENTIFIER.fullmatch(case[key]) is None:
                raise ValueError("Identificador inválido.")
        if case["split"] not in {"valid", "test"} or case["agent"] not in {"otavio", "lia", "tito"}:
            raise ValueError("Conjunto ou agente inválido.")
        valid_date(case["today"])
        text(case["question"])
        ledger = case["ledger"]
        if not isinstance(ledger, dict) or set(ledger) - set(LEDGER):
            raise ValueError("Livro inicial ausente ou fora do esquema.")
        if len(encoded(ledger)) > 64 << 10:
            raise ValueError("Livro excedeu 64 KiB.")
        for collection, records in ledger.items():
            if records is None:
                continue
            if not isinstance(records, list):
                raise ValueError("Coleção do livro precisa ser lista.")
            for record in records:
                typed_object(record, {**META, **LEDGER[collection]})
        if "rates" in row:
            rates = row["rates"]
            typed_object(rates, {"selicBP": int, "cdiBP": int, "ipcaBP": int,
                                 "date": str, "ipcaMonth": str})
            for key in ("date", "ipcaMonth"):
                if rates.get(key):
                    valid_date(rates[key], month=key == "ipcaMonth")
            case["rates"] = rates
        if "history" in row:
            history = row["history"]
            if not isinstance(history, list) or len(history) > 12:
                raise ValueError("Histórico precisa ter até 12 mensagens explícitas.")
            for message in history:
                typed_object(message, {"role": str, "content": str})
                if set(message) != {"role", "content"} or message["role"] not in {"user", "assistant"}:
                    raise ValueError("Histórico fora do esquema.")
                text(message["content"])
            case["history"] = history
        messages = row.get("messages")
        if not isinstance(messages, list) or not messages or any(not isinstance(item, dict) for item in messages):
            raise ValueError("Mensagens ausentes; peça nova exportação com histórico revisado.")
        if sum(message.get("role") == "user" for message in messages) > 1 and not case.get("history"):
            raise ValueError("Peça nova exportação com history explícito e histórico revisado; use --ids para outro subconjunto.")
        check_depth(case)
        return case
    except (ValueError, TypeError, UnicodeError) as error:
        raise ValueError(str(identifier) + ": " + str(error)) from error


def code_hashes():
    paths = [Path(__file__), *[Path(__file__).with_name(name) for name in
                              ("prepare_lora.py", "prepare_dataset.py", "evaluate.py")],
             ROOT / "tools/ai-lab/reservedeval/schema.go",
             ROOT / "internal/domain/domain.go", ROOT / "internal/domain/ledger.go",
             ROOT / "internal/rates/rates.go"]
    return {path.relative_to(ROOT).as_posix(): digest(bounded_bytes(path)) for path in paths}


def convert(dataset, ids=None):
    directory = local_directory(dataset)
    before = snapshot(directory)
    code_before = code_hashes()
    strict_json(bounded_bytes(directory / "manifest.json"))
    for line in bounded_bytes(directory / "audit.jsonl").splitlines():
        if line:
            strict_json(line)
    try:
        splits, manifest_hash = load_corpus(directory)
    except (KeyError, TypeError, AttributeError, StopIteration) as error:
        raise ValueError("Exportação fora do contrato de load_corpus; peça nova exportação.") from error
    if manifest_hash != before[0]["manifest.json"]:
        raise ValueError("Manifesto mudou durante a leitura.")
    rows = [row for records in splits.values() for row in records]
    identifiers, families = {}, {}
    for row in rows:
        identifier, family, split = row["id"], row["family"], row["split"]
        if row.get("synthetic") is not True or identifier in identifiers or split not in {"train", "valid", "test"}:
            raise ValueError("Identificação, conjunto ou declaração sintética inválida.")
        if family in families and families[family] != split:
            raise ValueError("Família cruza conjuntos: " + family)
        identifiers[identifier], families[family] = row, split
    if ids is not None:
        if not ids or len(set(ids)) != len(ids) or any(identifier not in identifiers for identifier in ids):
            raise ValueError("--ids exige IDs existentes, únicos e não vazios.")
        if any(identifiers[identifier]["split"] == "train" for identifier in ids):
            raise ValueError("Nunca selecione train para a avaliação reservada.")
    selected = [row for row in rows if row["split"] in {"valid", "test"}
                and (ids is None or row["id"] in ids)]
    if not 1 <= len(selected) <= 100:
        raise ValueError("Selecione de 1 a 100 casos; use --ids sem truncamento automático.")
    payload = encoded({"synthetic": True, "cases": [fixture_case(row) for row in selected]})
    strict_json(payload)
    if len(payload) > MAX_FILE:
        raise ValueError("Fixture excedeu 8 MiB.")
    after = snapshot(local_directory(directory))
    if before != after or code_before != code_hashes():
        raise ValueError("Diretório fonte ou código mudou durante a conversão.")
    provenance = {"synthetic": True, "status": "proposta", "human_review": "pendente",
                  "training_allowed": False, "source_dataset": directory.relative_to(ROOT).as_posix(),
                  "source_manifest_sha256": manifest_hash, "source_files": before[0],
                  "source_before_sha256": digest(encoded(before)),
                  "source_after_sha256": digest(encoded(after)),
                  "cases_sha256": digest(payload), "code_hashes": code_before,
                  "code_sha256": digest(encoded(code_before)),
                  "ids": [row["id"] for row in selected]}
    target = Path(tempfile.mkdtemp(prefix="reserved-fixtures-", dir=OUTPUT))
    target.chmod(0o700)
    created = []
    try:
        for name, data in (("cases.json", payload), ("provenance.json", encoded(provenance))):
            descriptor = os.open(target / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            created.append(target / name)
            with os.fdopen(descriptor, "wb") as stream:
                stream.write(data)
        if before != snapshot(local_directory(directory)) or code_before != code_hashes():
            raise ValueError("Diretório fonte ou código mudou durante a escrita.")
    except (OSError, ValueError):
        for path in created:
            path.unlink()
        target.rmdir()
        raise
    return target


def main():
    parser = argparse.ArgumentParser(description="Converte exportação auditada em proposta de fixture reservada, sem modelos.")
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--ids", nargs="+", help="IDs explícitos de valid/test, separados por espaço.")
    args = parser.parse_args()
    try:
        target = convert(args.dataset, args.ids)
    except ValueError as error:
        parser.error(str(error))
    except OSError:
        parser.error("Não foi possível ler ou gravar os arquivos locais; confira caminhos e permissões.")
    print(json.dumps({"directory": target.relative_to(ROOT).as_posix(), "training_allowed": False}, ensure_ascii=False))


if __name__ == "__main__":
    main()
