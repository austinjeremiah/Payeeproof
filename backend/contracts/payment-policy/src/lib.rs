#![no_std]

#[cfg(test)]
mod test;

use payeeproof_common::{
    access::{address, require_role},
    clients::{forward, InvoiceRegistryClient, SupplierRegistryClient},
    hashing::{address_commit, be_i128, be_u32, be_u64, h},
    ttl,
    types::{InvoiceRecord, Policy, Supplier, SupplierStatus, Verdict},
    Error,
};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, xdr::ToXdr, Address, Bytes, BytesN, Env,
    Symbol, Vec,
};

/// Longest a verdict can live, whatever the caller asks for.
const MAX_VERDICT_TTL_SECS: u64 = 24 * 60 * 60;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    /// supplier_registry contract
    Registry,
    /// invoice_registry contract
    Invoices,
    /// supplier_id -> Policy
    Policy(BytesN<32>),
    /// verdict_id -> Verdict
    Verdict(BytesN<32>),
}

#[contractevent(topics = ["payeeproof", "verdict_issued"], data_format = "vec")]
pub struct VerdictIssued {
    pub verdict_id: BytesN<32>,
    pub invoice_hash: BytesN<32>,
    pub allowed: bool,
}

/// Sent here rather than by settlement: settlement refuses with an error, and
/// the network throws away the events of a failed transaction.
#[contractevent(topics = ["payeeproof", "payment_blocked"], data_format = "vec")]
pub struct PaymentBlocked {
    pub invoice_hash: BytesN<32>,
    pub reason: Symbol,
}

#[contract]
pub struct PaymentPolicy;

#[contractimpl]
impl PaymentPolicy {
    pub fn __constructor(env: Env, admin: Address, registry: Address, invoices: Address) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Registry, &registry);
        storage.set(&DataKey::Invoices, &invoices);
    }

    pub fn set_policy(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
        max_amount_minor: i128,
        allowed_currencies: Vec<Symbol>,
        cooldown_secs: u64,
    ) -> Result<BytesN<32>, Error> {
        require_role(&env, &DataKey::Admin, &admin)?;

        let policy = Policy {
            supplier_id: supplier_id.clone(),
            max_amount_minor,
            allowed_currencies,
            cooldown_secs,
        };
        let key = DataKey::Policy(supplier_id);
        env.storage().persistent().set(&key, &policy);
        ttl::bump(&env, &key);
        ttl::bump_instance(&env);
        Ok(hash_policy(&env, &policy))
    }

    /// Decides whether an invoice may be paid and stores the decision with
    /// hashes of everything it was based on.
    ///
    /// A refusal is a normal result (`allowed: false` plus a reason). Errors are
    /// for requests that cannot be judged. Open to anyone: the outcome depends
    /// only on on-chain state, and paying still needs the payer's signature.
    pub fn evaluate(
        env: Env,
        invoice_hash: BytesN<32>,
        supplier_id: BytesN<32>,
        beneficiary: Address,
        amount_minor: i128,
        currency: Symbol,
        ttl_secs: u64,
    ) -> Result<Verdict, Error> {
        let invoices = InvoiceRegistryClient::new(&env, &address(&env, &DataKey::Invoices)?);
        let registry = SupplierRegistryClient::new(&env, &address(&env, &DataKey::Registry)?);

        // Settlement pays what the recorded invoice says, so that is what gets
        // judged. Without this check a $1 claim could approve a $50,000 invoice.
        let invoice = forward(invoices.try_get_invoice(&invoice_hash))?;
        if invoice.supplier_id != supplier_id
            || invoice.beneficiary != beneficiary
            || invoice.amount_minor != amount_minor
            || invoice.currency != currency
        {
            return Err(Error::InvoiceMismatch);
        }
        if invoice.settled {
            return Err(Error::InvoiceAlreadySettled);
        }

        let supplier = forward(registry.try_get_supplier(&supplier_id))?;
        let registry_hash = forward(registry.try_registry_hash(&supplier_id))?;
        let policy = Self::load_policy(&env, &supplier_id)?;

        let refusal = refusal(&env, &invoice, &supplier, &policy);
        let policy_hash = hash_policy(&env, &policy);
        let intent_hash = hash_intent(&env, &invoice);
        let context_hash = hash_context(&env);
        let expiry = env.ledger().timestamp() + ttl_secs.min(MAX_VERDICT_TTL_SECS);

        // The id is a storage key, and Soroban fixes the keys a transaction may
        // write when it is simulated. So nothing from the clock can go in here.
        // The ttl is in so that nobody else can overwrite this verdict with a
        // shorter-lived one: same id means same ttl, which only extends it.
        let mut buf = Bytes::from(policy_hash.clone());
        buf.append(&Bytes::from(intent_hash.clone()));
        buf.append(&Bytes::from(registry_hash.clone()));
        buf.append(&be_u64(&env, ttl_secs));

        let verdict = Verdict {
            verdict_id: h(&env, &buf),
            invoice_hash,
            supplier_id,
            policy_hash,
            intent_hash,
            registry_hash,
            context_hash,
            allowed: refusal.is_none(),
            reason: Symbol::new(&env, refusal.unwrap_or("OK")),
            expiry,
        };
        let key = DataKey::Verdict(verdict.verdict_id.clone());
        env.storage().persistent().set(&key, &verdict);
        ttl::bump(&env, &key);
        ttl::bump_instance(&env);

        VerdictIssued {
            verdict_id: verdict.verdict_id.clone(),
            invoice_hash: verdict.invoice_hash.clone(),
            allowed: verdict.allowed,
        }
        .publish(&env);
        if !verdict.allowed {
            PaymentBlocked {
                invoice_hash: verdict.invoice_hash.clone(),
                reason: verdict.reason.clone(),
            }
            .publish(&env);
        }
        Ok(verdict)
    }

    pub fn get_verdict(env: Env, verdict_id: BytesN<32>) -> Result<Verdict, Error> {
        let key = DataKey::Verdict(verdict_id);
        let verdict = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::VerdictNotFound)?;
        ttl::bump(&env, &key);
        ttl::bump_instance(&env);
        Ok(verdict)
    }

    pub fn policy_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error> {
        Ok(hash_policy(&env, &Self::load_policy(&env, &supplier_id)?))
    }
}

