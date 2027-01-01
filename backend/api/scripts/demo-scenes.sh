#!/usr/bin/env bash
# The four invoices a full demo needs, each with a number never used before.
#
#   pnpm -F @payeeproof/api demo:scenes
#
# Every one of them is emailed to the watched inbox and pays, or refuses to
# pay, without anybody clicking anything. They differ in what they force the
# agent to deal with:
#
#   1  clean          the ordinary case, end to end
#   2  tampered       the same invoice with the payout address swapped
#   3  euro supplier  a currency the treasury does not hold
#   4  small, last    by now the Stellar float is spent, so the dollars have
#                     to come from Ethereum before it can settle
#
# The amounts are small because scene 4 really does bridge real testnet USDC
# from Ethereum Sepolia, and that balance is finite. Nothing about the logic
# changes with the size of the number.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
OUT=${OUT:-$HOME/Desktop/payeeproof-demo/scenes}
PY="$ROOT/backend/worker/.venv/bin/python"
MAKE="$ROOT/backend/worker/python/make_invoice.py"

NORTHWIND="Northwind Components Ltd"
ORBITAL="Orbital Dynamics GmbH"

# Where the registry says each supplier's money goes, and one address that is
# nobody's. The attacker address comes from .env rather than being invented
# here: a made-up Stellar address fails its own checksum, the extractor
# correctly refuses to read it, and the fraud finding then says "no address
# found" instead of naming the account the attacker wanted paid.
env_of() { grep -E "^$1=" "$ROOT/.env" 2>/dev/null | cut -d= -f2- | tr -d '"'"'"' '; }
NW_DEST=${NW_DEST:-GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5}
OD_DEST=${OD_DEST:-GDF5RNSAH6EH6MGP5CZHIFQ525B3EOQMPEJYVN2ORB6ZIOBJJT66STZ2}
ATTACKER=${ATTACKER:-$(env_of DEMO_ATTACKER_DESTINATION)}
ATTACKER=${ATTACKER:-GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2}

cd "$ROOT/backend/api"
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
N1=$(n NW); N2=$(n NW); N3=$(n OD); N4=$(n NW)

# Scene 2 is scene 1 with one field changed, so it carries its own number:
# a tampered copy of an invoice that was already paid would be caught as a
# duplicate first, which proves a different thing.
"$PY" "$MAKE" "$OUT/1-clean-$N1.pdf"     "$N1" "5.00" USDC "$NW_DEST"  2027-02-28 "$NORTHWIND" >/dev/null
"$PY" "$MAKE" "$OUT/2-tampered-$N2.pdf"  "$N2" "5.00" USDC "$ATTACKER" 2027-02-28 "$NORTHWIND" >/dev/null
"$PY" "$MAKE" "$OUT/3-euro-$N3.pdf"      "$N3" "4.60" EURC "$OD_DEST"  2027-02-28 "$ORBITAL"   >/dev/null
"$PY" "$MAKE" "$OUT/4-crosschain-$N4.pdf" "$N4" "3.00" USDC "$NW_DEST" 2027-02-28 "$NORTHWIND" >/dev/null

printf '\n\033[1m  %s\033[0m\n\n' "$OUT"
printf '  1  %-16s  %9s  %s\n' "$N1" "5.00 USDC"  "clean, pays itself"
printf '  2  %-16s  %9s  %s\n' "$N2" "5.00 USDC"  "payout address swapped, blocked"
printf '  3  %-16s  %9s  %s\n' "$N3" "4.60 EURC"  "euro supplier, treasury holds none"
printf '  4  %-16s  %9s  %s\n' "$N4" "3.00 USDC"  "float spent, dollars come from Ethereum"
printf '\n\033[32m✓ email them to the watched inbox in that order\033[0m\n\n'
