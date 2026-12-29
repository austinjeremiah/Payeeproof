#!/usr/bin/env bash
# Prepares the demo on the deployed contracts: wallets, test USDC, the supplier
# "Northwind Components Ltd" and its payment policy, and the settings in .env.
# Safe to run again: it only does what is missing.
#
# It creates no invoices. Those come from uploading the PDFs in the demo.
. "$(dirname "$0")/lib.sh"

# env_get <key>: its value in .env, without a trailing comment
env_get() { tr -d '\r' <.env | sed -n "s/^$1=\([^ #]*\).*/\1/p" | tail -1; }

# env_set <key> <value>: sets it in .env, replacing any earlier lines
env_set() {
  KEY=$1 VALUE=$2 awk '
    BEGIN { key = ENVIRON["KEY"]; line = key "=" ENVIRON["VALUE"] }
    { sub(/\r$/, "") }
    index($0, key "=") == 1 { if (!done) print line; done = 1; next }
    { print }
    END { if (!done) print line }' .env >"$TMP/env"
  cat "$TMP/env" >.env
}

ADMIN=$(wallet admin) || die "This machine has no payeeproof-admin wallet. For your own copy, run deploy_all.sh --fresh first."
[ "$ADMIN" = "$(book .admin)" ] ||
  die "Your payeeproof-admin wallet doesn't control these contracts. For your own copy, run deploy_all.sh --fresh first."

REGISTRY=$(book .ours.supplier_registry)
POLICY=$(book .ours.payment_policy)
USDC=$(book .external.usdc_sac)
ISSUER=$(book .external.usdc_issuer)

BUYER=$(ensure_wallet buyer)
SUPPLIER=$(ensure_wallet supplier)
NEW_ADDRESS=$(ensure_wallet supplier-new)
ATTACKER=$(ensure_wallet attacker)
AGENT=$(ensure_wallet agent)

# ── USDC ──────────────────────────────────────────────────────────────────
# A wallet has to opt in before it can receive USDC. supplier-new is where the
# supplier moves to in the demo. The attacker opts in too: what stops that
# payment has to be our check, not a wallet that couldn't have received it.
for role in buyer supplier supplier-new attacker agent; do
  view "$USDC" balance --id "$(wallet $role)" >/dev/null ||
    send "Let the $role wallet hold USDC" tx new change-trust \
      --source "payeeproof-$role" --line "USDC:$ISSUER" >/dev/null
done

BALANCE=$(view "$USDC" balance --id "$BUYER") || die "Could not read the buyer's balance"
if [ "$BALANCE" -lt 100000000000 ]; then # 10,000 USDC
  if [ "$ISSUER" = "$ADMIN" ]; then
    invoke "Issue 100,000 test USDC to the buyer" admin "$USDC" \
      mint --to "$BUYER" --amount 1000000000000 >/dev/null
  else
    say "The buyer has less than 10,000 USDC, and this USDC isn't ours to issue"
  fi
fi

# The demo's AI agent pays for supplier checks from its own wallet.
[ "$(view "$USDC" balance --id "$AGENT")" -ge 10000000 ] || # 1 USDC
  invoke "Give the AI agent 5 USDC" buyer "$USDC" \
    transfer --from "$BUYER" --to "$AGENT" --amount 50000000 >/dev/null

# ── Supplier ──────────────────────────────────────────────────────────────
# Leaves an existing approver alone: it may be the demo's smart account.
APPROVER=$(view "$REGISTRY" get_approver) || die "Could not read the approver"
[ "$APPROVER" != null ] ||
  invoke "Make the buyer the approver" admin "$REGISTRY" \
    set_approver --admin "$ADMIN" --approver "$BUYER" >/dev/null

[ -f .env ] || cp .env.example .env

