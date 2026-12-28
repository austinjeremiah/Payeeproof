#!/usr/bin/env bash
# Builds the zero-knowledge circuit: tests it, then writes the files the prover
# and the verifier contract need, and a sample proof for the contract's tests.
#
#   bash contracts/scripts/build_circuits.sh
#
# The output is the same on every run, so `git diff` afterwards shows whether
# the circuit really changed. A new verification key needs a new contract.
set -euo pipefail
export PATH="$HOME/.nargo/bin:$HOME/.bb:$PATH"

# Exact versions: a proof made with another bb is refused on-chain.
NARGO=1.0.0-beta.11
BB=0.87.0
VK_BYTES=1760

die() { echo "✖ $*" >&2; exit 1; }
nargo --version 2>/dev/null | grep -qx "nargo version = $NARGO" || die "nargo $NARGO is needed: noirup --version $NARGO"
[ "$(bb --version 2>/dev/null)" = "$BB" ] || die "bb $BB is needed: bbup --version $BB"

cd "$(dirname "${BASH_SOURCE[0]}")/../circuits"
FIXTURES=../../backend/contracts/po-range-verifier/fixtures
mkdir -p artifacts vks "$FIXTURES"

(
  cd po_range
  nargo test
  nargo execute sample
  flags=(-s ultra_honk --oracle_hash keccak -b target/po_range.json)
  bb write_vk "${flags[@]}" -o target
  bb prove "${flags[@]}" -w target/sample.gz -o target
  bb verify -s ultra_honk --oracle_hash keccak \
    -k target/vk -p target/proof -i target/public_inputs
)

[ "$(wc -c <po_range/target/vk)" -eq "$VK_BYTES" ] ||
  die "The verification key isn't $VK_BYTES bytes, so the contract would refuse it"

cp po_range/target/vk vks/po_range.vk.bin
cp po_range/target/proof "$FIXTURES/proof"
cp po_range/target/public_inputs "$FIXTURES/public_inputs"
# file_map holds this computer's paths and a copy of the source. Nothing uses it.
jq -c '.file_map = {}' po_range/target/po_range.json >artifacts/po_range.json
sha256sum vks/po_range.vk.bin artifacts/po_range.json >manifest.sha256

echo "▸ Ready: $(cut -c1-16 manifest.sha256 | tr '\n' ' ')"
