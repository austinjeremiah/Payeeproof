#![no_std]
//! Exchange rates from any SEP-40 price feed that quotes in US dollars, such as
//! Reflector. 1 USDC is counted as 1 dollar.

use payeeproof_common::{ttl, Error};
use soroban_sdk::{contract, contractclient, contractimpl, contracttype, Address, Env, Symbol};

/// The part of SEP-40 used here. The published crate needs an older SDK.
#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn base(env: Env) -> Asset;
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
enum DataKey {
    Feed,
    MaxAge,
}

#[contract]
pub struct OracleAdapter;

#[contractimpl]
impl OracleAdapter {
    /// Prices older than `max_age_secs` are refused. Nothing here can be changed
    /// later, so nobody can switch the feed.
    pub fn __constructor(env: Env, feed: Address, max_age_secs: u64) -> Result<(), Error> {
        // A feed that quotes in something else would give wrong amounts, not errors.
        if FeedClient::new(&env, &feed).base() != Asset::Other(Symbol::new(&env, "USD")) {
            return Err(Error::CurrencyNotAllowed);
        }
        let store = env.storage().instance();
        store.set(&DataKey::Feed, &feed);
        store.set(&DataKey::MaxAge, &max_age_secs);
        Ok(())
    }

    /// The dollar price of one unit of `currency` (for example EUR), how many
    /// decimals the price has, and when the feed set it.
    pub fn price_of(env: Env, currency: Symbol) -> Result<(i128, u32, u64), Error> {
        let store = env.storage().instance();
        let feed: Address = store.get(&DataKey::Feed).ok_or(Error::NotInitialized)?;
        let max_age: u64 = store.get(&DataKey::MaxAge).ok_or(Error::NotInitialized)?;

        ttl::bump_instance(&env);

        let feed = FeedClient::new(&env, &feed);
        let last = feed
            .lastprice(&Asset::Other(currency))
            .ok_or(Error::OracleStale)?;
        let age = env.ledger().timestamp().saturating_sub(last.timestamp);
        if age > max_age || last.price <= 0 {
            return Err(Error::OracleStale);
        }
        Ok((last.price, feed.decimals(), last.timestamp))
    }

    /// Converts an amount to USDC. Both have 7 decimals. Rounds down.
    pub fn to_usdc_minor(env: Env, currency: Symbol, amount_minor: i128) -> Result<i128, Error> {
        if amount_minor <= 0 {
            return Err(Error::InvalidAmount);
        }
        let (price, decimals, _) = Self::price_of(env, currency)?;
        10i128
            .checked_pow(decimals)
            .and_then(|one| Some(amount_minor.checked_mul(price)? / one))
            .ok_or(Error::InvalidAmount)
    }
}

#[cfg(test)]
mod test;
