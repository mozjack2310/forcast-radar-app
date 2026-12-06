#!/usr/bin/env python3
"""
ForRad Full-Monorepo Zero-Trust Security Baseline Scanner.

Audits five layers across the entire repository (not just modified diffs):
  1. Full-tree Secret, PII, & Forbidden File Scan (tracked + untracked non-ignored)
  2. Git History Archaeology (.env history & personal email exposure)
  3. Python AST Undefined-Symbol (F821) & SAST Audit
  4. Frontend TypeScript/JavaScript SAST & Route Surface Inventory
  5. Container & Docker Compose IaC Misconfiguration Audit + Host Tooling Check
"""

from __future__ import annotations

import ast
import builtins
from dataclasses import dataclass, field
from pathlib import Path
import re
import shutil
import subprocess
import sys
from typing import Dict, Iterable, List, Pattern, Sequence, Tuple


# ==============================================================================
# ISOLATED SECURITY POLICY & RULE DATA (Strictly Separated from Scanning Logic)
# ==============================================================================
@dataclass(frozen=True)
class PatternRule:
    rule_id: str
    severity: str
    cwe: str
    description: str
    regex: Pattern[str]


@dataclass(frozen=True)
class ScanFinding:
    severity: str
    rule_id: str
    cwe: str
    location: str
    message: str


@dataclass(frozen=True)
class ScanPolicy:
    blocked_path_rules: Tuple[PatternRule, ...]
    secret_rules: Tuple[PatternRule, ...]
    ts_sast_rules: Tuple[PatternRule, ...]
    py_line_sast_rules: Tuple[PatternRule, ...]
    compose_rules: Tuple[PatternRule, ...]
    host_security_tools: Tuple[str, ...]
    skip_content_paths: Tuple[str, ...]
    edu_domain_suffix: str


