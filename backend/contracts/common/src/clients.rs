//! Clients for calls between our contracts. The signatures must match the
//! contracts' own; the tests catch drift by calling the real ones.

use soroban_sdk::{contractclient, Address, BytesN, Env, InvokeError};

use crate::{
    types::{InvoiceRecord, Supplier, Verdict},
    Error,
};

#[contractclient(name = "SupplierRegistryClient")]
pub trait SupplierRegistryInterface {
    fn get_supplier(env: Env, supplier_id: BytesN<32>) -> Result<Supplier, Error>;
    fn get_destination(env: Env, supplier_id: BytesN<32>) -> Result<Address, Error>;
    fn registry_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error>;
}

#[contractclient(name = "InvoiceRegistryClient")]
pub trait InvoiceRegistryInterface {
    fn get_invoice(env: Env, invoice_hash: BytesN<32>) -> Result<InvoiceRecord, Error>;
    fn mark_settled(
        env: Env,
        caller: Address,
        invoice_hash: BytesN<32>,
        tx_ref: BytesN<32>,
    ) -> Result<(), Error>;
}

#[contractclient(name = "PaymentPolicyClient")]
pub trait PaymentPolicyInterface {
    fn get_verdict(env: Env, verdict_id: BytesN<32>) -> Result<Verdict, Error>;
    fn policy_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error>;
}

/// Passes on the called contract's own error. Without this the caller would
/// see a generic host error instead of, say, `SupplierNotFound`.
pub fn forward<T, C>(result: Result<Result<T, C>, Result<Error, InvokeError>>) -> Result<T, Error> {
    match result {
        Ok(Ok(value)) => Ok(value),
        Err(Ok(error)) => Err(error),
        _ => panic!("contract call failed"),
    }
}
