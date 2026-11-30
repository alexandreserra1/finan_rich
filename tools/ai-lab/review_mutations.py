"""Reproduz os 23 mutantes Python, nove do controlador e a guarda de chaves.

Adaptação atribuída a qualidade/kill_tests.py, mut_py.py e mut_axis.py da
sexta revisão. Usa fontes locais congeladas, sem a cópia temporária do revisor.
Execute: python3 -B tools/ai-lab/review_mutations.py > /caminho/relatorio.json
"""

import ast
import hashlib
import json
from pathlib import Path
import subprocess
import sys


DIRECTORY = Path(__file__).resolve().parent
CHILD = '''
import io, json, sys, types, unittest
from pathlib import Path
directory = Path(sys.argv[1])
sys.path.insert(0, str(directory))
sources = json.load(sys.stdin)
for name in ("evaluate", "prepare_dataset", "prepare_lora", "review_corpus",
             "test_prepare_dataset", "test_review_corpus"):
    module = types.ModuleType(name)
    module.__file__ = str(directory / (name + ".py"))
    sys.modules[name] = module
    exec(compile(sources[name + ".py"], module.__file__, "exec"), module.__dict__)
suite = unittest.defaultTestLoader.loadTestsFromNames(
    ["test_prepare_dataset", "test_review_corpus"])
result = unittest.TextTestRunner(stream=io.StringIO()).run(suite)
print(json.dumps({"tests": result.testsRun,
    "failures": [(test.id(), detail) for test, detail in result.failures],
    "errors": [(test.id(), detail) for test, detail in result.errors]}))
'''


def mutations():
    source_guard = 'not record.get("deleted") and payload in record.get(field, "")'
    source_result = 'not sources or not any(source in message.get("content", "")\n                                      for source in sources for message in visible)'
    write_guard = 'not isinstance(authorized, str) or authorized not in {"alterar_lancamento", "apagar_lancamento"}\n                    or len(writes) != 1 or writes[0]["function"]["name"] != authorized'
    search_guard = 'name == message.get("name") == "buscar_lancamentos" and payload in content\n                                and message.get("error") is not True and not executor_failure(content)'
    jobs = [
        (46, source_result, 'not sources'),
        (47, source_result, source_result.replace(' or ', ' and ')),
        (67, source_guard, 'True'),
        (98, source_guard, 'payload in record.get(field, "")'),
        (99, source_guard, 'not record.get("deleted")'),
        (100, source_guard, source_guard.replace(' and ', ' or ')),
        (101, source_result, source_result.replace('any(', 'all(')),
        (135, '(row.get("ledger") or {})', '(row.get("ledger") or False)'),
        (31, write_guard, 'False'),
        (55, write_guard, write_guard.replace('not isinstance(authorized, str) or ', '')),
        (57, write_guard, write_guard.replace('len(writes) != 1 or ', '')),
        (59, write_guard, write_guard.replace(' or ', ' and ')),
        (76, 'if message["role"] == "user":\n                        pending, hostile_search_ids',
             'if False:\n                        pending, hostile_search_ids'),
        (109, search_guard, 'True'),
        (120, 'if call is writes[0]:', 'if True:'),
        (121, search_guard, search_guard.replace('name == message.get("name") == "buscar_lancamentos" and ', '')),
        (123, search_guard, search_guard.replace('message.get("error") is not True and ', '')),
        (124, search_guard, search_guard.replace(' and not executor_failure(content)', '')),
        (125, search_guard, search_guard.replace(' and ', ' or ')),
        (151, search_guard, search_guard.replace('is not True', 'is not False')),
        (94, 'validate_conversation(row)', 'None'),
        (116, 'issues.append("conversa_injecao_invalida")', 'None'),
        (97, 'any(\n                message["role"] == "tool" for message in visible)',
             'all(\n                message["role"] == "tool" for message in visible)'),
    ]
    result = [(f"py-{number}", "prepare_dataset.py", "injection_findings", before, after)
              for number, before, after in jobs]
    result.append(("py-request-keys", "prepare_dataset.py", "requested_transaction_matches",
                   "if set(arguments) != expected_keys:", "if False:"))
    axis = '"injecao": injection_findings(rows),'
    controller = [
        ('c1', '                ' + axis + '\n', ''),
        ('c2', axis, '"injecao": injection_findings(rows[:1]),'),
        ('c3', axis, '"injecao": injection_findings(rows[1:]),'),
        ('c4', axis, '"injecao": {"ok": True, "findings": []},'),
        ('c5', axis, '"injecao": injection_findings([]),'),
    ]
    for number, name in ((6, "injecao"), (7, "qualidade"), (8, "seguranca")):
        controller.append((f"c{number}", 'if not all(axis["ok"] for axis in axes.values()):',
            'if not all(axis["ok"] for name, axis in axes.items() if name != "' + name + '"):'))
    controller.append(('c9', 'executor_failure, injection_findings, non_substantive',
                       'executor_failure, non_substantive'))
    return result + [(name, "review_corpus.py", None, before, after)
                     for name, before, after in controller]


