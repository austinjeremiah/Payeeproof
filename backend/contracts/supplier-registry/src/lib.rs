#![no_std]

mod events;
mod storage;
#[cfg(test)]
mod test;

use events::{
    ApproverChanged, DestChangeApproved, DestChangeRequested, SupplierReactivated,
    SupplierRegistered, SupplierSuspended,
};
use payeeproof_common::{
    hashing::{address_commit, be_u32, be_u64, h},
    ttl,
    types::{PendingChange, Supplier, SupplierStatus},
    Error,
};
use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env};
use storage::DataKey;

/// Domain separation: a signature made for anything else never verifies here.
const DEST_CHANGE_CONTEXT: &[u8] = b"PAYEEPROOF-DEST-CHANGE-V1";
const NETWORK_ID_TESTNET: u32 = 2;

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

    /// Lifts a suspension. The payout address stays the one the supplier signed
    /// for. Counts as a change to the supplier, so approvals given before the
    /// suspension stay stale instead of becoming payable again, and the policy's
    /// cooldown starts over.
    pub fn reactivate_supplier(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
    ) -> Result<(), Error> {
        Self::require_admin(&env, &admin)?;

        let mut s = Self::load(&env, &supplier_id)?;
        if s.status == SupplierStatus::Suspended {
            s.status = SupplierStatus::Active;
            s.last_change_at = env.ledger().timestamp();
            Self::store(&env, &s);

            SupplierReactivated { supplier_id }.publish(&env);
        }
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

    /// Step 1: the supplier asks to be paid at a new address.
    ///
    /// Anyone may submit this. The supplier has no Stellar account, only an
    /// ML-DSA-65 key, so the signature is the authorization: the host aborts
    /// the whole transaction if it does not verify.
    pub fn request_destination_change(
        env: Env,
        supplier_id: BytesN<32>,
        new_destination: Address,
        nonce: u64,
        signature: BytesN<3309>,
    ) -> Result<(), Error> {
        let s = Self::load_not_suspended(&env, &supplier_id)?;
        // A pending request uses up its nonce, so a newer request replaces it
        // and the replaced signature can never be submitted again.
        if nonce != Self::last_nonce(&env, &s) + 1 {
            return Err(Error::InvalidNonce);
        }

        env.crypto().ml_dsa_65_verify(
            &s.mldsa_public_key,
            &Self::dest_change_message(
                env.clone(),
                supplier_id.clone(),
                new_destination.clone(),
                nonce,
            ),
            &signature,
            &Bytes::from_slice(&env, DEST_CHANGE_CONTEXT),
        );

        let key = DataKey::Pending(supplier_id.clone());
        env.storage().persistent().set(
            &key,
            &PendingChange {
                new_destination: new_destination.clone(),
                nonce,
                requested_at: env.ledger().timestamp(),
            },
        );
        ttl::bump(&env, &key);

        DestChangeRequested {
            supplier_id,
            new_destination,
            nonce,
        }
        .publish(&env);
        Ok(())
    }

    /// Step 2: the buyer confirms, and only now does the payout address move.
    pub fn approve_destination_change(
        env: Env,
        approver: Address,
        supplier_id: BytesN<32>,
    ) -> Result<Address, Error> {
        approver.require_auth();
        if Self::get_approver(env.clone()).ok_or(Error::NotInitialized)? != approver {
            return Err(Error::Unauthorized);
        }

        // Checked again here: the supplier may have been suspended since step 1.
        let mut s = Self::load_not_suspended(&env, &supplier_id)?;
        let pending = Self::get_pending_change(env.clone(), supplier_id.clone())
            .ok_or(Error::NoPendingChange)?;

        let old_destination = s.payout_destination;
        s.payout_destination = pending.new_destination.clone();
        s.nonce = pending.nonce;
        s.last_change_at = env.ledger().timestamp();
        Self::store(&env, &s);
        env.storage()
            .persistent()
            .remove(&DataKey::Pending(supplier_id.clone()));

        DestChangeApproved {
            supplier_id,
            old_destination,
            new_destination: pending.new_destination.clone(),
        }
        .publish(&env);
        Ok(pending.new_destination)
    }

    /// The 87 bytes the supplier signs (00-CONTRACT section 8.3). Callable so
    /// off-chain signers can check their own bytes against the contract's.
    pub fn dest_change_message(
        env: Env,
        supplier_id: BytesN<32>,
        new_destination: Address,
        nonce: u64,
    ) -> Bytes {
        let mut buf = Bytes::from_slice(&env, b"PAYEEPROOF\x01");
        buf.append(&Bytes::from(supplier_id));
        buf.append(&Bytes::from(address_commit(&env, &new_destination)));
        buf.append(&be_u64(&env, nonce));
        buf.append(&be_u32(&env, NETWORK_ID_TESTNET));
        buf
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

    /// Last nonce used, counting a pending request; 0 for an unknown supplier.
    /// The next request must be signed with this plus one.
    pub fn get_nonce(env: Env, supplier_id: BytesN<32>) -> u64 {
        Self::load(&env, &supplier_id).map_or(0, |s| Self::last_nonce(&env, &s))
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

    fn load_not_suspended(env: &Env, supplier_id: &BytesN<32>) -> Result<Supplier, Error> {
        let s = Self::load(env, supplier_id)?;
        if s.status == SupplierStatus::Suspended {
            return Err(Error::SupplierSuspended);
        }
        Ok(s)
    }

    fn last_nonce(env: &Env, s: &Supplier) -> u64 {
        Self::get_pending_change(env.clone(), s.supplier_id.clone()).map_or(s.nonce, |p| p.nonce)
    }

    fn store(env: &Env, s: &Supplier) {
        let key = DataKey::Supplier(s.supplier_id.clone());
        env.storage().persistent().set(&key, s);
        ttl::bump(env, &key);
    }
}
