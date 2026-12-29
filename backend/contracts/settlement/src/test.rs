use super::*;
use payeeproof_common::{
    testutils::{event_topics, test_env},
    types::Verdict,
};
use payeeproof_invoice_registry::{InvoiceRegistry, InvoiceRegistryClient as Invoices};
use payeeproof_payment_policy::{PaymentPolicy, PaymentPolicyClient as Policy};
use payeeproof_supplier_registry::{SupplierRegistry, SupplierRegistryClient as Suppliers};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec, IntoVal,
};

const USDC: Symbol = symbol_short!("USDC");
const EURC: Symbol = symbol_short!("EURC");
const NOW: u64 = 1_000_000;
const HOUR: u64 = 3_600;
const PRICE: i128 = 500;
const LIMIT: i128 = 1_000;
const FUNDS: i128 = 5_000;

/// All four real contracts and a Stellar asset as USDC. Invoice 1 is genuine.
/// Invoice 2 is the same one with the attacker's payout address.
struct World {
    env: Env,
    admin: Address,
    payer: Address,
    payout: Address,
    attacker: Address,
    supplier: BytesN<32>,
    usdc: Address,
    suppliers: Suppliers<'static>,
    invoices: Invoices<'static>,
    policy: Policy<'static>,
    settlement: SettlementClient<'static>,
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn new_token(env: &Env, holder: &Address) -> Address {
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();
    StellarAssetClient::new(env, &token).mint(holder, &FUNDS);
    token
}

impl World {
    fn new() -> Self {
        let env = test_env();
        env.ledger().set_timestamp(NOW);
        let admin = Address::generate(&env);
        let payer = Address::generate(&env);
        let payout = Address::generate(&env);
        let attacker = Address::generate(&env);
        let supplier = id(&env, 1);

        let suppliers = Suppliers::new(&env, &env.register(SupplierRegistry, (admin.clone(),)));
        let invoices = Invoices::new(&env, &env.register(InvoiceRegistry, (admin.clone(),)));
        let policy = Policy::new(
            &env,
            &env.register(
                PaymentPolicy,
                (
                    admin.clone(),
                    suppliers.address.clone(),
                    invoices.address.clone(),
                ),
            ),
        );
        let settlement = SettlementClient::new(
            &env,
            &env.register(
                Settlement,
                (
                    admin.clone(),
                    suppliers.address.clone(),
                    policy.address.clone(),
                    invoices.address.clone(),
                ),
            ),
        );
        let usdc = new_token(&env, &payer);

        suppliers.register_supplier(
            &admin,
            &supplier,
            &BytesN::from_array(&env, &[7; 1952]),
            &payout,
            &id(&env, 2),
        );
        policy.set_policy(&admin, &supplier, &LIMIT, &vec![&env, USDC, EURC], &0);
        invoices.set_settler(&admin, &settlement.address);
        settlement.set_token(&admin, &USDC, &usdc);

        let w = World {
            env,
            admin,
            payer,
            payout,
            attacker,
            supplier,
            usdc,
            suppliers,
            invoices,
            policy,
            settlement,
        };
        w.invoice(1, &w.payout, PRICE, USDC);
        w.invoice(2, &w.attacker, PRICE, USDC);
        w
    }

    fn invoice(&self, n: u8, beneficiary: &Address, amount: i128, currency: Symbol) {
        self.invoices.submit_invoice(
            &self.admin,
            &id(&self.env, n),
            &self.supplier,
            &amount,
            &currency,
            beneficiary,
            &0,
            &id(&self.env, 200),
        );
    }

    /// Evaluates invoice `n` and returns the verdict's id.
    fn verdict(&self, n: u8) -> BytesN<32> {
        let i = self.invoices.get_invoice(&id(&self.env, n));
        self.policy
            .evaluate(
                &i.invoice_hash,
                &i.supplier_id,
                &i.beneficiary,
                &i.amount_minor,
                &i.currency,
                &HOUR,
            )
            .verdict_id
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }

    fn pay_error(&self, n: u8, verdict: &BytesN<32>, token: &Address) -> Error {
        self.settlement
            .try_execute_payment(&self.payer, &id(&self.env, n), verdict, token)
            .unwrap_err()
            .unwrap()
    }