# On a Windows drive under WSL, the packages were installed by Windows' Node.
NODE=node
case "$PWD" in /mnt/?/*) ! command -v node.exe >/dev/null || NODE=node.exe ;; esac
KEY=$(env_get DEMO_SUPPLIER_SEED | (
  cd backend/packages/mldsa
  [ -f node_modules/tsx/dist/cli.mjs ] || die "Run pnpm install first"
  "$NODE" node_modules/tsx/dist/cli.mjs scripts/demo-supplier.ts
)) || die "Could not prepare the supplier's signing key"
read -r SEED PUBLIC_KEY SUPPLIER_ID <<<"$KEY"

if RECORD=$(stellar contract invoke --id "$REGISTRY" --source payeeproof-admin --send no \
  -- get_supplier --supplier_id "$SUPPLIER_ID" 2>"$ERR"); then
  [ "$(jq -r .mldsa_public_key <<<"$RECORD")" = "$PUBLIC_KEY" ] ||
    die "Northwind is already registered with another signing key. Put the original DEMO_SUPPLIER_SEED in .env, or start over with deploy_all.sh --fresh."
else
  grep -q 'Error(Contract, #4)' "$ERR" || {
    tail -5 "$ERR" >&2
    die "Could not read the supplier registry"
  }
  # Saved first: without this key the supplier can never change its address.
  env_set DEMO_SUPPLIER_SEED "$SEED"
  invoke "Register Northwind Components Ltd" admin "$REGISTRY" \
    register_supplier --admin "$ADMIN" --supplier_id "$SUPPLIER_ID" \
    --mldsa_public_key "$PUBLIC_KEY" --payout_destination "$SUPPLIER" \
    --metadata_hash "$(printf '%064d' 0)" >/dev/null
fi

# ── Policy: up to 10,000 USDC, no cooldown (see ../README.md) ────────
set -- set_policy --admin "$ADMIN" --supplier_id "$SUPPLIER_ID" \
  --max_amount_minor 100000000000 --allowed_currencies '["USDC"]' --cooldown_secs 0
WANT=$(view "$POLICY" "$@") || die "Could not check the payment policy"
[ "$WANT" = "$(view "$POLICY" policy_hash --supplier_id "$SUPPLIER_ID" || true)" ] ||
  invoke "Set Northwind's policy: 10,000 USDC limit, no cooldown" admin "$POLICY" "$@" >/dev/null

# ── Auditor ───────────────────────────────────────────────────────────────
# Holds the key that opens every hidden amount. Saved first: it can't be recovered.
AUDITOR=$(book .ours.confidential_auditor)
KEY=$(env_get CONFIDENTIAL_AUDITOR_SECRET | "$NODE" backend/contracts/scripts/auditor-key.mjs | tr -d '\r') ||
  die "Could not prepare the auditor's key"
read -r AUDITOR_SECRET AUDITOR_KEY <<<"$KEY"
if CURRENT=$(view "$AUDITOR" get_key --auditor_id 0); then
  [ "$CURRENT" = "$AUDITOR_KEY" ] ||
    say "Warning: CONFIDENTIAL_AUDITOR_SECRET in .env is not this set's auditor key, so you can't open hidden amounts"
else
  grep -q 'Error(Contract' "$ERR" || die "Could not read the auditor registry"
  env_set CONFIDENTIAL_AUDITOR_SECRET "$AUDITOR_SECRET"
  invoke "Give the auditor a key to open hidden amounts" admin "$AUDITOR" \
    register_key --auditor_id 0 --point "$AUDITOR_KEY" --operator "$ADMIN" >/dev/null
fi

# ── .env ──────────────────────────────────────────────────────────────────
env_set DEMO_NEW_DESTINATION "$NEW_ADDRESS"
env_set DEMO_ATTACKER_DESTINATION "$ATTACKER"
env_set USDC_SAC_ID "$USDC"
[ -n "$(env_get MPP_RECIPIENT_PUBLIC_KEY)" ] || env_set MPP_RECIPIENT_PUBLIC_KEY "$BUYER"

# secret_set <key> <role>: saves a wallet's secret key, but never replaces another one
secret_set() {
  local secret
  secret=$(stellar keys secret "payeeproof-$2")
  case "$(env_get "$1")" in
    "$secret") ;;
    '') env_set "$1" "$secret" ;;
    *) say "Warning: $1 in .env is not the $2 wallet, so the contracts will refuse it" ;;
  esac
}
secret_set PLATFORM_SECRET_KEY admin
secret_set BUYER_SECRET_KEY buyer
secret_set AGENT_SECRET_KEY agent

say "Ready"
printf 'supplier id       %s\nsupplier address  %s\nits new address   %s\nattacker address  %s\nbuyer             %s\nAI agent          %s\n' \
  "$SUPPLIER_ID" "$SUPPLIER" "$NEW_ADDRESS" "$ATTACKER" "$BUYER" "$AGENT"
