---
title: "Checkpoint Release: Monorepo Security Baseline, 0-Critical Frontend SCA, & Tactical Radar GIS Upgrade"
date: 2026-12-06
author: "Lead DevSecOps Engineer"
tags: [devsecops, sca, nextjs-15, leaflet, gis, ray-casting, ui-ux, rhel10]
status: "Verified"
phase: "Pre-Sprint 2.2 Security & Radar GIS Checkpoint"
---

## 1. Security & SCA Remediation Summary
* **Full-Monorepo Baseline Auditor (`scripts/scan-monorepo.py`)**: Deployed a 5-layer zero-dependency auditor covering full-tree secrets/PII, Git history archaeology, Python AST/SAST, frontend TS/JS SAST + route inventory, and container/Compose IaC checks.
* **Historical `.env` Forensics (`HIST-001`)**: Audited commits `b8ce682` and `ebe3fcf` safely via redacted key inspection; confirmed `.env` contained strictly one non-secret `NWS_USER_AGENT` key (`len=52`) and zero credentials or tokens.
* **Frontend SCA (`0 Critical` Runtime CVEs)**: Updated `eslint` from exact `8.45.0` to `^8.57.1` to prevent `ERESOLVE` downgrades and executed non-breaking `npm audit fix`, upgrading `next` to `15.5.29` and `postcss` to `8.5.34` (`npm audit --omit=dev` reduced from `22` / `2 critical` to `8` / `0 critical`).
* **Next.js Image Optimizer Lockdown (`next.config.js`)**: Confirmed zero `next/image` usage across the frontend and enabled `images: { unoptimized: true }`, disabling unused `/_next/image` transcoding and removing stale `images.unsplash.com` remote patterns.

## 2. Live Outbreak Radar GIS & UX Upgrades (`Dockerfile` & `docker-compose.yml` Unmodified)
* **5 Meteorological Leaflet Panes (`lib/alertSpatialStack.ts` + `RadarMap.tsx`)**: Physically isolated vector layers by threat priority (`pane-tor: 450`, `pane-svr: 440`, `pane-flood: 430`, `pane-advisory: 420`, `pane-watch: 410`) with area-descending secondary sorting so Tornado Warnings are never occluded by broader Flash Flood Warnings or Watches.
* **Ray-Casting Point-in-Polygon Overlap Cycler**: Replaced direct polygon selection with bounded RFC 7946 `[lon, lat]` overlap hit-testing (`resolveOverlappingClick`) paired with a bottom-left `Layer X/Y — Next Layer` switcher pill.
* **Tactical Viewport Reset & Styling Fixes**: Added a `stopPropagation`-guarded `Reset View` button (`KBHM` recenter + selection clear), stripped Chromium's default SVG `.leaflet-interactive:focus` outline, and added high-contrast `.leaflet-tooltip.forrad-map-tooltip` styling in `app/globals.css`.

## 3. Verification Proofs
* Passed `5/5` geospatial assertions (`scripts/test_alert_spatial_stack.mjs`), `10/10` Sprint 2 contracts (`scripts/verify_sprint2_contracts.mjs` with scoped `RADAR_SPATIAL_CONTRACTS`), and `npx tsc --noEmit` (Exit Code `0`).
* Layer-cached rebuild of `forcast-radar-app` verified `8/8` containers online, `/api/telemetry` `HTTP 200` with security headers, `/api/debug/redis` `HTTP 403 Forbidden`, and live browser outbreak verification (`15–16` concurrent NWS hazards).
