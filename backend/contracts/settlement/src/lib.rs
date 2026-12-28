#![no_std]

#[cfg(test)]
mod test;

use payeeproof_common::{
    access::{address, require_role},
    clients::{forward, InvoiceRegistryClient, PaymentPolicyClient, SupplierRegistryClient},
    ttl, Error,
};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token::TokenClient, Address, BytesN, Env,
    Symbol,
};

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    /// supplier_registry contract
    Registry,
    /// payment_policy contract
    Policy,
    /// invoice_registry contract
    Invoices,
    /// currency -> the one token that pays it
    Token(Symbol),
}

#[contractevent(topics = ["payeeproof", "payment_settled"], data_format = "vec")]
pub struct PaymentSettled {
    pub invoice_hash: BytesN<32>,
    pub amount_minor: i128,
    pub token: Address,
}

#[contract]
pub struct Settlement;

#[contractimpl]
impl Settlement {
    pub fn __constructor(
        env: Env,
        admin: Address,
        registry: Address,
        policy: Address,
        invoices: Address,
    ) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Registry, &registry);
        storage.set(&DataKey::Policy, &policy);
        storage.set(&DataKey::Invoices, &invoices);
    }

    /// Names the only token accepted for `currency`. Calling it again replaces
    /// the token, which is how the demo moves to Circle's USDC.
    pub fn set_token(
        env: Env,
        admin: Address,
        currency: Symbol,
        token: Address,
    ) -> Result<(), Error> {
        require_role(&env, &DataKey::Admin, &admin)?;
        env.storage()
            .instance()
            .set(&DataKey::Token(currency), &token);
        ttl::bump_instance(&env);
        Ok(())
    }

    pub fn get_token(env: Env, currency: Symbol) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Token(currency))
            .ok_or(Error::TokenNotAllowed)
    }

    /// Pays an approved invoice from `payer` to the supplier and closes it.
    /// Returns the amount paid.
    ///
    /// An approval is only as good as the state it was based on, so everything
    /// is read again here. If the supplier or the policy changed in between, the
    /// verdict is stale and nothing is paid.
    pub fn execute_payment(
        env: Env,
        payer: Address,
        invoice_hash: BytesN<32>,
        verdict_id: BytesN<32>,
        token: Address,
    ) -> Result<i128, Error> {
        payer.require_auth();

        let registry = SupplierRegistryClient::new(&env, &address(&env, &DataKey::Registry)?);
        let policy = PaymentPolicyClient::new(&env, &address(&env, &DataKey::Policy)?);
        let invoices = InvoiceRegistryClient::new(&env, &address(&env, &DataKey::Invoices)?);

        let verdict = forward(policy.try_get_verdict(&verdict_id))?;
        if verdict.invoice_hash != invoice_hash {
            return Err(Error::InvoiceMismatch);
        }
        let invoice = forward(invoices.try_get_invoice(&invoice_hash))?;
        if invoice.settled {
            return Err(Error::InvoiceAlreadySettled);
        }
        if !verdict.allowed {
            return Err(refusal_error(&env, &verdict.reason));
        }
        if env.ledger().timestamp() > verdict.expiry {
            return Err(Error::VerdictExpired);
        }

        let supplier_id = invoice.supplier_id;
        if forward(registry.try_registry_hash(&supplier_id))? != verdict.registry_hash
            || forward(policy.try_policy_hash(&supplier_id))? != verdict.policy_hash
        {
            return Err(Error::VerdictStale);
        }
        // Holds even if the policy contract is wrong: money only ever goes to
        // the supplier's registered address.
        if forward(registry.try_get_destination(&supplier_id))? != invoice.beneficiary {
            return Err(Error::BeneficiaryMismatch);
        }

        // Otherwise a payer could close an invoice with a worthless token.
        if Self::get_token(env.clone(), invoice.currency)? != token {
            return Err(Error::TokenNotAllowed);
        }

        // Closed before the money moves. If the transfer fails, both roll back.
        forward(invoices.try_mark_settled(
            &env.current_contract_address(),
            &invoice_hash,
            &verdict_id,
        ))?;
        // Tokens have their own error numbers, which would read as ours.
        TokenClient::new(&env, &token)
            .try_transfer(&payer, &invoice.beneficiary, &invoice.amount_minor)
            .map_err(|_| Error::TransferFailed)?
            .map_err(|_| Error::TransferFailed)?;
        ttl::bump_instance(&env);

        PaymentSettled {
            invoice_hash,
            amount_minor: invoice.amount_minor,
            token,
        }
        .publish(&env);
        Ok(invoice.amount_minor)
    }
}

/// The error for a refused verdict, matching the policy's reason.
fn refusal_error(env: &Env, reason: &Symbol) -> Error {
    [
        ("SUPPLIER_SUSPENDED", Error::SupplierSuspended),
        ("BENEFICIARY_MISMATCH", Error::BeneficiaryMismatch),
        ("AMOUNT_OVER_POLICY", Error::AmountOverPolicy),
        ("CURRENCY_NOT_ALLOWED", Error::CurrencyNotAllowed),
        ("COOLDOWN_ACTIVE", Error::CooldownActive),
    ]
    .into_iter()
    .find(|(name, _)| Symbol::new(env, name) == *reason)
    .map_or(Error::Unauthorized, |(_, error)| error)
}
