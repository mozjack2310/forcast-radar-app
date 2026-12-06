---
title: "Sprint 2.1 Pre-Commit Security Closure: PII Scrubbing & Debug Simulator Production Gate (CWE-489)"
date: 2026-12-06
author: "Lead DevSecOps Engineer"
tags: [devsecops, pre-commit, pii, cwe-489, weather-proxy, nextjs-15, git, rhel10]
status: "Verified"
phase: "Sprint 2.1 Release Closure"
---

## 1. Pre-Commit Audit Findings (42 Files Scanned)
1. **Personal Contact PII (`weather-proxy/weather_proxy.py:214`)**: Automated secret/PII scan flagged a hardcoded personal `.edu` address (`[REDACTED_PERSONAL_EMAIL]`) inside the `/nws-data` `User-Agent` header.
2. **Active Debug Code in Production (`forcast-radar-app/app/components/DebugAlertButton.tsx`, MITRE CWE-489)**: Component rendered the synthetic Tornado Warning injector unconditionally at `z-[5000]` with no `NODE_ENV` guard and frozen module-load timestamps.
3. **`.gitignore` Verification**: Confirmed `.env`, `forcast-radar-app/.env.local`, `forrad-alerts/.env`, and `weather-proxy/.env` are all explicitly ignored prior to staging.

## 2. Remediations & Final Release Gates
* **PII Scrub (`weather-proxy/weather_proxy.py`)**: Replaced hardcoded personal `.edu` string with environment-configurable `NWS_USER_AGENT` defaulting to RFC 9110 role address `ForRadWeatherApp/2.1 (https://forradwx.app; ops@forradwx.app)`.
* **Production Gate (`DebugAlertButton.tsx`)**: Added `IS_DEBUG_SIMULATOR_ENABLED` (`process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ENABLE_ALERT_SIMULATOR === "true"`), dynamic click-time timestamp generation (`buildSyntheticTornadoAlert()`), and an automated regression check in `scripts/verify_sprint2_contracts.mjs`.
* **Verification**: Re-ran Zero-Trust secret/PII scanner across all modified and untracked files including engineering logs (`0` findings), Python AST undefined-symbol audit (`0`), frontend `10/10` contracts + `tsc --noEmit` (`0`), backend `12/12` `pytest` (`1.52s`), layer-cached container rebuilds, and live post-scrub smoke probes (`/api/nws-data` `200 OK`, `/api/debug/redis` `403 Forbidden`).
