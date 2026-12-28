use super::*;
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    IntoVal,
};

/// Behaves like a Blend pool for the two operations we use, and refuses others.
#[contract]
struct MockPool;

#[contracttype]
struct Config {
    index: u32,
}

#[contracttype]
struct Data {
    b_rate: i128,
}

#[contracttype]
struct Reserve {
    config: Config,
    data: Data,
}

const RATE: Symbol = symbol_short!("rate");
const INDEX: u32 = 3;

#[contractimpl]
impl MockPool {
    pub fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Positions {
        spender.require_auth();
        let me = env.current_contract_address();
        for r in requests {
            let token = TokenClient::new(&env, &r.address);
            let rate = rate(&env);
            let mut shares: i128 = env.storage().instance().get(&from).unwrap_or(0);
            match r.request_type {
                0 => {
                    token.transfer(&spender, &me, &r.amount);
                    shares += r.amount * RATE_ONE / rate;
                }
                1 => {
                    let out = r.amount.min(shares * rate / RATE_ONE);
                    assert!(out > 0, "nothing to withdraw");
                    token.transfer(&me, &to, &out);
                    shares -= (out * RATE_ONE + rate - 1) / rate;
                }
                _ => panic!("wrong operation"),
            }
            env.storage().instance().set(&from, &shares);
        }
        Self::get_positions(env, from)
    }
    pub fn get_positions(env: Env, address: Address) -> Positions {
        let mut supply = Map::new(&env);
        if let Some(shares) = env.storage().instance().get::<_, i128>(&address) {
            supply.set(INDEX, shares);
        }
        Positions {
            collateral: Map::new(&env),
            liabilities: Map::new(&env),
            supply,
        }
    }
    pub fn get_reserve(env: Env, _asset: Address) -> Reserve {
        Reserve {
            config: Config { index: INDEX },
            data: Data { b_rate: rate(&env) },
        }
    }
    pub fn set_rate(env: Env, rate: i128) {
        env.storage().instance().set(&RATE, &rate);
    }
}

fn rate(env: &Env) -> i128 {
    env.storage().instance().get(&RATE).unwrap_or(RATE_ONE)
}

struct World<'a> {
    env: Env,
    owner: Address,
    asset: Address,
    token: TokenClient<'a>,
    pool: MockPoolClient<'a>,
    treasury: TreasuryAdapterClient<'a>,
}

fn world<'a>() -> World<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let pool = env.register(MockPool, ());
    let treasury = env.register(TreasuryAdapter, (&pool,));
    let owner = Address::generate(&env);
    StellarAssetClient::new(&env, &asset).mint(&owner, &1_000);
    World {
        token: TokenClient::new(&env, &asset),
        pool: MockPoolClient::new(&env, &pool),
        treasury: TreasuryAdapterClient::new(&env, &treasury),
        owner,
        asset,
        env,
    }
}

#[test]
fn lends_money_and_takes_it_back() {
    let w = world();
    w.treasury.supply(&w.owner, &w.asset, &600);
    assert_eq!(w.token.balance(&w.owner), 400);
    assert_eq!(w.token.balance(&w.pool.address), 600);
    assert_eq!(w.treasury.balance(&w.owner, &w.asset), 600);

    assert_eq!(w.treasury.withdraw(&w.owner, &w.asset, &250), 250);
    assert_eq!(w.token.balance(&w.owner), 650);
    assert_eq!(w.treasury.balance(&w.owner, &w.asset), 350);
    assert_eq!(w.token.balance(&w.treasury.address), 0);
}

#[test]
fn counts_interest_and_withdraws_all_of_it() {
    let w = world();
    w.treasury.supply(&w.owner, &w.asset, &600);
    StellarAssetClient::new(&w.env, &w.asset).mint(&w.pool.address, &100);
    w.pool.set_rate(&(RATE_ONE * 11 / 10));

    assert_eq!(w.treasury.balance(&w.owner, &w.asset), 660);
    assert_eq!(w.treasury.withdraw(&w.owner, &w.asset, &i128::MAX), 660);
    assert_eq!(w.token.balance(&w.owner), 1_060);
    assert_eq!(w.treasury.balance(&w.owner, &w.asset), 0);
}

#[test]
fn refuses_amounts_below_one() {
    let w = world();
    let bad = Err(Ok(Error::InvalidAmount));
    for amount in [0, -1] {
        assert_eq!(w.treasury.try_supply(&w.owner, &w.asset, &amount), bad);
        assert!(
            w.treasury.try_withdraw(&w.owner, &w.asset, &amount) == Err(Ok(Error::InvalidAmount))
        );
    }
}

#[test]
fn a_failed_move_changes_nothing() {
    let w = world();
    let failed = Err(Ok(Error::TransferFailed));
    assert_eq!(w.treasury.try_supply(&w.owner, &w.asset, &1_001), failed);
    assert!(w.treasury.try_withdraw(&w.owner, &w.asset, &1) == Err(Ok(Error::TransferFailed)));
    assert_eq!(w.token.balance(&w.owner), 1_000);
    assert_eq!(w.treasury.balance(&w.owner, &w.asset), 0);
}

#[test]
fn nobody_can_move_someone_elses_money() {
    let w = world();
    w.treasury.supply(&w.owner, &w.asset, &600);

    // Someone else signs for themselves, but names the owner.
    let thief = Address::generate(&w.env);
    for (name, amount) in [("supply", 100i128), ("withdraw", 100)] {
        w.env.mock_auths(&[MockAuth {
            address: &thief,
            invoke: &MockAuthInvoke {
                contract: &w.treasury.address,
                fn_name: name,
                args: (&w.owner, &w.asset, amount).into_val(&w.env),
                sub_invokes: &[],
            },
        }]);
        assert!(match name {
            "supply" => w.treasury.try_supply(&w.owner, &w.asset, &amount).is_err(),
            _ => w
                .treasury
                .try_withdraw(&w.owner, &w.asset, &amount)
                .is_err(),
        });
    }
    assert_eq!(w.token.balance(&w.owner), 400);
    assert_eq!(w.treasury.balance(&w.owner, &w.asset), 600);
}
