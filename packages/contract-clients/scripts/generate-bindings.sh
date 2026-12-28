#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."

NETWORK=testnet
OUT=packages/contract-clients/src/generated
mkdir -p "$OUT"

jq -r '.ours | to_entries[] | select(.value | startswith("TODO_") | not) | "\(.key) \(.value)"' \
  contracts/deployments/testnet.json |
while read -r name id; do
  echo "→ bindings for $name ($id)"
  stellar contract bindings typescript \
    --network "$NETWORK" \
    --contract-id "$id" \
    --output-dir "$OUT/$name" \
    --overwrite
done
echo "done. re-export the new modules from src/index.ts"