impl PaymentPolicy {
    fn load_policy(env: &Env, supplier_id: &BytesN<32>) -> Result<Policy, Error> {
        let key = DataKey::Policy(supplier_id.clone());
        let policy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::PolicyNotFound)?;
        ttl::bump(env, &key);
        Ok(policy)
    }
}

/// Why this invoice must not be paid, as an error code from 00-CONTRACT
/// section 12, or None if it may be.
fn refusal(
    env: &Env,
    invoice: &InvoiceRecord,
    supplier: &Supplier,
    policy: &Policy,
) -> Option<&'static str> {
    let cooldown_ends = supplier.last_change_at.saturating_add(policy.cooldown_secs);

    if supplier.status != SupplierStatus::Active {
        Some("SUPPLIER_SUSPENDED")
    } else if invoice.beneficiary != supplier.payout_destination {
        Some("BENEFICIARY_MISMATCH")
    } else if invoice.amount_minor > policy.max_amount_minor {
        Some("AMOUNT_OVER_POLICY")
    } else if !policy.allowed_currencies.contains(&invoice.currency) {
        Some("CURRENCY_NOT_ALLOWED")
    } else if supplier.last_change_at != 0 && env.ledger().timestamp() < cooldown_ends {
        Some("COOLDOWN_ACTIVE")
    } else {
        None
    }
}

fn hash_policy(env: &Env, p: &Policy) -> BytesN<32> {
    let mut buf = Bytes::from(p.supplier_id.clone());
    buf.append(&be_i128(env, p.max_amount_minor));
    buf.append(&p.allowed_currencies.clone().to_xdr(env));
    buf.append(&be_u64(env, p.cooldown_secs));
    h(env, &buf)
}

fn hash_intent(env: &Env, i: &InvoiceRecord) -> BytesN<32> {
    let mut buf = Bytes::from(i.invoice_hash.clone());
    buf.append(&Bytes::from(address_commit(env, &i.beneficiary)));
    buf.append(&be_i128(env, i.amount_minor));
    buf.append(&i.currency.clone().to_xdr(env));
    h(env, &buf)
}

fn hash_context(env: &Env) -> BytesN<32> {
    let mut buf = be_u32(env, env.ledger().sequence());
    buf.append(&be_u64(env, env.ledger().timestamp()));
    h(env, &buf)
}
