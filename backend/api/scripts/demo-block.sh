#!/usr/bin/env bash
# Gate B7 / CP2 proof: run the real pipeline over both demo invoices and show
# that the tampered copy is refused.
#
#   pnpm -F @payeeproof/api demo:block
#
# Needs Postgres, Redis, the API (USE_FIXTURES=false) and the worker running.
set -uo pipefail

BASE="${API_BASE:-http://localhost:3001/api/v1}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
CLEAN="$ROOT/backend/fixtures/invoices/northwind-clean.pdf"
TAMPERED="$ROOT/backend/fixtures/invoices/northwind-tampered.pdf"

for f in "$CLEAN" "$TAMPERED"; do
  [ -f "$f" ] || { echo "missing $f — run the invoice generator first"; exit 1; }
done

upload() {
  curl -s -F "file=@$1;type=application/pdf" "$BASE/invoices" |
    python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["invoiceId"])'
}

wait_settled() {
  for _ in $(seq 1 60); do
    s="$(curl -s "$BASE/invoices/$1" |
      python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["status"])' 2>/dev/null)"
    case "$s" in VERIFIED|BLOCKED|EXTRACTION_FAILED) echo "$s"; return 0;; esac
    sleep 1
  done
  echo "TIMEOUT"
}

show() {
  curl -s "$BASE/invoices/$1" | python3 -c '
import json, sys
d = json.load(sys.stdin)["data"]
print("    number      ", d["invoiceNumber"])
print("    amount      ", d["amountMinor"], "(" + str(d["currency"]) + ")")
print("    pays to     ", d["beneficiary"])
print("    hash        ", (d["invoiceHash"] or "-")[:32] + "...")
for f in d["findings"]:
    print("    [" + f["severity"] + "]", f["code"])
    print("        registry says :", f["expected"])
    print("        invoice says  :", f["observed"])
'
}

echo "▸ uploading the legitimate invoice"
C="$(upload "$CLEAN")"; CS="$(wait_settled "$C")"
echo "  status: $CS"; show "$C"

echo
echo "▸ uploading the tampered copy — same supplier, same amount, attacker's address"
T="$(upload "$TAMPERED")"; TS="$(wait_settled "$T")"
echo "  status: $TS"; show "$T"

echo
# Assert the REASON, not just the status. "BLOCKED for some other reason" is a
# false pass: it would hide a broken supplier match behind a green result.
CODE="$(curl -s "$BASE/invoices/$T" | python3 -c '
import json, sys
fs = json.load(sys.stdin)["data"]["findings"]
blocks = [f["code"] for f in fs if f["severity"] == "BLOCK"]
print(blocks[0] if blocks else "NONE")
')"

fail=0
[ "$CS" = "VERIFIED" ] || { echo "  FAIL clean invoice is $CS, expected VERIFIED"; fail=1; }
[ "$TS" = "BLOCKED" ]  || { echo "  FAIL tampered invoice is $TS, expected BLOCKED"; fail=1; }
[ "$CODE" = "BENEFICIARY_MISMATCH" ] || {
  echo "  FAIL tampered invoice blocked as $CODE, expected BENEFICIARY_MISMATCH"; fail=1; }

if [ "$fail" -eq 0 ]; then
  echo "CP2 OK — legitimate invoice payable; tampered copy refused as BENEFICIARY_MISMATCH."
else
  echo "CP2 FAILED"
  exit 1
fi