def build_default_policy() -> ScanPolicy:
    edu_suffix = "@" + "uab" + r"\.edu"
    return ScanPolicy(
        blocked_path_rules=(
            PatternRule(
                rule_id="PATH-001",
                severity="CRITICAL",
                cwe="CWE-540",
                description="Environment secret file tracked or unignored",
                regex=re.compile(r"(^|/)\.env(\..+)?$"),
            ),
            PatternRule(
                rule_id="PATH-002",
                severity="CRITICAL",
                cwe="CWE-321",
                description="Private cryptographic key material in repository",
                regex=re.compile(r"\.(pem|key|p12|pfx|jks)$", re.IGNORECASE),
            ),
        ),
        secret_rules=(
            PatternRule(
                rule_id="SEC-001",
                severity="CRITICAL",
                cwe="CWE-798",
                description="Private key header detected",
                regex=re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
            ),
            PatternRule(
                rule_id="SEC-002",
                severity="CRITICAL",
                cwe="CWE-798",
                description="AWS Access Key ID detected",
                regex=re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
            ),
            PatternRule(
                rule_id="SEC-003",
                severity="CRITICAL",
                cwe="CWE-798",
                description="GitHub Personal/OAuth Token detected",
                regex=re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
            ),
            PatternRule(
                rule_id="SEC-004",
                severity="HIGH",
                cwe="CWE-798",
                description="Hardcoded credential or token assignment",
                regex=re.compile(
                    r"(?i)\b(REDIS_PASSWORD|API_KEY|SECRET_KEY|TUNNEL_TOKEN|DB_PASSWORD)\s*=\s*[\x27\"]?[^\s\x27\"${}<>]{6,}"
                ),
            ),
            PatternRule(
                rule_id="PII-001",
                severity="HIGH",
                cwe="CWE-359",
                description="Hardcoded personal .edu email address",
                regex=re.compile(r"[A-Za-z0-9._%+-]+" + edu_suffix, re.IGNORECASE),
            ),
        ),
        ts_sast_rules=(
            PatternRule(
                rule_id="TS-001",
                severity="HIGH",
                cwe="CWE-79",
                description="Unsafe HTML sink (dangerouslySetInnerHTML / innerHTML)",
                regex=re.compile(r"\b(dangerouslySetInnerHTML|\.innerHTML\s*=)"),
            ),
            PatternRule(
                rule_id="TS-002",
                severity="HIGH",
                cwe="CWE-95",
                description="Dynamic code execution (eval / new Function)",
                regex=re.compile(r"\b(eval\s*\(|new\s+Function\s*\()"),
            ),
            PatternRule(
                rule_id="TS-003",
                severity="MEDIUM",
                cwe="CWE-209",
                description="Potential raw error serialization in NextResponse.json",
                regex=re.compile(r"NextResponse\.json\([^)]*String\s*\(\s*err"),
            ),
        ),
        py_line_sast_rules=(
            PatternRule(
                rule_id="PY-001",
                severity="HIGH",
                cwe="CWE-942",
                description="Wildcard CORS(app) without explicit origins allowlist",
                regex=re.compile(r"\bCORS\s*\(\s*app\s*\)"),
            ),
            PatternRule(
                rule_id="PY-002",
                severity="HIGH",
                cwe="CWE-942",
                description="Wildcard FastAPI allow_origins=[\"*\"]",
                regex=re.compile(r"allow_origins\s*=\s*\[\s*[\x27\"]\*[\x27\"]\s*\]"),
            ),
            PatternRule(
                rule_id="PY-003",
                severity="MEDIUM",
                cwe="CWE-400",
                description="httpx.AsyncClient() missing explicit follow_redirects or timeout",
                regex=re.compile(r"httpx\.AsyncClient\s*\(\s*\)"),
            ),
            PatternRule(
                rule_id="PY-004",
                severity="HIGH",
                cwe="CWE-209",
                description="Raw exception str(e) interpolated into client status/error JSON",
                regex=re.compile(r"[\x27\"](status|error|message)[\x27\"]\s*:\s*f[\x27\"][^}\x27\"]*\{str\("),
            ),
        ),
        compose_rules=(
            PatternRule(
                rule_id="IAC-001",
                severity="CRITICAL",
                cwe="CWE-250",
                description="Privileged container enabled in Compose",
                regex=re.compile(r"^\s*privileged\s*:\s*true\b", re.IGNORECASE),
            ),
            PatternRule(
                rule_id="IAC-002",
                severity="HIGH",
                cwe="CWE-668",
                description="Port published on all interfaces (0.0.0.0) instead of 127.0.0.1",
                regex=re.compile(r"^\s*-\s*[\x27\"]?(0\.0\.0\.0:)?\d+:\d+[\x27\"]?\s*$"),
            ),
        ),
        host_security_tools=(
            "trivy",
            "gitleaks",
            "bandit",
            "ruff",
            "semgrep",
            "podman",
            "npm",
            "npx",
        ),
        skip_content_paths=(
            "scripts/scan-monorepo.py",
            ".git/hooks/pre-commit",
            "package-lock.json",
            "forcast-radar-app/package-lock.json",
        ),
        edu_domain_suffix=edu_suffix,
    )


# ==============================================================================
# PURE SCANNING ENGINE (Dependency-Injected Policy, Flat Helpers, Zero Deep Nesting)
# ==============================================================================
SEVERITY_ORDER = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "INFO": 3}


def run_git(repo_root: Path, args: Sequence[str]) -> str:
    return subprocess.check_output(
        ["git", *args],
        cwd=str(repo_root),
        text=True,
        errors="ignore",
    )


def collect_repo_files(repo_root: Path) -> List[Path]:
    tracked = run_git(repo_root, ["ls-files"]).splitlines()
    untracked = run_git(
        repo_root, ["ls-files", "--others", "--exclude-standard"]
    ).splitlines()
    unique_rel = sorted({line.strip() for line in (*tracked, *untracked) if line.strip()})
    return [repo_root / rel for rel in unique_rel if (repo_root / rel).is_file()]


def scan_paths_and_secrets(
    repo_root: Path, files: Iterable[Path], policy: ScanPolicy
) -> List[ScanFinding]:
    findings: List[ScanFinding] = []
    skip_set = set(policy.skip_content_paths)

    for file_path in files:
        rel = file_path.relative_to(repo_root).as_posix()
        for rule in policy.blocked_path_rules:
            if rule.regex.search(rel):
                findings.append(
                    ScanFinding(rule.severity, rule.rule_id, rule.cwe, rel, rule.description)
                )

        if rel in skip_set:
            continue
        findings.extend(_scan_file_lines(file_path, rel, policy.secret_rules))

    return findings


