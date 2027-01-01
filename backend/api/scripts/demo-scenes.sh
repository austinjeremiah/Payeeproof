#!/usr/bin/env bash
# The three invoices a demo needs.
#
#   pnpm -F @payeeproof/api demo:scenes
#
#   1  upload    a clean invoice, paid from what the treasury already holds
#   2  email     the same invoice with the payout address swapped, refused
#   3  email     a euro invoice the treasury can fund in neither the right
#                currency nor on the right chain
#
# The third is the point. Being short of euros and being short on Stellar are
# two different problems, and showing them on two invoices makes each look
# like a feature that was switched on. On one invoice the agent has to work
# out that the gap is in euros, that what it can fetch is dollars, how many
# dollars those euros cost, fetch exactly that, and only then buy them. That
# is a treasury deciding something rather than a pipeline running.
#
# Amounts are small because scene 3 burns real testnet USDC on Ethereum and
# that balance is finite. None of the logic changes with the size.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
OUT=${OUT:-$HOME/Desktop/payeeproof-demo/scenes}
PY="$ROOT/backend/worker/.venv/bin/python"
MAKE="$ROOT/backend/worker/python/make_invoice.py"

NORTHWIND="Northwind Components Ltd"
ORBITAL="Orbital Dynamics GmbH"

env_of() { grep -E "^$1=" "$ROOT/.env" 2>/dev/null | cut -d= -f2- | tr -d '"'"'"' '; }
NW_DEST=${NW_DEST:-GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5}
OD_DEST=${OD_DEST:-GDF5RNSAH6EH6MGP5CZHIFQ525B3EOQMPEJYVN2ORB6ZIOBJJT66STZ2}
ATTACKER=${ATTACKER:-$(env_of DEMO_ATTACKER_DESTINATION)}
ATTACKER=${ATTACKER:-GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2}

cd "$ROOT/backend/api"
# A Stellar address carries a checksum and the extractor refuses one that
# fails it, correctly. An invented address therefore produces a fraud finding
# reading "no address found" instead of naming the account the attacker
# wanted paid, which is the whole point of scene 2.
check() {
  node -e '
    const { StrKey } = require("@stellar/stellar-sdk");
    if (!StrKey.isValidEd25519PublicKey(process.argv[1])) process.exit(1);
  ' "$1" || { printf '\033[31m✗ %s is not a valid Stellar address: %s\033[0m\n' "$2" "$1" >&2; exit 1; }
}
check "$NW_DEST" "Northwind's registered address"
check "$OD_DEST" "Orbital's registered address"
check "$ATTACKER" "the attacker address"

mkdir -p "$OUT"
rm -f "$OUT"/*.pdf

n() { echo "$1-2027-$(( RANDOM % 9000 + 1000 ))"; }
N1=$(n NW); N2=$(n NW); N3=$(n OD)

"$PY" "$MAKE" "$OUT/1-upload-$N1.pdf"    "$N1" "5.00" USDC "$NW_DEST"  2027-02-28 "$NORTHWIND" >/dev/null
"$PY" "$MAKE" "$OUT/2-fraud-$N2.pdf"     "$N2" "5.00" USDC "$ATTACKER" 2027-02-28 "$NORTHWIND" >/dev/null
"$PY" "$MAKE" "$OUT/3-euro-$N3.pdf"      "$N3" "4.60" EURC "$OD_DEST"  2027-02-28 "$ORBITAL"   >/dev/null

printf '\n\033[1m  %s\033[0m\n\n' "$OUT"
printf '  1  upload  %-16s %9s  %s\n' "$N1" "5.00 USDC" "pays from what is on hand"
printf '  2  email   %-16s %9s  %s\n' "$N2" "5.00 USDC" "address swapped, refused"
printf '  3  email   %-16s %9s  %s\n' "$N3" "4.60 EURC" "wrong currency AND wrong chain"
printf '\n\033[32m✓ run demo:float first, then go in that order\033[0m\n\n'
