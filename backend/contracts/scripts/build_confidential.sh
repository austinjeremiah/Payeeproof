#!/usr/bin/env bash
# Builds OpenZeppelin's confidential token contracts and puts them on testnet.
# Already done: needed again only if testnet is reset, or to check the build.
#
# It uploads the token and the auditor registry, so deploy_all.sh can deploy them
# without building. It also deploys the proof verifier, which every token shares,
# and gives it OpenZeppelin's six circuit keys.
. "$(dirname "$0")/lib.sh"

need cargo "See https://rustup.rs"
need git "Install it with your package manager."
ADMIN=$(ensure_wallet admin)

VERSION=v0.8.0
COMMIT=ddc327eb92d63709436da3a8455f641c2d5476c5
SOURCE=${CONFIDENTIAL_SOURCE:-$HOME/.cache/payeeproof-confidential}

if [ ! -d "$SOURCE/.git" ]; then
  say "Download OpenZeppelin's contracts $VERSION"
  git clone -q --depth 1 -b "$VERSION" https://github.com/OpenZeppelin/stellar-contracts "$SOURCE" 2>"$ERR" ||
    die "Could not download them: $(tail -1 "$ERR")"
fi
[ "$(git -C "$SOURCE" rev-parse HEAD)" = "$COMMIT" ] || die "$SOURCE is not version $VERSION"

say "Build them (a few minutes the first time)"
(
  cd "$SOURCE"
  # They pin 0.1.0, which was withdrawn: it could accept some proofs without
  # fully checking them. 0.1.1 is the same with that fixed.
  cargo update -p ultrahonk_soroban_verifier --precise 0.1.1
  for name in verifier auditor compliant-token; do
    stellar contract build --package "confidential-$name-example" --out-dir "$SOURCE/out"
  done
) >"$TMP/build" 2>&1 || {
  tail -20 "$TMP/build" >&2
  die "The build failed"
}

for name in auditor compliant_token; do
  say "Upload the $name code"
  HASH=$(stellar contract upload --wasm "$SOURCE/out/confidential_${name}_example.wasm" \
    --source payeeproof-admin 2>"$ERR" | tail -1 | tr -d '"') || {
    tail -5 "$ERR" >&2
    die "The upload failed"
  }
  save ".external.confidential_${name}_wasm_hash" "$HASH"
done

VERIFIER=$(send "Deploy \`confidential_verifier\`" contract deploy \
  --wasm "$SOURCE/out/confidential_verifier_example.wasm" --source payeeproof-admin \
  -- --admin "$ADMIN" --manager "$ADMIN")
# The numbers are CircuitType in OpenZeppelin's verifier.
for circuit in register=0 withdraw=1 transfer=2 spender_transfer=3 set_spender=4 clawback=100; do
  invoke "Give the verifier the ${circuit%=*} circuit's key" admin "$VERIFIER" \
    register_verification_key --circuit_type "${circuit#*=}" --operator "$ADMIN" \
    --verification_key-file-path "$SOURCE/packages/confidential/circuits/vks/${circuit%=*}.vk.bin" \
    >/dev/null
done
save .ours.confidential_verifier "$VERIFIER"

say "Ready. Run deploy_all.sh to deploy the token."