def _scan_file_lines(
    file_path: Path, rel: str, rules: Tuple[PatternRule, ...]
) -> List[ScanFinding]:
    findings: List[ScanFinding] = []
    try:
        raw_bytes = file_path.read_bytes()
    except OSError as exc:
        findings.append(
            ScanFinding("INFO", "IO-001", "N/A", rel, f"Unable to read file: {exc}")
        )
        return findings

    # Skip binary assets cleanly
    if b"\x00" in raw_bytes[:2048]:
        return findings

    text = raw_bytes.decode("utf-8", errors="ignore")
    for lineno, line in enumerate(text.splitlines(), start=1):
        for rule in rules:
            if rule.regex.search(line):
                findings.append(
                    ScanFinding(
                        rule.severity,
                        rule.rule_id,
                        rule.cwe,
                        f"{rel}:{lineno}",
                        rule.description,
                    )
                )
    return findings


def scan_git_history(repo_root: Path, policy: ScanPolicy) -> List[ScanFinding]:
    findings: List[ScanFinding] = []

    env_commits = [
        line.strip()
        for line in run_git(
            repo_root,
            ["log", "--all", "--full-history", "--pretty=format:%h", "--", "**/.env", "**/.env.*", ".env"],
        ).splitlines()
        if line.strip()
    ]
    if env_commits:
        sample = ", ".join(env_commits[:5])
        findings.append(
            ScanFinding(
                "CRITICAL",
                "HIST-001",
                "CWE-540",
                "git-history",
                f"Historical .env file found in {len(env_commits)} commit(s): {sample}",
            )
        )

    pii_diff_commits = [
        line.strip()
        for line in run_git(
            repo_root,
            ["log", "--all", "-G", policy.edu_domain_suffix, "--pretty=format:%h"],
        ).splitlines()
        if line.strip()
    ]
    if pii_diff_commits:
        sample = ", ".join(pii_diff_commits[:5])
        findings.append(
            ScanFinding(
                "INFO",
                "HIST-002",
                "CWE-359",
                "git-history",
                f"Legacy .edu string appears in {len(pii_diff_commits)} historical commit diff(s): {sample}",
            )
        )

    header_lines = run_git(repo_root, ["log", "--all", "--format=%h %ae %ce"]).splitlines()
    edu_pat = re.compile(policy.edu_domain_suffix, re.IGNORECASE)
    pii_header_shas = [line.split()[0] for line in header_lines if edu_pat.search(line)]
    if pii_header_shas:
        sample = ", ".join(pii_header_shas[:5])
        findings.append(
            ScanFinding(
                "INFO",
                "HIST-003",
                "CWE-359",
                "git-history",
                f"Legacy .edu email in {len(pii_header_shas)} historical commit header(s): {sample}",
            )
        )

    return findings


