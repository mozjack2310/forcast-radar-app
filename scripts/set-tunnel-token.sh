#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${HOME}/forcast-radar-app/.env"

if [[ $# -eq 0 ]]; then
    echo "Usage: $0 \"<paste copied cloudflared command or eyJ... token>\""
    exit 1
fi

RAW_INPUT="$*"

# Extract strictly the eyJ... Base64 token (works with Windows, Docker, or raw token copies)
CLEAN_TOKEN=$(echo "${RAW_INPUT}" | sed -E 's/.*(eyJ[A-Za-z0-9_=-]+).*/\1/' | tr -d '[:space:]"'\''')

python3 - "${CLEAN_TOKEN}" << 'PYEOF'
import base64
import json
import sys

token = sys.argv[1]
try:
    padded = token + "=" * ((4 - len(token) % 4) % 4)
    decoded = json.loads(base64.b64decode(padded).decode("utf-8"))
    if not all(k in decoded for k in ("a", "t", "s")):
        print("[FAIL] Decoded JSON missing ('a', 't', 's') keys.")
        sys.exit(1)
    print(f"[PASS] Verified token for Tunnel ID: {decoded['t']} (Length: {len(token)} chars)")
except Exception as exc:
    print(f"[FAIL] Could not decode Base64 token: {exc}")
    sys.exit(1)
PYEOF

if grep -q "^CLOUDFLARE_TUNNEL_TOKEN=" "${ENV_FILE}"; then
    sed -i "s|^CLOUDFLARE_TUNNEL_TOKEN=.*|CLOUDFLARE_TUNNEL_TOKEN=${CLEAN_TOKEN}|" "${ENV_FILE}"
else
    echo "CLOUDFLARE_TUNNEL_TOKEN=${CLEAN_TOKEN}" >> "${ENV_FILE}"
fi

echo "[SUCCESS] Saved CLOUDFLARE_TUNNEL_TOKEN directly to disk in ${ENV_FILE}"
