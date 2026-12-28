use std::hash::poseidon2_permutation;

// Proves that an invoice's amount is inside its purchase order's range, without
// revealing the amount.
//
// The commitment covers the invoice hash too, so a proof can't be reused for
// another invoice. The hash is 256 bits, more than one field holds, so it comes
// in as two 128-bit halves.
fn main(
    amount: u64,
    blinding: Field,
    invoice_hi: pub Field,
    invoice_lo: pub Field,
    po_min: pub u64,
    po_max: pub u64,
) -> pub Field {
    assert(amount >= po_min, "amount is below the purchase order");
    assert(amount <= po_max, "amount is above the purchase order");
    commit(amount, blinding, invoice_hi, invoice_lo)
}

// Poseidon2 over the four values, the same as poseidon2Hash in bb.js. This nargo
// version keeps its own hash function private, so only the permutation is used:
// take in three values, mix, take in the fourth, mix.
fn commit(amount: u64, blinding: Field, invoice_hi: Field, invoice_lo: Field) -> Field {
    let length_tag = 4 * 0x10000000000000000;
    let mixed = poseidon2_permutation([amount as Field, blinding, invoice_hi, length_tag], 4);
    poseidon2_permutation([mixed[0] + invoice_lo, mixed[1], mixed[2], mixed[3]], 4)[0]
}

global HI: Field = 0x1234;
global LO: Field = 0x5678;
global MIN: u64 = 10_000_000_000;
global MAX: u64 = 100_000_000_000;

#[test]
fn accepts_an_amount_in_range() {
    let c = main(50_000_000_000, 12345, HI, LO, MIN, MAX);
    assert(c == commit(50_000_000_000, 12345, HI, LO));
}

#[test]
fn accepts_both_ends_of_the_range() {
    let _ = main(MIN, 12345, HI, LO, MIN, MAX);
    let _ = main(MAX, 12345, HI, LO, MIN, MAX);
}

#[test(should_fail_with = "amount is below the purchase order")]
fn rejects_one_unit_below() {
    let _ = main(MIN - 1, 12345, HI, LO, MIN, MAX);
}

#[test(should_fail_with = "amount is above the purchase order")]
fn rejects_one_unit_above() {
    let _ = main(MAX + 1, 12345, HI, LO, MIN, MAX);
}

#[test]
fn commitment_changes_with_every_input() {
    let c = commit(MIN, 12345, HI, LO);
    assert(c != commit(MIN + 1, 12345, HI, LO));
    assert(c != commit(MIN, 12346, HI, LO));
    assert(c != commit(MIN, 12345, HI + 1, LO));
    assert(c != commit(MIN, 12345, HI, LO + 1));
}
