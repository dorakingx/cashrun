#!/bin/bash
# Save an API key into the macOS Keychain through a macOS dialog with a hidden input field.
# The key is never shown, never written to a file, never put on a command line or in history.
# Usage: bash scripts/save-key.sh [COINGECKO_API_KEY|JUPITER_API_KEY]
set -u
name="${1:-COINGECKO_API_KEY}"
val=$(osascript -e "display dialog \"CashRun: paste your ${name} here (Cmd+V), then click Save.\" default answer \"\" with hidden answer buttons {\"Cancel\", \"Save\"} default button \"Save\" with title \"Save API key to Keychain\"" -e 'text returned of result' 2>/dev/null) || { echo "Cancelled. Nothing saved."; exit 1; }
val="$(printf '%s' "$val" | tr -d '[:space:]')"
if [ -z "$val" ]; then echo "Nothing was pasted. Nothing saved."; exit 1; fi
case "$val" in *\"*|*\\*) echo "Unexpected characters in the key. Nothing saved."; exit 1;; esac
printf 'add-generic-password -U -a "%s" -s "%s" -w "%s"\n' "$USER" "$name" "$val" | security -i >/dev/null 2>&1
unset val
if n=$(security find-generic-password -a "$USER" -s "$name" -w 2>/dev/null | tr -d '\n' | wc -c | tr -d ' ') && [ "$n" -gt 0 ]; then
  echo "Saved: $name ($n characters)."
  osascript -e "display notification \"$name saved ($n characters)\" with title \"CashRun\"" >/dev/null 2>&1 || true
else
  echo "Not saved. Run again."
fi
