#!/usr/bin/env bash
set -euo pipefail

cd "${HOME}/forcast-radar-app"

echo "=================================================================="
echo " 1. Verifying Cloudflared Token Format in .env"
echo "=================================================================="
if [[ -x "./scripts/verify-tunnel-token.sh" ]]; then
    ./scripts/verify-tunnel-token.sh
else
    echo "[WARN] verify-tunnel-token.sh not found, skipping token check."
fi

echo ""
echo "=================================================================="
echo " 2. Starting / Refreshing ForRad Zero-Trust Container Stack"
echo "=================================================================="
docker compose up -d

sleep 4

echo ""
echo "=================================================================="
echo " 3. Auditing Container Logs (forrad-cloudflared)"
echo "=================================================================="
docker logs --tail 15 forrad-cloudflared || true

echo ""
echo "=================================================================="
echo " 4. Auditing Live Public Edge (forradwx.app & forradwx.com)"
echo "=================================================================="
if [[ -x "./scripts/verify-cloudflare-edge.sh" ]]; then
    ./scripts/verify-cloudflare-edge.sh
fi
