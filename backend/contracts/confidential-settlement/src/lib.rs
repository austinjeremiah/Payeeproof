#![no_std]
//! Pays a supplier through the confidential token, so the amount stays hidden.
//!
//! The chain can't see the amount, so it can't check it against an invoice or a
//! limit. The app and the auditor do that. What is checked here is what matters
//! most: the money goes to the supplier's registered address and nowhere else.

#[cfg(test)]
mod test;

use payeeproof_common::{
    access::address,
    clients::{forward, InvoiceRegistryClient, SupplierRegistryClient},
    ttl,
    types::SupplierStatus,
    Error,
};
use soroban_sdk::{
    contract, contractclient, contractevent, contractimpl, contracttype, Address, Bytes, BytesN,
    Env,
};

/// The one function used of OpenZeppelin's confidential token. `data` holds the
/// encrypted amount and its proof.
#[contractclient(name = "ConfidentialTokenClient")]
pub trait ConfidentialToken {
    fn confidential_transfer(env: Env, from: Address, to: Address, data: Bytes);
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    /// supplier_registry contract
    Registry,
    /// invoice_registry contract
    Invoices,
    /// the confidential token
    Token,
    Cooldown,
    /// payer and payment reference -> already paid. The payer is part of it so
    /// that nobody can use up someone else's reference with a tiny payment.
    Paid(Address, BytesN<32>),
}

#[contractevent(topics = ["payeeproof", "confidential_payment"], data_format = "vec")]
pub struct ConfidentialPayment {
    pub payment_ref: BytesN<32>,
    pub supplier_id: BytesN<32>,
    pub payer: Address,
}

#[contract]
pub struct ConfidentialSettlement;

#[contractimpl]
impl ConfidentialSettlement {
    /// `cooldown_secs`: how long to refuse payments after a supplier's address
    /// changes. Nothing here can be changed later.
    pub fn __constructor(
        env: Env,
        registry: Address,
        invoices: Address,
        token: Address,
        cooldown_secs: u64,
    ) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Registry, &registry);
        storage.set(&DataKey::Invoices, &invoices);
        storage.set(&DataKey::Token, &token);
        storage.set(&DataKey::Cooldown, &cooldown_secs);
    }

    /// Pays the supplier. Each payer can use a `payment_ref` once.
    ///
    /// `payment_ref` is public. It should be a hash of the invoice and a random
    /// secret: with the invoice alone, anyone could guess the amount from it.
    pub fn execute_confidential_payment(
        env: Env,
        payer: Address,
        payment_ref: BytesN<32>,
        supplier_id: BytesN<32>,
        data: Bytes,
    ) -> Result<(), Error> {
        payer.require_auth();

        // A recorded invoice already shows its amount to everyone, and it could
        // be paid a second time through settlement.
        let invoices = InvoiceRegistryClient::new(&env, &address(&env, &DataKey::Invoices)?);
        match forward(invoices.try_get_invoice(&payment_ref)) {
            Err(Error::InvoiceNotFound) => {}
            Ok(_) => return Err(Error::InvoiceExists),
            Err(error) => return Err(error),
        }
        let paid = DataKey::Paid(payer.clone(), payment_ref.clone());
        if env.storage().persistent().has(&paid) {
            return Err(Error::InvoiceAlreadySettled);
        }

        let registry = SupplierRegistryClient::new(&env, &address(&env, &DataKey::Registry)?);
        let supplier = forward(registry.try_get_supplier(&supplier_id))?;
        if supplier.status != SupplierStatus::Active {
            return Err(Error::SupplierSuspended);
        }
        let cooldown: u64 = env
            .storage()
            .instance()
            .get(&DataKey::Cooldown)
            .ok_or(Error::NotInitialized)?;
        let changed = supplier.last_change_at;
        if changed != 0 && env.ledger().timestamp() < changed.saturating_add(cooldown) {
            return Err(Error::CooldownActive);
        }

        // Recorded before the money moves. If the transfer fails, both roll back.
        env.storage().persistent().set(&paid, &true);
        ttl::bump(&env, &paid);
        // The proof is made for one recipient, so one made for another address
        // fails here. The token's own error numbers would read as ours.
        ConfidentialTokenClient::new(&env, &address(&env, &DataKey::Token)?)
            .try_confidential_transfer(&payer, &supplier.payout_destination, &data)
            .map_err(|_| Error::TransferFailed)?
            .map_err(|_| Error::TransferFailed)?;
        ttl::bump_instance(&env);

        ConfidentialPayment {
            payment_ref,
            supplier_id,
            payer,
        }
        .publish(&env);
        Ok(())
    }

    pub fn is_paid(env: Env, payer: Address, payment_ref: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Paid(payer, payment_ref))
    }

    /// The confidential token it pays with.
    pub fn get_token(env: Env) -> Result<Address, Error> {
        address(&env, &DataKey::Token)
    }
}
