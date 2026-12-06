#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
    echo "Usage: $0 <file1.md> [file2.md ...]"
    exit 1
fi

for TARGET_FILE in "$@"; do
    if [[ ! -f "${TARGET_FILE}" ]]; then
        echo "[WARN] File not found: ${TARGET_FILE}"
        continue
    fi

    # Normalize line endings to POSIX LF and scrub Tier 2/3 identifiers in-place
    sed -i \
        -e 's/\r$//' \
        -e 's/8b678ca4ffea16ea1650ff7b0ce9aed8/<REDACTED_CF_ACCOUNT_ID>/gI
        -e 's/052535487590/<REDACTED_AWS_ACCOUNT_ID>/g'' \
        -e 's/7khr855c9p@privaterelay\.appleid\.com/<REDACTED_RELAY_EMAIL>/gI' \
        -e 's/Brendon[[:space:]]\+Garner/<REDACTED_ENGINEER_NAME>/gI' \
        -e 's/AKIA[0-9A-Z]\{16\}/<REDACTED_AWS_KEY_ID>/g' \
        "${TARGET_FILE}"

    echo "[SANITIZED] ${TARGET_FILE}"
done
