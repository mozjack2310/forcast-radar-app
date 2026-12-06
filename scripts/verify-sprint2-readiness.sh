#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="${HOME}/forcast-radar-app"
BACKEND_DIR="${PROJECT_ROOT}/forrad-alerts"
FRONTEND_DIR="${PROJECT_ROOT}/forcast-radar-app"

echo "======================================================================"
echo " FORRAD V2: SPRINT 2 (SMART MAP & UPPER DECK) READINESS AUDIT (RHEL 10)"
echo "======================================================================"

echo "[1/4] Auditing Git Branch & Commit Baseline..."
cd "${PROJECT_ROOT}"
git status -sb
git log -n 1 --oneline

echo ""
echo "[2/4] Auditing Sprint 1 Backend Pytest Baseline (Python 3.12)..."
cd "${BACKEND_DIR}"
if [ -f "venv/bin/activate" ]; then
    source venv/bin/activate
fi
PYTHONPATH=. pytest -v tests/test_sprint1_schemas_and_fetcher.py

echo ""
echo "[3/4] Auditing Frontend TypeScript AST Baseline..."
cd "${FRONTEND_DIR}"
npx tsc --noEmit
echo "TypeScript AST Check: PASS (Exit Code 0)"

echo ""
echo "[4/4] Inspecting Sprint 2 Target Artifacts (Map & Upper 2/3 Dashboard)..."
TARGET_FILES=(
    "hooks/useAlertStream.ts"
    "hooks/useMapResilience.ts"
    "store/useWeatherStore.ts"
    "store/useRadarPlaybackStore.ts"
    "app/components/RadarMap.tsx"
    "app/components/CurrentConditionsCard.tsx"
    "app/components/Navbar.tsx"
    "tokens/forrad-tokens.json"
)

for rel_path in "${TARGET_FILES[@]}"; do
    if [ -f "${FRONTEND_DIR}/${rel_path}" ]; then
        echo "  [PRESENT] ${rel_path}"
    else
        echo "  [MISSING - SPRINT 2 TARGET] ${rel_path}"
    fi
done

echo "======================================================================"
echo " AUDIT COMPLETE: Ready to execute Sprint 2 Implementation."
echo "======================================================================"
