//! Soroban archives entries whose TTL lapses. Every contract bumps what it
//! touches so records stay readable for 30 days after last use.

use soroban_sdk::{Env, IntoVal, Val};

/// Ledgers per day at a ~5s close time.
const DAY_LEDGERS: u32 = 17_280;
const THRESHOLD: u32 = DAY_LEDGERS * 7;
const EXTEND_TO: u32 = DAY_LEDGERS * 30;

pub fn bump_instance(env: &Env) {
    env.storage().instance().extend_ttl(THRESHOLD, EXTEND_TO);
}

pub fn bump<K: IntoVal<Env, Val>>(env: &Env, key: &K) {
    env.storage()
        .persistent()
        .extend_ttl(key, THRESHOLD, EXTEND_TO);
}
