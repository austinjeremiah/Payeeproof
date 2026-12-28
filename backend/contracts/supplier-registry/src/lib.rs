#![no_std]

mod events;
mod storage;
#[cfg(test)]
mod test;

use events::{ApproverChanged, SupplierRegistered, SupplierSuspended};
use payeeproof_common::{
    hashing::{address_commit, be_u64, h},
    ttl,
    types::{PendingChange, Supplier, SupplierStatus},
    Error,
};
use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env};
use storage::DataKey;

#[contract]
pub struct SupplierRegistry;

#[contractimpl]
impl SupplierRegistry {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    pub fn register_supplier(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
        mldsa_public_key: BytesN<1952>,
        payout_destination: Address,
        metadata_hash: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_admin(&env, &admin)?;

        if env
            .storage()
            .persistent()
            .has(&DataKey::Supplier(supplier_id.clone()))
        {
            return Err(Error::SupplierExists);
        }

        Self::store(
            &env,
            &Supplier {
                supplier_id: supplier_id.clone(),
                mldsa_public_key,
                payout_destination: payout_destination.clone(),
                metadata_hash,
                status: SupplierStatus::Active,
                nonce: 0,
                last_change_at: 0,
            },
        );

        SupplierRegistered {
            supplier_id,
            destination: payout_destination,
        }
        .publish(&env);
        Ok(())
    }

    pub fn suspend_supplier(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_admin(&env, &admin)?;

        let mut s = Self::load(&env, &supplier_id)?;
        s.status = SupplierStatus::Suspended;
        Self::store(&env, &s);

        SupplierSuspended { supplier_id }.publish(&env);
        Ok(())
    }

    /// Names the buyer account that approves payout address changes. The admin
    /// can replace it, but cannot redirect a supplier with it alone: a change
    /// also needs the supplier's own ML-DSA signature.
    pub fn set_approver(env: Env, admin: Address, approver: Address) -> Result<(), Error> {
        Self::require_admin(&env, &admin)?;
        env.storage().instance().set(&DataKey::Approver, &approver);
        ApproverChanged { approver }.publish(&env);
        Ok(())
    }

    pub fn get_approver(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Approver)
    }

    pub fn get_supplier(env: Env, supplier_id: BytesN<32>) -> Result<Supplier, Error> {
        Self::load(&env, &supplier_id)
    }

    pub fn get_destination(env: Env, supplier_id: BytesN<32>) -> Result<Address, Error> {
        Ok(Self::load(&env, &supplier_id)?.payout_destination)
    }

    pub fn get_pending_change(env: Env, supplier_id: BytesN<32>) -> Option<PendingChange> {
        env.storage()
            .persistent()
            .get(&DataKey::Pending(supplier_id))
    }

    /// Nonce of the last applied change; 0 for an unknown supplier.
    pub fn get_nonce(env: Env, supplier_id: BytesN<32>) -> u64 {
        Self::load(&env, &supplier_id).map_or(0, |s| s.nonce)
    }

    /// Fingerprint of the supplier state a payment decision was made against.
    /// Settlement recomputes it and refuses to pay if it moved.
    pub fn registry_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error> {
        let s = Self::load(&env, &supplier_id)?;
        let status = match s.status {
            SupplierStatus::Pending => 0u8,
            SupplierStatus::Active => 1,
            SupplierStatus::Suspended => 2,
        };

        let mut buf = Bytes::from(s.supplier_id);
        buf.append(&Bytes::from(address_commit(&env, &s.payout_destination)));
        buf.append(&be_u64(&env, s.nonce));
        buf.append(&be_u64(&env, s.last_change_at));
        buf.push_back(status);
        Ok(h(&env, &buf))
    }
}

// Kept out of `#[contractimpl]` so none of this is callable from outside.
impl SupplierRegistry {
    fn require_admin(env: &Env, who: &Address) -> Result<(), Error> {
        who.require_auth();
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        if admin != *who {
            return Err(Error::Unauthorized);
        }
        ttl::bump_instance(env);
        Ok(())
    }

    fn load(env: &Env, supplier_id: &BytesN<32>) -> Result<Supplier, Error> {
        let key = DataKey::Supplier(supplier_id.clone());
        let s = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::SupplierNotFound)?;
        ttl::bump(env, &key);
        ttl::bump_instance(env);
        Ok(s)
    }

    fn store(env: &Env, s: &Supplier) {
        let key = DataKey::Supplier(s.supplier_id.clone());
        env.storage().persistent().set(&key, s);
        ttl::bump(env, &key);
    }
}
