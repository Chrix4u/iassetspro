#!/usr/bin/env bash
# Run only in the owner's private root terminal. No live installation.
set -euo pipefail
set +x
umask 077
[[ $EUID == 0 && -t 0 && -t 1 ]] || { echo 'Private interactive root terminal required.' >&2; exit 1; }
mode=${1:-}; root=${2:-}; scope=${3:-}
cd "$(dirname "${BASH_SOURCE[0]}")/.."
trap 'unset password confirmation factor' EXIT
if [[ $mode == prepare && $# == 3 ]]; then
  read -r -s -p 'New independent authorization password (8+ characters, at least 8 distinct): ' password; printf '\n'
  read -r -s -p 'Confirm independent authorization password: ' confirmation; printf '\n'
  printf '%s\0%s' "$password" "$confirmation" | /usr/local/bin/bun --no-env-file scripts/stage-vendor-owner-broker.ts prepare "$root" "$scope"
elif [[ $mode == activate && $# == 2 ]]; then
  read -r -s -p 'Independent authorization password: ' password; printf '\n'
  read -r -s -p 'Current six-digit independent authenticator code: ' factor; printf '\n'
  printf '%s\0%s' "$password" "$factor" | /usr/local/bin/bun --no-env-file scripts/stage-vendor-owner-broker.ts activate "$root"
else
  echo 'Usage: stage-vendor-owner-broker-interactive.sh prepare PRIVATE_EMPTY_DIR REVIEWED_SCOPE_JSON | activate PRIVATE_STAGING_DIR' >&2; exit 2
fi
