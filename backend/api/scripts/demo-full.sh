#!/usr/bin/env bash
# The whole Backend B story, end to end, printing every transaction hash.
#
#   pnpm -F @payeeproof/api demo:full
#
# Needs Postgres, Redis, the API and the worker running (pnpm demo gives you
# all four). Requires USE_FIXTURES=false.
set -uo pipefail

BASE="${API_BASE:-http://localhost:3001/api/v1}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
EXPLORER="https://stellar.expert/explorer/testnet/tx"

step() { printf '\n\033[1;36m%s\033[0m\n' "$1"; }
tx()   { [ -n "${1:-}" ] && [ "$1" != "null" ] && printf '   tx %s\n   %s/%s\n' "$1" "$EXPLORER" "$1"; }

jqf() { python3 -c "import json,sys;d=json.load(sys.stdin);print(eval('d'+sys.argv[1]) if d.get('ok') else 'ERR:'+d['error']['code'])" "$1"; }

upload() {
  curl -s -F "file=@$1;type=application/pdf" "$BASE/invoices" |
    python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["invoiceId"])'
}
settled() {
  for _ in $(seq 1 60); do
    s="$(curl -s "$BASE/invoices/$1" | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["status"])' 2>/dev/null)"
    case "$s" in VERIFIED|BLOCKED|EXTRACTION_FAILED) echo "$s"; return;; esac
    sleep 1
  done
  echo TIMEOUT
}

step "0. A fresh invoice pair for this run"
RUNDIR="$(mktemp -d)"
trap 'rm -rf "$RUNDIR"' EXIT
RUN="$(curl -sf -X POST "$BASE/demo/reset")" || {
  echo "   could not make the demo invoices: $(curl -s -X POST "$BASE/demo/reset")"; exit 1; }
field() { printf '%s' "$RUN" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['$1'])"; }
curl -sf "$BASE/demo/samples/$(field cleanFile)" -o "$RUNDIR/clean.pdf"
curl -sf "$BASE/demo/samples/$(field tamperedFile)" -o "$RUNDIR/tampered.pdf"
echo "   invoice number $(field invoiceNumber) — the pair differs only in the payout address"

step "1. Upload the legitimate invoice"
C="$(upload "$RUNDIR/clean.pdf")"
echo "   invoice $C -> $(settled "$C")"
curl -s "$BASE/invoices/$C" | python3 -c '
import json,sys
d=json.load(sys.stdin)["data"]
print("   extracted:", d["invoiceNumber"], d["amountMinor"], d["currency"])
print("   pays to  :", d["beneficiary"])'

step "2. Approve it — payment_policy.evaluate stores a verdict on-chain"
A="$(curl -s -X POST "$BASE/invoices/$C/approve" -H 'content-type: application/json' -d '{}')"
echo "$A" | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("   ERR", d["error"]["code"]) if not d.get("ok") else print("   verdict", d["data"]["verdictId"])'
tx "$(echo "$A" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d["data"]["txHash"] if d.get("ok") else "")' 2>/dev/null)"

step "3. Pay it — settlement.execute_payment re-reads the registry first"
P="$(curl -s -X POST "$BASE/invoices/$C/pay" -H 'content-type: application/json' -d '{"mode":"public"}')"
echo "$P" | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("   ERR", d["error"]["code"]) if not d.get("ok") else print("   SETTLED", d["data"]["amountMinor"], "minor units")'
tx "$(echo "$P" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d["data"]["txHash"] if d.get("ok") else "")' 2>/dev/null)"

step "4. Upload the tampered copy — one field changed, the payout address"
T="$(upload "$RUNDIR/tampered.pdf")"
echo "   invoice $T -> $(settled "$T")"
curl -s "$BASE/invoices/$T" | python3 -c '
import json,sys
d=json.load(sys.stdin)["data"]
for f in d["findings"]:
    print("   [" + f["severity"] + "]", f["code"])
    print("      registry says :", f["expected"])
    print("      invoice says  :", f["observed"])'

step "5. Try to approve it — refused"
curl -s -X POST "$BASE/invoices/$T/approve" -H 'content-type: application/json' -d '{}' | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("   refused:", d["error"]["code"]) if not d.get("ok") else print("   UNEXPECTEDLY APPROVED")'

step "6. Try to pay it anyway — refused, no approval exists"
curl -s -X POST "$BASE/invoices/$T/pay" -H 'content-type: application/json' -d '{"mode":"public"}' | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("   refused:", d["error"]["code"]) if not d.get("ok") else print("   UNEXPECTEDLY PAID")'

step "7. Supplier moves its payout address, signed with ML-DSA-65"
SID="$(curl -s "$BASE/invoices/$C" | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["supplierId"])')"
NEW="$(curl -s "$BASE/invoices/$T" | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["beneficiary"])')"
D="$(curl -s -X POST "$BASE/suppliers/$SID/destination-change" \
      -H 'content-type: application/json' -d "{\"newDestination\":\"$NEW\"}")"
echo "$D" | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("   ERR", d["error"]["code"], d["error"]["message"][:90]) if not d.get("ok") else print("   pending ->", d["data"]["pending"]["newDestination"])'
tx "$(echo "$D" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d["data"]["txHash"] if d.get("ok") else "")' 2>/dev/null)"

step "8. The buyer accepts the new address, and only then does it count"
A2="$(curl -s -X POST "$BASE/suppliers/$SID/destination-change/approve" -H 'content-type: application/json' -d '{}')"
echo "$A2" | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("   ERR", d["error"]["code"], d["error"]["message"][:90]) if not d.get("ok") else print("   registry now pays", d["data"]["destination"])'
tx "$(echo "$A2" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d["data"]["txHash"] if d.get("ok") else "")' 2>/dev/null)"

step "9. Reconciliation — document vs registry vs ledger"
curl -s "$BASE/reconciliation" | python3 -c '
import json, sys
s = json.load(sys.stdin)["data"]["summary"]
print("   invoices", s["total"], "| settled", s["settled"], "| blocked", s["blocked"])
print("   value protected:", format(int(s["valueProtectedMinor"]) / 10**7, ",.2f"), "USDC")'

step "10. Audit trail"
curl -s "$BASE/audit" | python3 -c '
import json,sys
for e in json.load(sys.stdin)["data"]["entries"][:8]:
    h = (e["txHash"] or "")[:16]
    print("  ", e["createdAt"][11:19], e["action"].ljust(28), h)'

echo
echo "Done. Every hash above is verifiable on stellar.expert."
