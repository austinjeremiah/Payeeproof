#![no_std]
//! Lends idle money to one Blend pool, where it earns interest, and takes it
//! back when an invoice has to be paid. The position belongs to the owner in
//! Blend itself. This contract never holds money.

use payeeproof_common::{ttl, Error};
use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, symbol_short, token::TokenClient, vec,
    Address, Env, Map, Symbol, TryFromVal, Val, Vec,
};

// Blend's own numbers (RequestType in blend-contracts-v2). A wrong one doesn't
// fail, it does something else: 4, for example, is borrow.
const SUPPLY: u32 = 0;
const WITHDRAW: u32 = 1;

/// Blend stores its rates with 12 decimals.
const RATE_ONE: i128 = 1_000_000_000_000;

/// The part of a Blend v2 pool used here. The published crate needs an older SDK.
#[contractclient(name = "PoolClient")]
pub trait Pool {
    fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Val;
    fn get_positions(env: Env, address: Address) -> Positions;
    fn get_reserve(env: Env, asset: Address) -> Map<Symbol, Val>;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Request {
    pub address: Address,
    pub amount: i128,
    pub request_type: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Positions {
    pub collateral: Map<u32, i128>,
    pub liabilities: Map<u32, i128>,
    pub supply: Map<u32, i128>,
}

const POOL: Symbol = symbol_short!("pool");

#[contract]
pub struct TreasuryAdapter;

#[contractimpl]
impl TreasuryAdapter {
    /// The pool can't be changed later.
    pub fn __constructor(env: Env, pool: Address) {
        env.storage().instance().set(&POOL, &pool);
    }

    /// Lends `amount` of `asset` to the pool. It must be one of the pool's assets.
    pub fn supply(env: Env, from: Address, asset: Address, amount: i128) -> Result<(), Error> {
        submit(&env, &from, &asset, amount, SUPPLY)
    }

    /// Takes `amount` back and returns what was really paid out. Asking for more
    /// than there is takes out everything.
    pub fn withdraw(env: Env, to: Address, asset: Address, amount: i128) -> Result<i128, Error> {
        let token = TokenClient::new(&env, &asset);
        let before = token.balance(&to);
        submit(&env, &to, &asset, amount, WITHDRAW)?;
        Ok(token.balance(&to) - before)
    }

    /// What `owner` has in the pool now, with the interest earned so far.
    pub fn balance(env: Env, owner: Address, asset: Address) -> Result<i128, Error> {
        let pool = pool(&env)?;
        let reserve = pool.get_reserve(&asset);
        let index: u32 = field(&env, &reserve, "config", "index")?;
        let rate: i128 = field(&env, &reserve, "data", "b_rate")?;
        let shares = pool.get_positions(&owner).supply.get(index).unwrap_or(0);
        Ok(shares.checked_mul(rate).ok_or(Error::InvalidAmount)? / RATE_ONE)
    }
}

fn pool(env: &Env) -> Result<PoolClient<'_>, Error> {
    let address: Address = env
        .storage()
        .instance()
        .get(&POOL)
        .ok_or(Error::NotInitialized)?;
    Ok(PoolClient::new(env, &address))
}

fn submit(
    env: &Env,
    owner: &Address,
    asset: &Address,
    amount: i128,
    kind: u32,
) -> Result<(), Error> {
    owner.require_auth();
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    ttl::bump_instance(env);
    let request = Request {
        address: asset.clone(),
        amount,
        request_type: kind,
    };
    // Some of Blend's error numbers mean something else in our list.
    match pool(env)?.try_submit(owner, owner, owner, &vec![env, request]) {
        Ok(Ok(_)) => Ok(()),
        _ => Err(Error::TransferFailed),
    }
}

/// Reads `reserve.<group>.<name>` without listing all of Blend's other fields.
fn field<T: TryFromVal<Env, Val>>(
    env: &Env,
    reserve: &Map<Symbol, Val>,
    group: &str,
    name: &str,
) -> Result<T, Error> {
    let group: Map<Symbol, Val> = reserve
        .get(Symbol::new(env, group))
        .and_then(|v| Map::try_from_val(env, &v).ok())
        .ok_or(Error::NotInitialized)?;
    group
        .get(Symbol::new(env, name))
        .and_then(|v| T::try_from_val(env, &v).ok())
        .ok_or(Error::NotInitialized)
}

#[cfg(test)]
mod test;
