extern crate std;

use super::*;
use std::vec::Vec;

const PROOF: &[u8] = include_bytes!("../fixtures/proof");
const INPUTS: &[u8] = include_bytes!("../fixtures/public_inputs");

fn check(proof: &[u8], inputs: &[u8]) -> Result<(), Error> {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    let client = PoRangeVerifierClient::new(&env, &env.register(PoRangeVerifier, ()));
    client
        .try_verify_proof(
            &Bytes::from_slice(&env, proof),
            &Bytes::from_slice(&env, inputs),
        )
        .map(|ok| ok.unwrap())
        .map_err(|e| e.unwrap())
}

fn with_input(index: usize, value: u64) -> Vec<u8> {
    let mut inputs = INPUTS.to_vec();
    let field = &mut inputs[index * 32..][..32];
    field.fill(0);
    field[24..].copy_from_slice(&value.to_be_bytes());
    inputs
}

#[test]
fn accepts_a_real_proof() {
    assert_eq!(check(PROOF, INPUTS), Ok(()));
}

#[test]
fn rejects_the_proof_for_anything_it_was_not_made_for() {
    let others = [
        ("another invoice, first half", with_input(0, 1)),
        ("another invoice, second half", with_input(1, 1)),
        ("a lower minimum", with_input(2, 0)),
        ("a higher maximum", with_input(3, u64::MAX)),
        ("another commitment", with_input(4, 1)),
    ];
    for (what, inputs) in others {
        assert_eq!(check(PROOF, &inputs), Err(Error::ProofInvalid), "{what}");
    }
}

#[test]
fn rejects_a_proof_with_any_part_changed() {
    // One changed byte in each of 24 places, spread over the whole proof.
    for i in 0..24 {
        let mut proof = PROOF.to_vec();
        let at = i * PROOF.len() / 24 + 31;
        proof[at] ^= 1;
        assert_eq!(check(&proof, INPUTS), Err(Error::ProofInvalid), "byte {at}");
    }
}

#[test]
fn rejects_the_wrong_shape() {
    let bad = Err(Error::ProofInvalid);
    assert_eq!(check(&[], INPUTS), bad);
    assert_eq!(check(PROOF, &[]), bad);
    assert_eq!(check(INPUTS, PROOF), bad);
    assert_eq!(check(&PROOF[..PROOF.len() - 1], INPUTS), bad);
    assert_eq!(check(&[PROOF, &[0; 32]].concat(), INPUTS), bad);
    assert_eq!(check(PROOF, &INPUTS[..INPUTS.len() - 32]), bad);
    assert_eq!(check(PROOF, &[INPUTS, &[0; 32]].concat()), bad);
    assert_eq!(check(&std::vec![0; PROOF.len()], INPUTS), bad);
}

#[test]
fn rejects_a_field_above_the_modulus() {
    // Adding the modulus names the same number, so it must not be a second
    // way to write a valid input.
    let modulus: [u8; 32] = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00,
        0x00, 0x01,
    ];
    let mut inputs = INPUTS.to_vec();
    let mut carry = 0;
    for i in (0..32).rev() {
        let sum = u16::from(inputs[64 + i]) + u16::from(modulus[i]) + carry;
        inputs[64 + i] = sum as u8;
        carry = sum >> 8;
    }
    assert_eq!(check(PROOF, &inputs), Err(Error::ProofInvalid));
}
