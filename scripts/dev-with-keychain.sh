#!/bin/bash
# Run a command with API keys taken from the macOS Keychain (values never printed).
# Missing items are simply skipped: the app then runs keyless / sample-only.
set -euo pipefail
set +x
for name in COINGECKO_API_KEY JUPITER_API_KEY SOLANA_RPC_URL; do
  if [ -z "${!name:-}" ] && command -v security >/dev/null 2>&1; then
    if val=$(security find-generic-password -a "$USER" -s "$name" -w 2>/dev/null) && [ -n "$val" ]; then
      export "$name=$val"
      echo "[keys] $name: loaded from Keychain" >&2
    else
      echo "[keys] $name: not set (keyless/default)" >&2
    fi
  fi
done
exec npx "$@"
