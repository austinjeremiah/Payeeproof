#!/usr/bin/env bash
# Gate B2 exit check: every route in 00-CONTRACT §10 exists, returns the
# envelope, and does not 404. Run against an API started with USE_FIXTURES=true.
#
#   pnpm -F @payeeproof/api smoke
#
# A 404 from this script means Frontend is about to lose an hour.
set -uo pipefail

BASE="${API_BASE:-http://localhost:3001/api/v1}"
SUPPLIER_ID="${SMOKE_SUPPLIER_ID:-$(printf 'a%.0s' {1..64})}"
CLEAN_INVOICE="11111111-1111-4111-8111-111111111111"
TAMPERED_INVOICE="22222222-2222-4222-8222-222222222222"
DEST="GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5"
VERDICT="$(printf 'c9%.0s' {1..32})"
TXHASH="$(printf 'ab%.0s' {1..32})"

pass=0; fail=0

# check <method> <path> <expected-status> [json-body] [extra-curl-args...]
check() {
  local method="$1" path="$2" want="$3" body="${4:-}"; shift 4 2>/dev/null || shift 3
  local args=(-s -o /tmp/smoke-body.$$ -w '%{http_code}' -X "$method" "$BASE$path")
  [ -n "$body" ] && args+=(-H 'content-type: application/json' -d "$body")
  args+=("$@")

  local code; code="$(curl "${args[@]}" 2>/dev/null)"
  local detail=""

  if [ "$code" != "$want" ]; then
    detail="expected $want"
  elif [ "$want" = "200" ] || [ "$want" = "201" ]; then
    # Success responses must carry the §10 envelope, except the raw file stream.
    if [[ "$path" != *"/document" ]]; then
      if ! grep -q '"ok":true' /tmp/smoke-body.$$ 2>/dev/null; then
        detail="missing \"ok\":true"
      fi
    fi
  fi

  if [ -z "$detail" ]; then
    printf '  ok    %-6s %-46.46s %s\n' "$method" "$path" "$code"; pass=$((pass+1))
  else
    printf '  FAIL  %-6s %-52s %s  <- %s\n' "$method" "$path" "$code" "$detail"; fail=$((fail+1))
    head -c 200 /tmp/smoke-body.$$ 2>/dev/null | sed 's/^/          /'; echo
  fi
  rm -f /tmp/smoke-body.$$
}

echo "smoke: $BASE"
echo

echo "-- system --"
check GET  "/health" 200
check GET  "/config" 200

echo "-- suppliers --"
check POST "/suppliers" 201 "{\"legalName\":\"Smoke Test Ltd\",\"taxId\":\"GB-0000001\",\"payoutDestination\":\"$DEST\"}"
check GET  "/suppliers" 200
check GET  "/suppliers?status=ACTIVE&q=north" 200
check GET  "/suppliers/$SUPPLIER_ID" 200
check POST "/suppliers/$SUPPLIER_ID/keys" 200 '{}'
check POST "/suppliers/$SUPPLIER_ID/destination-change" 200 "{\"newDestination\":\"$DEST\",\"nonce\":1}"
check POST "/suppliers/$SUPPLIER_ID/destination-change/approve" 200 '{}'
check POST "/suppliers/$SUPPLIER_ID/suspend" 200 '{}'
check POST "/suppliers/$SUPPLIER_ID/reactivate" 200 '{}'

echo "-- invoices --"
SMOKE_PDF="$(mktemp -t smoke-invoice).pdf"
printf '%%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n' > "$SMOKE_PDF"
check POST "/invoices" 201 "" -F "file=@$SMOKE_PDF;type=application/pdf"
rm -f "$SMOKE_PDF"
check GET  "/invoices" 200
check GET  "/invoices?status=BLOCKED" 200
check GET  "/invoices/$CLEAN_INVOICE" 200
check GET  "/invoices/$TAMPERED_INVOICE" 200
check GET  "/invoices/$CLEAN_INVOICE/document" 200
check POST "/invoices/$CLEAN_INVOICE/screen" 200 '{}'
check POST "/invoices/$CLEAN_INVOICE/approve" 200 '{}'
check POST "/invoices/$CLEAN_INVOICE/pay" 200 '{"mode":"public"}'

echo "-- the block: a tampered invoice must be refused, not paid --"
check POST "/invoices/$TAMPERED_INVOICE/approve" 409 '{}'
check POST "/invoices/$TAMPERED_INVOICE/pay" 409 '{"mode":"public"}'

echo "-- verdicts --"
check GET  "/verdicts/$VERDICT" 200

echo "-- treasury --"
check GET  "/treasury" 200
check POST "/treasury/supply" 200 '{"amountMinor":"10000000000"}'
check POST "/treasury/withdraw" 200 '{"amountMinor":"10000000000"}'
check GET  "/treasury/cctp/$TXHASH" 200
check POST "/treasury/cctp/mint" 200 '{"message":"0xab","attestation":"0xcd"}'

echo "-- rates, recon, audit --"
check GET  "/rates?base=EUR&quote=USD" 200
check GET  "/reconciliation" 200
check GET  "/audit" 200
check GET  "/audit?invoiceId=$CLEAN_INVOICE" 200

echo "-- agent payments --"
check GET  "/agent/catalog" 200
check GET  "/demo" 200
check POST "/demo/reset" 200 '{}'
check GET  "/agent/supplier-verification/$SUPPLIER_ID" 402
check GET  "/agent/supplier-verification/$SUPPLIER_ID" 200 "" -H 'x-payment: smoke-receipt'

echo "-- validation (422 + zod flatten, §10 rule 4) --"
check POST "/suppliers" 422 '{"legalName":"x"}'
check POST "/treasury/supply" 422 '{"amountMinor":"not-a-number"}'

echo "-- sse --"
sse_code="$(curl -s -o /tmp/smoke-sse.$$ -w '%{http_code}' --max-time 3 "$BASE/stream" 2>/dev/null || true)"
if grep -q 'stream.open' /tmp/smoke-sse.$$ 2>/dev/null; then
  printf '  ok    %-6s %-52s %s\n' "GET" "/stream" "${sse_code:-stream}"; pass=$((pass+1))
else
  printf '  FAIL  %-6s %-52s %s  <- no stream.open event\n' "GET" "/stream" "${sse_code:-?}"; fail=$((fail+1))
fi
rm -f /tmp/smoke-sse.$$

echo
echo "passed: $pass   failed: $fail"
[ "$fail" -eq 0 ] || exit 1
echo "GATE B2: every route in 00-CONTRACT §10 responds."
