# Shared by deploy_all.sh and seed.sh. Written for bash 3.2, which macOS ships.
set -euo pipefail

# Git Bash on Windows: unless the tools are here too, continue in WSL.
case "$(uname -s)" in
  MINGW* | MSYS*)
    { command -v stellar && command -v jq; } >/dev/null ||
      exec wsl.exe -- bash "backend/contracts/scripts/$(basename "$0")" "$@"
    ;;
esac

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
export STELLAR_NETWORK=testnet
BOOK=backend/contracts/deployments/testnet.json
TXLOG=backend/contracts/deployments/txs.md

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
ERR=$TMP/err

say() { printf '▸ %s\n' "$*" >&2; }
die() {
  printf '✖ %s\n' "$*" >&2
  exit 1
}
need() { command -v "$1" >/dev/null || die "$1 is not installed. $2"; }

need stellar "See https://developers.stellar.org/docs/tools/cli/install-cli"
need jq "Install it with your package manager."

# book <jq path>: reads the address book
book() { jq -r "$1 // empty" "$BOOK" | tr -d '\r'; }

# save <jq path> <value>: writes one entry of the address book
save() {
  jq --arg value "$2" "$1 = \$value" "$BOOK" >"$TMP/book"
  cat "$TMP/book" >"$BOOK"
}

# wallet <role>: its address, or fails if this machine doesn't have it
wallet() { stellar keys address "payeeproof-$1" 2>/dev/null; }

# ensure_wallet <role>: its address, creating and funding it if needed
ensure_wallet() {
  wallet "$1" && return
  say "Create wallet payeeproof-$1"
  stellar keys generate "payeeproof-$1" --fund >/dev/null 2>"$ERR" || {
    tail -5 "$ERR" >&2
    stellar keys rm "payeeproof-$1" --force >/dev/null 2>&1 || true
    die "Could not create or fund payeeproof-$1. Run this again."
  }
  wallet "$1"
}

# view <contract> <function> [args]: result of a call without sending it
view() {
  local id=$1
  shift
  stellar contract invoke --id "$id" --source payeeproof-admin --send no -- "$@" \
    2>"$ERR" | tr -d '"'
}

# send <what it does> <stellar args>: sends a transaction, records it in
# txs.md and prints the result
send() {
  local label=$1 out hash
  shift
  say "$label"
  out=$(stellar "$@" 2>"$ERR") || {
    tail -8 "$ERR" >&2
    die "Failed: $label. Nothing is broken, so you can run this again."
  }
  hash=$(grep -oE '(transaction: |tx/)[0-9a-f]{64}' "$ERR" | tail -1 | grep -oE '[0-9a-f]{64}$') ||
    die "No transaction hash for: $label"
  ROW="| $(date -u '+%Y-%m-%d %H:%M') | $label | \`$hash\` | [view](https://stellar.expert/explorer/testnet/tx/$hash) |" \
    awk '{ print } /^\|---/ && !done { print ENVIRON["ROW"]; done = 1 }' "$TXLOG" >"$TMP/log"
  cat "$TMP/log" >"$TXLOG"
  printf '%s\n' "$out" | tail -1 | tr -d '"'
}

# invoke <what it does> <role> <contract> <function> [args]
invoke() {
  local label=$1 role=$2 id=$3
  shift 3
  send "$label" contract invoke --id "$id" --source "payeeproof-$role" -- "$@"
}
