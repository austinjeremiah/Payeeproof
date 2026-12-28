#!/usr/bin/env bash
# Deploys the contracts to testnet and connects them.
#
#   deploy_all.sh           does nothing if they are already deployed
#   deploy_all.sh --fresh   deploys a new, empty set: for your own copy of the
#                           project, or to start the demo again from zero
#
# Addresses are saved only after everything is deployed and connected, so a run
# that fails halfway changes nothing and can simply be repeated.
. "$(dirname "$0")/lib.sh"

[ "${1-}" = -- ] && shift # pnpm passes this through
case "${1-}" in
  '') FRESH= ;;
  --fresh) FRESH=1 ;;
  *) die "Usage: deploy_all.sh [--fresh]" ;;
esac

deployed() {
  local name
  for name in supplier_registry invoice_registry payment_policy settlement; do
    case "$(book ".ours.$name")" in C*) ;; *) return 1 ;; esac
  done
}

if [ -z "$FRESH" ] && deployed; then
  stellar contract fetch --id "$(book .ours.settlement)" >/dev/null 2>"$ERR" || {
    tail -3 "$ERR" >&2
    die "The saved contracts can't be reached. Check your connection. If testnet was reset, use --fresh."
  }
  say "Already deployed, nothing to do"
  [ "$(wallet admin || true)" = "$(book .admin)" ] ||
    say "You don't have their admin wallet, so you can only read them. For your own set, use --fresh."
  exit 0
fi

need cargo "See https://rustup.rs"
ADMIN=$(ensure_wallet admin)

say "Build the contracts (a few minutes the first time)"
WASM=$PWD/backend/contracts/target/deploy
(cd backend/contracts && stellar contract build --out-dir "$WASM") >"$TMP/build" 2>&1 || {
  tail -20 "$TMP/build" >&2
  die "The build failed"
}

# deploy <name> <constructor args>
deploy() {
  local name=$1
  shift
  send "Deploy \`$name\`" contract deploy \
    --wasm "$WASM/payeeproof_$name.wasm" --source payeeproof-admin -- "$@"
}

REGISTRY=$(deploy supplier_registry --admin "$ADMIN")
INVOICES=$(deploy invoice_registry --admin "$ADMIN")
POLICY=$(deploy payment_policy --admin "$ADMIN" --registry "$REGISTRY" --invoices "$INVOICES")
SETTLEMENT=$(deploy settlement --admin "$ADMIN" --registry "$REGISTRY" --policy "$POLICY" --invoices "$INVOICES")

# The same admin keeps the current USDC. A new admin can't issue that one, so
# they get their own.
if [ "$ADMIN" = "$(book .admin)" ]; then
  USDC=$(book .external.usdc_sac)
  ISSUER=$(book .external.usdc_issuer)
else
  ISSUER=$ADMIN
  USDC=$(stellar contract id asset --asset "USDC:$ISSUER")
  view "$USDC" decimals >/dev/null ||
    send "Create our test USDC contract" contract asset deploy \
      --asset "USDC:$ISSUER" --source payeeproof-admin >/dev/null
fi

invoke "Let settlement close invoices" admin "$INVOICES" \
  set_settler --admin "$ADMIN" --settler "$SETTLEMENT" >/dev/null
invoke "Pay USDC invoices with our USDC contract" admin "$SETTLEMENT" \
  set_token --admin "$ADMIN" --currency USDC --token "$USDC" >/dev/null

jq --arg admin "$ADMIN" --arg usdc "$USDC" --arg issuer "$ISSUER" \
  --arg registry "$REGISTRY" --arg invoices "$INVOICES" \
  --arg policy "$POLICY" --arg settlement "$SETTLEMENT" '
    .admin = $admin
    | .external.usdc_sac = $usdc
    | .external.usdc_issuer = $issuer
    | .ours.supplier_registry = $registry
    | .ours.invoice_registry = $invoices
    | .ours.payment_policy = $policy
    | .ours.settlement = $settlement' "$BOOK" >"$TMP/book"
cat "$TMP/book" >"$BOOK"

say "Deployed. Run contracts/scripts/seed.sh next."
[ -z "$FRESH" ] || say "$BOOK now points to your new set. Commit it only if the whole team should switch."
