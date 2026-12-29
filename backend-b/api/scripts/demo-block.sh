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
CLEAN="$ROOT/fixtures/invoices/northwind-clean.pdf"
TAMPERED="$ROOT/fixtures/invoices/northwind-tampered.pdf"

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
if [ "$CS" = "VERIFIED" ] && [ "$TS" = "BLOCKED" ]; then
  echo "CP2 OK — the legitimate invoice is payable, the tampered copy is refused."
else
  echo "CP2 FAILED — expected VERIFIED/BLOCKED, got $CS/$TS"
  exit 1
fi