    /// Paying invoice `n` must fail with `error`, move nothing and leave the
    /// invoice open.
    fn assert_not_paid(&self, n: u8, verdict: &BytesN<32>, error: Error) {
        let settled = self.invoices.get_invoice(&id(&self.env, n)).settled;
        assert_eq!(self.pay_error(n, verdict, &self.usdc), error);
        assert_eq!(self.balance(&self.payer), FUNDS);
        assert_eq!(self.balance(&self.attacker), 0);
        assert_eq!(
            self.invoices.get_invoice(&id(&self.env, n)).settled,
            settled
        );
    }
}

/// Only the payer's signature is mocked here, so this also proves settlement
/// can close invoices by itself and needs nobody else to sign.
#[test]
fn pays_the_supplier_and_closes_the_invoice() {
    let w = World::new();
    let verdict = w.verdict(1);
    let invoice = id(&w.env, 1);

    let paid = w
        .settlement
        .mock_auths(&[MockAuth {
            address: &w.payer,
            invoke: &MockAuthInvoke {
                contract: &w.settlement.address,
                fn_name: "execute_payment",
                args: (&w.payer, &invoice, &verdict, &w.usdc).into_val(&w.env),
                sub_invokes: &[MockAuthInvoke {
                    contract: &w.usdc,
                    fn_name: "transfer",
                    args: (&w.payer, &w.payout, PRICE).into_val(&w.env),
                    sub_invokes: &[],
                }],
            },
        }])
        .execute_payment(&w.payer, &invoice, &verdict, &w.usdc);
    assert_eq!(
        event_topics(&w.env).last().unwrap(),
        &["payeeproof", "payment_settled"]
    );

    assert_eq!(paid, PRICE);
    assert_eq!(w.balance(&w.payout), PRICE);
    assert_eq!(w.balance(&w.payer), FUNDS - PRICE);
    let record = w.invoices.get_invoice(&invoice);
    assert!(record.settled);
    assert_eq!(record.settled_tx, Some(verdict));
}

#[test]
fn never_pays_the_attackers_address() {
    let w = World::new();
    w.assert_not_paid(2, &w.verdict(2), Error::BeneficiaryMismatch);
    // The genuine invoice's approval does not work for the fake one.
    w.assert_not_paid(2, &w.verdict(1), Error::InvoiceMismatch);
}

#[test]
fn an_invoice_is_paid_only_once() {
    let w = World::new();
    let verdict = w.verdict(1);
    w.settlement
        .execute_payment(&w.payer, &id(&w.env, 1), &verdict, &w.usdc);
    assert_eq!(
        w.pay_error(1, &verdict, &w.usdc),
        Error::InvoiceAlreadySettled
    );
    assert_eq!(w.balance(&w.payout), PRICE);
}

/// The approval was right when it was given. The world changed before payment.
#[test]
fn an_approval_dies_when_the_supplier_or_the_policy_changes() {
    let w = World::new();
    let verdict = w.verdict(1);
    let stricter = PRICE - 1;
    w.policy
        .set_policy(&w.admin, &w.supplier, &stricter, &vec![&w.env, USDC], &0);
    w.assert_not_paid(1, &verdict, Error::VerdictStale);

    let w = World::new();
    let verdict = w.verdict(1);
    w.suppliers.suspend_supplier(&w.admin, &w.supplier);
    w.assert_not_paid(1, &verdict, Error::VerdictStale);

    // Lifting the suspension needs a new approval too.
    w.suppliers.reactivate_supplier(&w.admin, &w.supplier);
    w.assert_not_paid(1, &verdict, Error::VerdictStale);
    w.settlement
        .execute_payment(&w.payer, &id(&w.env, 1), &w.verdict(1), &w.usdc);
}

#[test]
fn an_approval_expires() {
    let w = World::new();
    let verdict = w.verdict(1);
    w.env.ledger().set_timestamp(NOW + HOUR + 1);
    w.assert_not_paid(1, &verdict, Error::VerdictExpired);
    w.env.ledger().set_timestamp(NOW + HOUR);
    w.settlement
        .execute_payment(&w.payer, &id(&w.env, 1), &verdict, &w.usdc);
}

#[test]
fn refusals_keep_their_real_reason() {
    let w = World::new();
    w.invoice(3, &w.payout, LIMIT + 1, USDC);
    w.assert_not_paid(3, &w.verdict(3), Error::AmountOverPolicy);
    w.invoice(4, &w.payout, PRICE, symbol_short!("GBP"));
    w.assert_not_paid(4, &w.verdict(4), Error::CurrencyNotAllowed);
    w.suppliers.suspend_supplier(&w.admin, &w.supplier);
    w.assert_not_paid(1, &w.verdict(1), Error::SupplierSuspended);

    let cooldown = Symbol::new(&w.env, "COOLDOWN_ACTIVE");
    assert_eq!(refusal_error(&w.env, &cooldown), Error::CooldownActive);
}

#[test]
fn only_the_named_token_can_pay() {
    let w = World::new();
    let worthless = new_token(&w.env, &w.payer);
    assert_eq!(
        w.pay_error(1, &w.verdict(1), &worthless),
        Error::TokenNotAllowed
    );
    // The policy allows EURC but no token was named for it.
    w.invoice(3, &w.payout, PRICE, EURC);
    assert_eq!(
        w.pay_error(3, &w.verdict(3), &w.usdc),
        Error::TokenNotAllowed
    );
    assert!(!w.invoices.get_invoice(&id(&w.env, 1)).settled);
}

/// The move from our test USDC to Circle's.
#[test]
fn the_admin_can_replace_the_token() {
    let w = World::new();
    let circle = new_token(&w.env, &w.payer);
    assert_eq!(
        w.settlement.try_set_token(&w.attacker, &USDC, &circle),
        Err(Ok(Error::Unauthorized))
    );
    w.settlement.set_token(&w.admin, &USDC, &circle);
    assert_eq!(w.settlement.get_token(&USDC), circle);

    let verdict = w.verdict(1);
    w.assert_not_paid(1, &verdict, Error::TokenNotAllowed);
    w.settlement
        .execute_payment(&w.payer, &id(&w.env, 1), &verdict, &circle);
}

#[test]
fn a_failed_transfer_leaves_the_invoice_open() {
    let w = World::new();
    let poor = Address::generate(&w.env);
    let verdict = w.verdict(1);
    assert_eq!(
        w.settlement
            .try_execute_payment(&poor, &id(&w.env, 1), &verdict, &w.usdc),
        Err(Ok(Error::TransferFailed))
    );
    assert!(!w.invoices.get_invoice(&id(&w.env, 1)).settled);
}

#[test]
fn nothing_moves_without_the_payers_signature() {
    let w = World::new();
    let verdict = w.verdict(1);
    w.env.set_auths(&[]);
    assert!(w
        .settlement
        .try_execute_payment(&w.payer, &id(&w.env, 1), &verdict, &w.usdc)
        .is_err());
    assert!(w
        .settlement
        .try_set_token(&w.admin, &USDC, &w.usdc)
        .is_err());
    assert_eq!(w.balance(&w.payer), FUNDS);
}

/// A policy contract that approves anything, standing in for a buggy one.
#[contract]
struct YesPolicy;

#[contractimpl]
impl YesPolicy {
    pub fn get_verdict(env: Env, verdict_id: BytesN<32>) -> Verdict {
        let zero = id(&env, 0);
        let registry: Address = env.storage().instance().get(&USDC).unwrap();
        let supplier_id = id(&env, 1);
        Verdict {
            verdict_id,
            invoice_hash: id(&env, 2),
            registry_hash: Suppliers::new(&env, &registry).registry_hash(&supplier_id),
            supplier_id,
            policy_hash: zero.clone(),
            intent_hash: zero.clone(),
            context_hash: zero,
            allowed: true,
            reason: symbol_short!("OK"),
            expiry: u64::MAX,
        }
    }

    pub fn policy_hash(env: Env, _supplier_id: BytesN<32>) -> BytesN<32> {
        id(&env, 0)
    }
}

#[test]
fn a_broken_policy_still_cannot_redirect_money() {
    let mut w = World::new();
    let yes = w.env.register(YesPolicy, ());
    w.env.as_contract(&yes, || {
        w.env.storage().instance().set(&USDC, &w.suppliers.address)
    });
    let settlement = w.env.register(
        Settlement,
        (
            w.admin.clone(),
            w.suppliers.address.clone(),
            yes,
            w.invoices.address.clone(),
        ),
    );
    w.settlement = SettlementClient::new(&w.env, &settlement);
    w.settlement.set_token(&w.admin, &USDC, &w.usdc);
    w.invoices.set_settler(&w.admin, &settlement);
    w.assert_not_paid(2, &id(&w.env, 5), Error::BeneficiaryMismatch);
}