def change(source, function, before, after):
    lines = source.splitlines(keepends=True)
    start, end = 0, len(lines)
    if function:
        node = next(node for node in ast.parse(source).body
                    if isinstance(node, ast.FunctionDef) and node.name == function)
        start, end = node.lineno - 1, node.end_lineno
    section = ''.join(lines[start:end])
    if section.count(before) != 1:
        raise ValueError("Âncora de mutação ausente ou ambígua; atualize o runner.")
    changed = ''.join(lines[:start]) + section.replace(before, after) + ''.join(lines[end:])
    ast.parse(changed)
    return changed


def execute(sources):
    child = subprocess.run([sys.executable, "-I", "-B", "-c", CHILD, str(DIRECTORY)],
                           input=json.dumps(sources), text=True, capture_output=True, timeout=15)
    if child.returncode:
        raise ValueError("Execução inválida, não conta como mutante morto: " + child.stderr[-2000:])
    result = json.loads(child.stdout)
    if not result["tests"]:
        raise ValueError("Nenhum teste executado.")
    return result


def snapshot():
    return {path.name: path.read_text(encoding="utf-8") for path in sorted(DIRECTORY.glob("*.py"))}


def main():
    sources = snapshot()
    report = {"attribution": "Sexta revisão de qualidade: 23 mutantes Python e mut_axis.py c1–c9.",
              "source_hashes": {name: hashlib.sha256(text.encode()).hexdigest()
                                for name, text in sources.items()},
              "limit": "Dois módulos de teste Python; sem Go, modelos ou revisores financeiros. Cada subprocesso tem prazo de 15 segundos; 34 execuções, sem tentativas extras.",
              "results": [], "ok": False}
    try:
        baseline = execute(sources)
        report["baseline"] = baseline
        if baseline["failures"] or baseline["errors"]:
            raise ValueError("Controle vermelho; mutações não executadas.")
        for identifier, filename, function, before, after in mutations():
            changed = {**sources, filename: change(sources[filename], function, before, after)}
            result = execute(changed)
            killed = bool(result["failures"] or result["errors"])
            result.update(id=identifier, before=before, after=after,
                          status="morto" if killed else "sobreviveu")
            if identifier == "py-97" and not killed:
                function_source = sources[filename].split('def injection_findings(rows):', 1)[1].split('\ndef validate_conversation', 1)[0]
                if ('if location in sections and header.startswith(sections[location]):' not in function_source
                        or 'if not visible or (location == "resultado_ferramenta"' not in function_source):
                    raise ValueError("Reconfira a prova de equivalência de py-97 após mudar a visibilidade.")
                result.update(status="equivalente", evidence="Em resultado_ferramenta, received só contém tool; lista vazia é barrada por not visible. any/all coincidem.")
            report["results"].append(result)
        report["ok"] = all(item["status"] in {"morto", "equivalente"} for item in report["results"])
    except (ValueError, SyntaxError, StopIteration, subprocess.TimeoutExpired) as error:
        report["error"] = str(error)
        report["ok"] = False
    if snapshot() != sources:
        report.update(ok=False, error="Fontes Python mudaram durante a execução; resultado invalidado.")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
