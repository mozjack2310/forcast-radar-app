---
title: "Full-Monorepo Zero-Trust Security Baseline Report & Triage Matrix (Pre-Sprint 2.2)"
date: 2026-12-06
author: "Lead DevSecOps Engineer"
tags: [devsecops, sast, sca, iac, git-history, cwe-540, cwe-209, cwe-942, rhel10]
status: "In Remediation"
phase: "Monorepo Security Hardening Gate"
---

## 1. Baseline Scan Telemetry (`scripts/scan-monorepo.py` & `npm audit --omit=dev`)
* **Repository Scope**: `117` tracked and non-ignored files across `forcast-radar-app/`, `forrad-alerts/`, `nomads-backend/`, `weather-proxy/`, `scripts/`, and `docs/`.
* **Static & IaC Findings**: `1` CRITICAL, `9` HIGH (`8` confirmed + `1` `__file__` dunder false positive in `sync_tokens.py`), `7` MEDIUM, `7` INFO.
* **Production Frontend SCA (`npm audit --omit=dev`)**: `22` vulnerabilities (`14` moderate, `6` high, `2` critical — notably `next <=16.3.0-preview.10` and `cross-spawn`, plus `eslint` build tooling misclassified inside `dependencies`).

## 2. Prioritized Remediation Backlog
1. **P0 — Historical `.env` Forensics (`HIST-001`, CWE-540)**: Commits `ebe3fcf` and `b8ce682` contain historical `.env` entries. Conducting redacted key audit to confirm rotation requirements prior to any history rewrite.
2. **P0 — Frontend Runtime CVE Patching**: Previewing non-breaking `npm audit fix` (avoiding `--force` breaking `eslint@10` bump) and relocating lint/build packages (`eslint`, `eslint-config-next`, `typescript`, `@types/*`) from `dependencies` to `devDependencies`.
3. **P1 — Cross-Service Code & Container Hardening**:
   * `nomads-backend/`: Add `.dockerignore` (CWE-540), restrict wildcard `CORS(app)` in `nomads_daemon.py:9` (CWE-942), add `PYTHONUNBUFFERED=1` and non-root `USER` verification.
   * `weather-proxy/weather_proxy.py:209`: Sanitize remaining raw `str(e)` client payload leak (CWE-209).
   * `forrad-alerts/` & `README.md`: Replace remaining hardcoded personal `.edu` strings (`README.md:25`, `alert_daemon.py:16`, `nws_fetcher.py:19`), add Redis socket timeouts (`alert_daemon.py:21`), and add `follow_redirects=True` + timeout (`nws_fetcher.py:56`).
   * `docker-compose.dev.yml`: Pin host port binds to `127.0.0.1:` (Lines 13, 42) and add `cap_drop: ALL` / `no-new-privileges:true`.
4. **P2 — Attack Surface & SAST Expansion**: Audit potential duplicate/shadow routes (`/api/alerts/stream`, `/api/telemetry/current`) and expand `scripts/run-sast.sh` beyond `forrad-alerts/app` to cover all Python services.
