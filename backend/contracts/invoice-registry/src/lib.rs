#![no_std]

#[cfg(test)]
mod test;

use payeeproof_common::{access::require_role, ttl, types::InvoiceRecord, Error};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, Address, BytesN, Env, Symbol,
};

#[contracttype]
#[derive(Clone)]
enum DataKey {
    /// Submits invoices and names the settler.
    Admin,
    /// The settlement contract, the only caller that can mark invoices paid.
    Settler,
    /// invoice_hash -> InvoiceRecord
    Invoice(BytesN<32>),
}

#[contractevent(topics = ["payeeproof", "invoice_submitted"], data_format = "vec")]
pub struct InvoiceSubmitted {
    pub invoice_hash: BytesN<32>,
    pub supplier_id: BytesN<32>,
    pub amount_minor: i128,
}

#[contract]
pub struct InvoiceRegistry;

#[contractimpl]
impl InvoiceRegistry {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    pub fn set_settler(env: Env, admin: Address, settler: Address) -> Result<(), Error> {
        require_role(&env, &DataKey::Admin, &admin)?;
        env.storage().instance().set(&DataKey::Settler, &settler);
        ttl::bump_instance(&env);
        Ok(())
    }

    /// Records an invoice. Admin only: the policy and settlement contracts act
    /// on this record, so a stranger must not be able to claim a real
    /// invoice's hash first with a different amount.
    ///
    /// The hash covers every field, so `InvoiceExists` means a duplicate.
    #[allow(clippy::too_many_arguments)] // frozen in 00-CONTRACT section 9.2
    pub fn submit_invoice(
        env: Env,
        submitter: Address,
        invoice_hash: BytesN<32>,
        supplier_id: BytesN<32>,
        amount_minor: i128,
        currency: Symbol,
        beneficiary: Address,
        due_date: u64,
        doc_sha256: BytesN<32>,
    ) -> Result<(), Error> {
        require_role(&env, &DataKey::Admin, &submitter)?;
        if amount_minor <= 0 {
            return Err(Error::InvalidAmount);
        }
        if Self::exists(env.clone(), invoice_hash.clone()) {
            return Err(Error::InvoiceExists);
        }

        Self::store(
            &env,
            &InvoiceRecord {
                invoice_hash: invoice_hash.clone(),
                supplier_id: supplier_id.clone(),
                amount_minor,
                currency,
                beneficiary,
                due_date,
                doc_sha256,
                settled: false,
                settled_tx: None,
            },
        );

        InvoiceSubmitted {
            invoice_hash,
            supplier_id,
            amount_minor,
        }
        .publish(&env);
        Ok(())
    }

    pub fn mark_settled(
        env: Env,
        caller: Address,
        invoice_hash: BytesN<32>,
        tx_ref: BytesN<32>,
    ) -> Result<(), Error> {
        require_role(&env, &DataKey::Settler, &caller)?;

        let mut record = Self::get_invoice(env.clone(), invoice_hash)?;
        if record.settled {
            return Err(Error::InvoiceAlreadySettled);
        }
        record.settled = true;
        record.settled_tx = Some(tx_ref);
        Self::store(&env, &record);
        Ok(())
    }

    pub fn get_invoice(env: Env, invoice_hash: BytesN<32>) -> Result<InvoiceRecord, Error> {
        let key = DataKey::Invoice(invoice_hash);
        let record = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::InvoiceNotFound)?;
        ttl::bump(&env, &key);
        ttl::bump_instance(&env);
        Ok(record)
    }

    pub fn exists(env: Env, invoice_hash: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Invoice(invoice_hash))
    }
}

impl InvoiceRegistry {
    fn store(env: &Env, record: &InvoiceRecord) {
        let key = DataKey::Invoice(record.invoice_hash.clone());
        env.storage().persistent().set(&key, record);
        ttl::bump(env, &key);
        ttl::bump_instance(env);
    }
}
