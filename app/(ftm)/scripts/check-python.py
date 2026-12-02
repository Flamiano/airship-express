"""Read-only syntax, installed-version and actual import checks."""
import ast
import importlib
from importlib import metadata
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True
try:
    from packaging.requirements import Requirement
except ModuleNotFoundError:
    # Reuse pip's bundled parser; the check does not install another package.
    from pip._vendor.packaging.requirements import Requirement

ROOT = Path(__file__).resolve().parents[3]
FTM = ROOT / "app" / "(ftm)"
paths = [FTM / "lib" / "server" / "python", FTM / "lib" / "server" / "python-services"]
report = {"syntax": [], "requirements": [], "imports": []}
for base in paths:
    for file in base.rglob("*.py"):
        if "__pycache__" in file.parts:
            continue
        try:
            ast.parse(file.read_text(encoding="utf-8"), filename=str(file))
            report["syntax"].append({"file": str(file.relative_to(ROOT)), "passed": True})
        except Exception as exc:
            report["syntax"].append({"file": str(file.relative_to(ROOT)), "passed": False, "error": str(exc)})
    for file in base.rglob("requirements.txt"):
        for line in file.read_text().splitlines():
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            requirement = Requirement(line)
            try:
                version = metadata.version(requirement.name)
                report["requirements"].append({"file": str(file.relative_to(ROOT)), "requirement": line, "installed": version, "passed": version in requirement.specifier})
            except metadata.PackageNotFoundError:
                report["requirements"].append({"requirement": line, "passed": False, "error": "not installed"})
for name in ["fastapi", "uvicorn", "pydantic", "requests", "flask", "ortools.constraint_solver.pywrapcp"]:
    try:
        importlib.import_module(name)
        report["imports"].append({"module": name, "passed": True})
    except Exception as exc:
        report["imports"].append({"module": name, "passed": False, "error": str(exc)})
(FTM / "docs" / "python-checks.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report, indent=2))
sys.exit(0 if all(item["passed"] for group in report.values() for item in group) else 1)