def _find_python_undefined_symbols(tree: ast.AST) -> List[Tuple[int, str]]:
    defined = set(dir(builtins)) | {"__file__", "__name__", "__package__", "__spec__", "__doc__", "__cached__"}
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            defined.add(node.name)
        elif isinstance(node, ast.Import):
            for alias in node.names:
                defined.add(alias.asname or alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                defined.add(alias.asname or alias.name)
        elif isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            defined.add(node.id)
        elif isinstance(node, ast.arg):
            defined.add(node.arg)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            defined.add(node.name)

    return sorted(
        {
            (node.lineno, node.id)
            for node in ast.walk(tree)
            if isinstance(node, ast.Name)
            and isinstance(node.ctx, ast.Load)
            and node.id not in defined
        }
    )


def _audit_python_ast_calls(tree: ast.AST, rel: str) -> List[ScanFinding]:
    findings: List[ScanFinding] = []
    dangerous_calls = {"eval", "exec"}

    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue

        if isinstance(node.func, ast.Name) and node.func.id in dangerous_calls:
            findings.append(
                ScanFinding(
                    "HIGH",
                    "PY-AST-001",
                    "CWE-95",
                    f"{rel}:{node.lineno}",
                    f"Dynamic code execution call: {node.func.id}()",
                )
            )

        if isinstance(node.func, ast.Attribute):
            if node.func.attr in {"run", "Popen", "call", "check_output"}:
                for kw in node.keywords:
                    if kw.arg == "shell" and isinstance(kw.value, ast.Constant) and kw.value.value is True:
                        findings.append(
                            ScanFinding(
                                "HIGH",
                                "PY-AST-002",
                                "CWE-78",
                                f"{rel}:{node.lineno}",
                                "subprocess call with shell=True",
                            )
                        )
            if node.func.attr == "Redis":
                kw_names = {kw.arg for kw in node.keywords}
                if "socket_timeout" not in kw_names and "socket_connect_timeout" not in kw_names:
                    findings.append(
                        ScanFinding(
                            "MEDIUM",
                            "PY-AST-003",
                            "CWE-400",
                            f"{rel}:{node.lineno}",
                            "redis.Redis() missing socket_timeout / socket_connect_timeout",
                        )
                    )
    return findings


def scan_python_files(
    repo_root: Path, files: Iterable[Path], policy: ScanPolicy
) -> List[ScanFinding]:
    findings: List[ScanFinding] = []
    skip_set = set(policy.skip_content_paths)

    for file_path in files:
        if file_path.suffix != ".py":
            continue
        rel = file_path.relative_to(repo_root).as_posix()
        if rel in skip_set:
            continue

        findings.extend(_scan_file_lines(file_path, rel, policy.py_line_sast_rules))

        source = file_path.read_text(encoding="utf-8", errors="ignore")
        try:
            tree = ast.parse(source, filename=rel)
        except SyntaxError as exc:
            findings.append(
                ScanFinding("CRITICAL", "PY-SYNTAX", "N/A", f"{rel}:{exc.lineno}", f"SyntaxError: {exc.msg}")
            )
            continue

        for lineno, sym in _find_python_undefined_symbols(tree):
            findings.append(
                ScanFinding("HIGH", "PY-F821", "CWE-457", f"{rel}:{lineno}", f"Undefined symbol: {sym}")
            )
        findings.extend(_audit_python_ast_calls(tree, rel))

    return findings


def scan_frontend_files(
    repo_root: Path, files: Iterable[Path], policy: ScanPolicy
) -> Tuple[List[ScanFinding], List[str]]:
    findings: List[ScanFinding] = []
    route_inventory: List[str] = []
    ts_exts = {".ts", ".tsx", ".js", ".jsx", ".mjs"}

    for file_path in files:
        if file_path.suffix not in ts_exts:
            continue
        rel = file_path.relative_to(repo_root).as_posix()
        if rel.endswith("route.ts"):
            route_inventory.append(rel)
        findings.extend(_scan_file_lines(file_path, rel, policy.ts_sast_rules))

    return findings, sorted(route_inventory)


def scan_containers_and_iac(
    repo_root: Path, files: Iterable[Path], policy: ScanPolicy
) -> List[ScanFinding]:
    findings: List[ScanFinding] = []

    for file_path in files:
        rel = file_path.relative_to(repo_root).as_posix()
        name = file_path.name

        if name.startswith("Dockerfile"):
            findings.extend(_audit_dockerfile(file_path, rel))
        elif name.startswith("docker-compose") and file_path.suffix in {".yml", ".yaml"}:
            findings.extend(_audit_compose_file(file_path, rel, policy))

    return findings


def _audit_dockerfile(file_path: Path, rel: str) -> List[ScanFinding]:
    findings: List[ScanFinding] = []
    text = file_path.read_text(encoding="utf-8", errors="ignore")
    lines = text.splitlines()

    has_user = any(re.match(r"^\s*USER\s+", ln, re.IGNORECASE) for ln in lines)
    is_python = any("python" in ln.lower() for ln in lines if ln.strip().upper().startswith("FROM"))
    has_unbuf = "PYTHONUNBUFFERED" in text
    uses_latest = any(
        re.match(r"^\s*FROM\s+\S+:latest\b", ln, re.IGNORECASE) for ln in lines
    )

    if not has_user:
        findings.append(
            ScanFinding(
                "MEDIUM",
                "CTR-001",
                "CWE-250",
                rel,
                "No explicit USER directive (verify base image non-root default)",
            )
        )
    if is_python and not has_unbuf:
        findings.append(
            ScanFinding(
                "INFO",
                "CTR-002",
                "N/A",
                rel,
                "Python Dockerfile missing ENV PYTHONUNBUFFERED=1",
            )
        )
    if uses_latest:
        findings.append(
            ScanFinding(
                "INFO",
                "CTR-003",
                "CWE-1104",
                rel,
                "Base image uses mutable :latest tag (pin digest or minor version for prod)",
            )
        )

    dockerignore = file_path.parent / ".dockerignore"
    if not dockerignore.is_file():
        findings.append(
            ScanFinding(
                "HIGH",
                "CTR-004",
                "CWE-540",
                rel,
                f"Missing sibling .dockerignore in {file_path.parent.name}/",
            )
        )
    else:
        ignore_text = dockerignore.read_text(encoding="utf-8", errors="ignore")
        if ".env" not in ignore_text:
            findings.append(
                ScanFinding(
                    "HIGH",
                    "CTR-005",
                    "CWE-540",
                    dockerignore.name,
                    f"{file_path.parent.name}/.dockerignore does not exclude .env files",
                )
            )

    return findings


def _audit_compose_file(
    file_path: Path, rel: str, policy: ScanPolicy
) -> List[ScanFinding]:
    findings = _scan_file_lines(file_path, rel, policy.compose_rules)
    text = file_path.read_text(encoding="utf-8", errors="ignore")

    if "cap_drop" not in text:
        findings.append(
            ScanFinding("MEDIUM", "IAC-003", "CWE-250", rel, "Compose file missing cap_drop: ALL")
        )
    if "no-new-privileges" not in text:
        findings.append(
            ScanFinding("MEDIUM", "IAC-004", "CWE-250", rel, "Compose file missing no-new-privileges:true")
        )
    return findings


def inventory_host_tools(tools: Sequence[str]) -> Dict[str, str]:
    return {tool: (shutil.which(tool) or "NOT INSTALLED") for tool in tools}


def print_report(
    file_count: int,
    findings: List[ScanFinding],
    routes: List[str],
    tool_map: Dict[str, str],
) -> int:
    ordered = sorted(findings, key=lambda f: (SEVERITY_ORDER.get(f.severity, 99), f.location))
    counts = {sev: sum(1 for f in ordered if f.severity == sev) for sev in ("CRITICAL", "HIGH", "MEDIUM", "INFO")}

    print("=" * 72)
    print("FORRAD FULL-MONOREPO ZERO-TRUST SECURITY BASELINE REPORT")
    print("=" * 72)
    print(f"Files Scanned (Tracked + Untracked Non-Ignored): {file_count}")
    print(
        f"Findings -> CRITICAL: {counts['CRITICAL']} | HIGH: {counts['HIGH']} "
        f"| MEDIUM: {counts['MEDIUM']} | INFO: {counts['INFO']}"
    )
    print("-" * 72)

    if ordered:
        for item in ordered:
            print(f"[{item.severity:<8}] {item.rule_id:<10} ({item.cwe:<8}) {item.location}")
            print(f"           -> {item.message}")
    else:
        print("PASS: Zero findings detected across all five layers.")

    print("-" * 72)
    print(f"Next.js API Route Surface ({len(routes)} endpoints):")
    for r in routes:
        print(f"  - {r}")

    print("-" * 72)
    print("Host Security & Build Toolchain Availability:")
    for tool, path in tool_map.items():
        print(f"  - {tool:<10}: {path}")
    print("=" * 72)

    return 1 if (counts["CRITICAL"] > 0 or counts["HIGH"] > 0) else 0


def main() -> int:
    repo_root = Path.cwd()
    policy = build_default_policy()
    files = collect_repo_files(repo_root)

    findings: List[ScanFinding] = []
    findings.extend(scan_paths_and_secrets(repo_root, files, policy))
    findings.extend(scan_git_history(repo_root, policy))
    findings.extend(scan_python_files(repo_root, files, policy))
    ts_findings, routes = scan_frontend_files(repo_root, files, policy)
    findings.extend(ts_findings)
    findings.extend(scan_containers_and_iac(repo_root, files, policy))

    tool_map = inventory_host_tools(policy.host_security_tools)
    return print_report(len(files), findings, routes, tool_map)


if __name__ == "__main__":
    sys.exit(main())
