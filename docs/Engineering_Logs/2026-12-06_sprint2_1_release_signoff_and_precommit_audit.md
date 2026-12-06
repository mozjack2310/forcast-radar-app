---
title: "Sprint 2.1 Full-Stack Stabilization Sign-Off & Pre-Commit Security Audit"
date: 2026-12-06
author: "Lead DevSecOps Engineer"
tags: [sprint-2, release-signoff, nextjs-15, fastapi, weather-proxy, podman, quadlet, devsecops, rhel10]
status: "Ready for Commit"
phase: "Sprint 2.1 Closure"
---

## 1. Verified Dual-Stack Runtime Architecture (`DESKTOP-HFMIPUR`, RHEL 10 WSL2)
All `8` containers verified online and isolated post-reboot:
* **Systemd Quadlet Edge Stack (Untouched)**: `forrad-redis`, `forrad-edge` (`8000/tcp`), `forrad-cloudflared` (`https://forradwx.app`).
* **Application Compose Stack (`forrad-net-v2`)**: `forrad_nextjs_gateway` (`127.0.0.1:3000`), `forrad_alerts_api` (`127.0.0.1:8001`), `forrad_weather_proxy` (internal `5000/tcp`), `forrad-nomads-daemon` (internal `5001/tcp`), `forrad_redis` (internal `6379/tcp`).

## 2. Completed Sprint 2.1 Remediations & Verification Gates
* **Frontend & BFF (`forcast-radar-app/`)**:
  * Eliminated Webpack Chunk 7088 circular barrel self-import (`RangeError: Maximum call stack size exceeded`) by consolidating canonical `RadarMap.tsx` into `app/components/RadarMap.tsx` with `MapErrorBoundary`.
  * Removed duplicate SSE `EventSource` leak in `AlertToast.tsx`, docked the 5-category (`All`, `Warnings`, `Watches`, `Advisories`, `Statements`) scrollable alert feed inside the right grid column with `shrink-0` card guards, and fixed pointer-capture `✕` dismissal in `FloatingAlertDetails.tsx`.
  * Resolved React Fiber phantom county badges in `AlertSidebar.tsx` via composite keys + `Set` deduplication, removed fabricated wall-clock expiry timestamps, wired live `Socket: LIVE` telemetry into `TelemetryRail.tsx`, and deployed dedicated `/api/outlook` (`NWS-BMX` 7-day gridpoints + Open-Meteo fallback).
  * Passed `10/10` Sprint 2 contract gates (`scripts/verify_sprint2_contracts.mjs`) and `npx tsc --noEmit` (Exit Code `0`).
* **Alerts & Telemetry API (`forrad-alerts/`)**:
  * Fixed Pydantic v2 `int_from_float` rejection on fractional KBHM relative humidity (`round(float(rh))`), restoring live `NWS LIVE (KBHM)` telemetry (`69.1°F`, `90%` RH, `29.94 inHg`, `Cloudy`).
  * Added null-safe JSON extraction, `follow_redirects=True`, env-injected `NWS_USER_AGENT`, `forrad-alerts/pytest.ini` (`12/12` pytest passed), `PYTHONUNBUFFERED=1`, and `.env*` exclusion in `forrad-alerts/.dockerignore` (CWE-540).
* **Hardware Matrix Proxy (`weather-proxy/`)**:
  * Resolved both undefined AST symbols (`degrees_to_compass`, `shorten_forecast`) with data-isolated lookup tables, sanitized uncached error payloads to `HTTP 502` (CWE-209), scoped `CORS(app)` to `ALLOWED_ORIGINS` (CWE-942), added `3s` Redis timeouts (CWE-400), and added `weather-proxy/.dockerignore`.
  * Verified `0` undefined AST symbols, `3/3` container-boundary `test_weather.py` tests, live `/api/nws-data` (`Success (Live NWS Fetch)` -> `Cache Hit`), and internal `/api/matrix` (`HTTP 200`).
* **Runtime & Host Hygiene**:
  * Enabled `init: true` (`catatonit` PID 1) and `PYTHONUNBUFFERED=1` in `docker-compose.yml`.
  * Verified negative security probes: `/api/debug/redis` (`HTTP 403 Forbidden`, CWE-489) and `/api/forecast?lat=999&lon=0` (`HTTP 400 Bad Request`).
  * Reclaimed `9.62 GB` of dangling Podman layers and compacted `L:\WSL\RHEL10\ext4.vhdx` (`37.57 GB` -> `26.25 GB`, bringing `WSL (L:)` to `15.63 GB` free).
