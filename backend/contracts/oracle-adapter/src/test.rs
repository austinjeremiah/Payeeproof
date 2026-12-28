use super::*;
use soroban_sdk::{symbol_short, testutils::Ledger};

const NOW: u64 = 1_800_000_000;
const ONE: i128 = 100_000_000_000_000; // 1.0 with 14 decimals, like Reflector

#[contract]
struct MockFeed;

#[contractimpl]
impl MockFeed {
    pub fn __constructor(env: Env, base: Symbol) {
        env.storage().instance().set(&symbol_short!("base"), &base);
        env.storage().instance().set(&symbol_short!("dec"), &14u32);
    }
    pub fn base(env: Env) -> Asset {
        Asset::Other(
            env.storage()
                .instance()
                .get(&symbol_short!("base"))
                .unwrap(),
        )
    }
    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&symbol_short!("dec")).unwrap()
    }
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().instance().get(&asset)
    }
    pub fn set(env: Env, currency: Symbol, price: i128, timestamp: u64) {
        let data = PriceData { price, timestamp };
        env.storage().instance().set(&Asset::Other(currency), &data);
    }
    pub fn set_decimals(env: Env, decimals: u32) {
        env.storage()
            .instance()
            .set(&symbol_short!("dec"), &decimals);
    }
}

const EUR: Symbol = symbol_short!("EUR");

fn setup(env: &Env) -> (MockFeedClient<'_>, OracleAdapterClient<'_>) {
    env.ledger().set_timestamp(NOW);
    let feed = env.register(MockFeed, (symbol_short!("USD"),));
    let adapter = env.register(OracleAdapter, (&feed, 900u64));
    (
        MockFeedClient::new(env, &feed),
        OracleAdapterClient::new(env, &adapter),
    )
}

#[test]
fn converts_at_the_live_price() {
    let env = Env::default();
    let (feed, adapter) = setup(&env);
    feed.set(&EUR, &106_769_963_046_915, &(NOW - 60));

    assert_eq!(adapter.price_of(&EUR), (106_769_963_046_915, 14, NOW - 60));
    // 5,000 EUR at 1.06769963046915 is 5,338.4981523 USDC, rounded down.
    assert_eq!(adapter.to_usdc_minor(&EUR, &50_000_000_000), 53_384_981_523);
}

#[test]
fn accepts_a_price_until_the_age_limit() {
    let env = Env::default();
    let (feed, adapter) = setup(&env);

    feed.set(&EUR, &ONE, &(NOW - 900));
    assert_eq!(adapter.to_usdc_minor(&EUR, &7), 7);

    feed.set(&EUR, &ONE, &(NOW - 901));
    assert_eq!(adapter.try_price_of(&EUR), Err(Ok(Error::OracleStale)));
    assert_eq!(
        adapter.try_to_usdc_minor(&EUR, &7),
        Err(Ok(Error::OracleStale))
    );
}

#[test]
fn refuses_missing_and_impossible_prices() {
    let env = Env::default();
    let (feed, adapter) = setup(&env);
    assert_eq!(adapter.try_price_of(&EUR), Err(Ok(Error::OracleStale)));
    for price in [0, -1] {
        feed.set(&EUR, &price, &NOW);
        assert_eq!(adapter.try_price_of(&EUR), Err(Ok(Error::OracleStale)));
    }
}

#[test]
fn refuses_amounts_it_cannot_convert() {
    let env = Env::default();
    let (feed, adapter) = setup(&env);
    feed.set(&EUR, &ONE, &NOW);
    for amount in [0, -5, i128::MAX] {
        assert_eq!(
            adapter.try_to_usdc_minor(&EUR, &amount),
            Err(Ok(Error::InvalidAmount))
        );
    }
    feed.set_decimals(&39); // 10^39 doesn't fit in an i128
    assert_eq!(
        adapter.try_to_usdc_minor(&EUR, &7),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn cannot_be_deployed_on_a_feed_that_is_not_in_dollars() {
    let env = Env::default();
    let feed = env.register(MockFeed, (EUR,));
    env.register(OracleAdapter, (&feed, 900u64));
}
