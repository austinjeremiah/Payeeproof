#!/usr/bin/env bash
# Make a batch of demo invoices, each with an invoice number never used before.
#
#   pnpm -F @payeeproof/api demo:pdfs        # 5 clean + 5 tampered
#   COUNT=10 pnpm -F @payeeproof/api demo:pdfs
#
# An invoice number can only be paid once — the registry refuses a second
# submission of the same one as DUPLICATE_INVOICE, which is the whole point of
# an invoice registry. So practising needs fresh numbers, not fresh copies.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
OUT=${OUT:-$HOME/Desktop/payeeproof-demo}
COUNT=${COUNT:-5}
PY="$ROOT/backend/worker/.venv/bin/python"
MAKE="$ROOT/backend/worker/python/make_invoice.py"

# The address the supplier registry holds, and one that is not it.
REGISTERED=${REGISTERED:-GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5}
ATTACKER=${ATTACKER:-GCKFBEIYTKP6RJGWLOUQBCGFHIVVY6OUQ6DMKRZOIFBUCS7CRAMUXBTB}
AMOUNT=${AMOUNT:-5,000.00}

mkdir -p "$OUT"
rm -f "$OUT"/clean-*.pdf "$OUT"/FRAUD-*.pdf

printf '\n\033[1m▸ writing %s pairs to %s\033[0m\n\n' "$COUNT" "$OUT"
for i in $(seq 1 "$COUNT"); do
  NUM="NW-2026-$(( RANDOM % 9000 + 1000 ))"
  # The pair differs in exactly one field: where the money goes.
  "$PY" "$MAKE" "$OUT/clean-$i-$NUM.pdf"  "$NUM" "$AMOUNT" USDC "$REGISTERED" 2027-01-28 >/dev/null
  "$PY" "$MAKE" "$OUT/FRAUD-$i-$NUM.pdf"  "$NUM" "$AMOUNT" USDC "$ATTACKER"   2027-01-28 >/dev/null
  printf '    %-2s  %s\n' "$i" "$NUM"
done

printf '\n\033[32m✓ %s pairs ready. Upload a clean one, then its FRAUD twin.\033[0m\n\n' "$COUNT"
