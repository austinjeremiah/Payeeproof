#![no_std]
//! Checks proofs from the `po_range` circuit: an invoice's amount is inside its
//! purchase order's range.

use soroban_sdk::{contract, contracterror, contractimpl, Bytes, Env};
use ultrahonk_soroban_verifier::UltraHonkVerifier;

/// The circuit's verification key. It is part of the code, so nobody can swap it
/// for one that accepts forged proofs. A new circuit means a new contract.
const VK: &[u8; 1760] = include_bytes!("../../../../contracts/circuits/vks/po_range.vk.bin");

/// Same number as in the shared error list (00-CONTRACT section 12).
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    ProofInvalid = 19,
}

#[contract]
pub struct PoRangeVerifier;

#[contractimpl]
impl PoRangeVerifier {
    /// Succeeds only if `proof` is valid for exactly these public inputs, 32
    /// bytes each: invoice_hi, invoice_lo, po_min, po_max, commitment.
    ///
    /// The caller must check that they are the invoice and the range it expects.
    /// This only says that the proof matches them.
    pub fn verify_proof(env: Env, proof: Bytes, public_inputs: Bytes) -> Result<(), Error> {
        UltraHonkVerifier::new(&env, &Bytes::from_array(&env, VK))
            .map_err(|_| Error::ProofInvalid)?
            .verify(&proof, &public_inputs)
            .map_err(|_| Error::ProofInvalid)
    }
}

#[cfg(test)]
mod test;
