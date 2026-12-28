use soroban_sdk::{Address, Env, IntoVal, Val};

use crate::Error;

/// Requires `who` to have signed and to be the address stored under `role`.
pub fn require_role<K: IntoVal<Env, Val>>(env: &Env, role: &K, who: &Address) -> Result<(), Error> {
    who.require_auth();
    if address(env, role)? != *who {
        return Err(Error::Unauthorized);
    }
    Ok(())
}

/// An address kept in instance storage, such as a role or a linked contract.
pub fn address<K: IntoVal<Env, Val>>(env: &Env, key: &K) -> Result<Address, Error> {
    env.storage()
        .instance()
        .get(key)
        .ok_or(Error::NotInitialized)
}
