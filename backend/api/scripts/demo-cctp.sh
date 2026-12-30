#!/usr/bin/env bash
# The CCTP round trip, end to end: burn USDC on an EVM testnet, wait for Circle
# to attest it, mint it on Stellar, and show the buyer's balance move.
#
#   pnpm -F @payeeproof/api demo:cctp
#   SOURCE=base-sepolia pnpm -F @payeeproof/api demo:cctp
#
# The source chain is whichever testnet is easiest to fund; the destination is
# always Stellar, because arriving on Stellar is the point. Needs
# EVM_PRIVATE_KEY in .env, funded with ETH for gas and USDC to burn. One key is
# the same address on every EVM chain, so fund whichever you pick.
set -euo pipefail

API=${API:-http://localhost:3001/api/v1}
AMOUNT=${AMOUNT:-50000000}   # 5.00 USDC at 7 decimals
RECIPIENT=${RECIPIENT:-}
SOURCE=${SOURCE:-ethereum-sepolia}
# fast is attested in seconds for a few basis points; standard is free but
# waits for the source chain's finality — about 15 minutes from Ethereum.
SPEED=${SPEED:-fast}

say() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
die() { printf '\n\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }
field() { python3 -c "import json,sys; d=json.load(sys.stdin); sys.exit(1) if not d['ok'] else print(d['data']$1)"; }

command -v jq >/dev/null || true

if [ -z "$RECIPIENT" ]; then
  RECIPIENT=$(curl -s "$API/treasury" | field "['owner']") || die "Could not read the treasury owner"
fi

balance() { curl -s "$API/treasury" | python3 -c "
import json,sys
for b in json.load(sys.stdin)['data']['balances']:
    if b['currency'] == 'USDC': print(b['amountMinor'])
"; }

BEFORE=$(balance)
say "Burning $(python3 -c "print(f'{$AMOUNT/1e7:,.2f}')") USDC on $SOURCE ($SPEED), for $RECIPIENT"
BURN=$(curl -s -X POST "$API/treasury/cctp/burn" -H 'content-type: application/json' \
  --data "{\"amountMinor\":\"$AMOUNT\",\"recipient\":\"$RECIPIENT\",\"sourceChain\":\"$SOURCE\",\"speed\":\"$SPEED\"}")
echo "$BURN" | python3 -c "
import json,sys
d=json.load(sys.stdin)
if not d['ok']:
    print('   ', d['error']['code'], '-', d['error']['message']); sys.exit(1)
print('    chain   ', d['data']['sourceChain'], '·', d['data']['speed'])
print('    max fee ', format(int(d['data']['maxFeeMinor'])/1e7, '.4f'), 'USDC')
print('    from    ', d['data']['from'])
print('    tx      ', d['data']['txHash'])
" || die "The burn failed"
SRC=$(echo "$BURN" | field "['txHash']")

say "Waiting for Circle to attest it (a minute or two on testnet)"
for i in $(seq 1 60); do
  ATT=$(curl -s "$API/treasury/cctp/$SRC")
  STATE=$(echo "$ATT" | field "['state']" 2>/dev/null || echo error)
  printf '\r    attestation: %-12s (%ds)' "$STATE" "$((i * 10))"
  [ "$STATE" = complete ] && break
  sleep 10
done
echo
[ "${STATE:-}" = complete ] || die "Circle has not attested $SRC yet. Re-run with the same hash to pick it up."

say "Minting it on Stellar through the CctpForwarder"
MSG=$(echo "$ATT" | field "['message']")
SIG=$(echo "$ATT" | field "['attestation']")
curl -s -X POST "$API/treasury/cctp/mint" -H 'content-type: application/json' \
  --data "{\"message\":\"$MSG\",\"attestation\":\"$SIG\"}" | python3 -c "
import json,sys
d=json.load(sys.stdin)
if not d['ok']:
    print('   ', d['error']['code'], '-', d['error']['message']); sys.exit(1)
print('    tx      ', d['data']['txHash'])
print('    ledger  ', d['data']['ledger'])
" || die "The mint failed"

sleep 4
AFTER=$(balance)
python3 - "$BEFORE" "$AFTER" "$AMOUNT" <<'PY'
import sys
before, after, amount = (int(x) for x in sys.argv[1:4])
money = lambda v: f'{v/1e7:,.2f}'
print(f'\n    buyer USDC  {money(before)}  ->  {money(after)}   ({money(after-before):+})')
if after - before < amount:
    print('\n\033[31m✗ The balance did not move by the amount burned.\033[0m')
    raise SystemExit(1)
print('\n\033[32m✓ CCTP OK — burned on an EVM testnet, minted on Stellar, in the buyer\'s balance.\033[0m')
PY
