extern crate std;

use super::*;
use ml_dsa::{Keypair, MlDsa65, SigningKey};
use payeeproof_common::testutils::{event_topics, test_env};
use payeeproof_invoice_registry::{InvoiceRegistry, InvoiceRegistryClient as Invoices};
use payeeproof_supplier_registry::{SupplierRegistry, SupplierRegistryClient as Suppliers};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger as _},
    vec,
};

const USDC: Symbol = symbol_short!("USDC");
const NOW: u64 = 1_000_000;
const HOUR: u64 = 3_600;
const LIMIT: i128 = 1_000;

/// The real supplier and invoice registries wired to the policy contract, with
/// supplier 1 allowed up to LIMIT in USDC and a one-hour cooldown.
struct World {
    env: Env,
    admin: Address,
    supplier: BytesN<32>,
    payout: Address,
    suppliers: Suppliers<'static>,
    invoices: Invoices<'static>,
    policy: PaymentPolicyClient<'static>,
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn supplier_key() -> SigningKey<MlDsa65> {
    SigningKey::from_seed(&[1; 32].into())
}

impl World {
    fn new() -> Self {
        let env = test_env();
        env.ledger().set_timestamp(NOW);
        let admin = Address::generate(&env);
        let payout = Address::generate(&env);
        let supplier = id(&env, 1);

        let suppliers = Suppliers::new(&env, &env.register(SupplierRegistry, (admin.clone(),)));
        let invoices = Invoices::new(&env, &env.register(InvoiceRegistry, (admin.clone(),)));
        let policy = PaymentPolicyClient::new(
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

        let pk = supplier_key().verifying_key().encode();
        suppliers.register_supplier(
            &admin,
            &supplier,
            &BytesN::from_array(&env, pk.as_slice().try_into().unwrap()),
            &payout,
            &id(&env, 2),
        );
        policy.set_policy(&admin, &supplier, &LIMIT, &vec![&env, USDC], &HOUR);

        World {
            env,
            admin,
            supplier,
            payout,
            suppliers,
            invoices,
            policy,
        }
    }

    /// Records invoice `n` for supplier 1.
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

    /// Evaluates invoice `n` with the values it was recorded with.
    fn evaluate(&self, n: u8) -> Verdict {
        let i = self.invoices.get_invoice(&id(&self.env, n));
        self.policy.evaluate(
            &i.invoice_hash,
            &i.supplier_id,
            &i.beneficiary,
            &i.amount_minor,
            &i.currency,
            &HOUR,
        )
    }

    fn evaluate_error(
        &self,
        n: u8,
        supplier: &BytesN<32>,
        beneficiary: &Address,
        amount: i128,
        currency: Symbol,
    ) -> Error {
        self.policy
            .try_evaluate(
                &id(&self.env, n),
                supplier,
                beneficiary,
                &amount,
                &currency,
                &HOUR,
            )
            .unwrap_err()
            .unwrap()
    }

    fn assert_refused(&self, n: u8, reason: &str) {
        let v = self.evaluate(n);
        assert_eq!(
            (v.allowed, v.reason),
            (false, Symbol::new(&self.env, reason))
        );
    }

    /// A real signed and approved payout address change.
    fn change_payout(&self, new: &Address) {
        let message = self
            .suppliers
            .dest_change_message(&self.supplier, new, &1)
            .iter()
            .collect::<std::vec::Vec<u8>>();
        let sig = supplier_key()
            .expanded_key()
            .sign_deterministic(&message, b"PAYEEPROOF-DEST-CHANGE-V1")
            .unwrap()
            .encode();
        self.suppliers.request_destination_change(
            &self.supplier,
            new,
            &1,
            &BytesN::from_array(&self.env, sig.as_slice().try_into().unwrap()),
        );
        self.suppliers.set_approver(&self.admin, &self.admin);
        self.suppliers
            .approve_destination_change(&self.admin, &self.supplier);
    }
}

#[test]
fn allows_a_clean_invoice_and_stores_the_verdict() {
    let w = World::new();
    w.invoice(1, &w.payout, LIMIT, USDC);

    let v = w.evaluate(1);
    assert_eq!(event_topics(&w.env), [["payeeproof", "verdict_issued"]]);
    assert!(v.allowed);
    assert_eq!(v.reason, Symbol::new(&w.env, "OK"));
    assert_eq!(v.expiry, NOW + HOUR);
    assert_eq!(v.registry_hash, w.suppliers.registry_hash(&w.supplier));
    assert_eq!(v.policy_hash, w.policy.policy_hash(&w.supplier));
    assert_eq!(w.policy.get_verdict(&v.verdict_id), v);
}

#[test]
fn refuses_a_swapped_payout_address() {
    let w = World::new();
    w.invoice(1, &Address::generate(&w.env), LIMIT, USDC);
    w.assert_refused(1, "BENEFICIARY_MISMATCH");
    assert_eq!(
        event_topics(&w.env),
        [
            ["payeeproof", "verdict_issued"],
            ["payeeproof", "payment_blocked"]
        ]
    );
}

#[test]
fn refuses_amounts_over_the_limit_and_other_currencies() {
    let w = World::new();
    w.invoice(1, &w.payout, LIMIT + 1, USDC);
    w.assert_refused(1, "AMOUNT_OVER_POLICY");
    w.invoice(2, &w.payout, LIMIT, symbol_short!("EURC"));
    w.assert_refused(2, "CURRENCY_NOT_ALLOWED");
}

#[test]
fn refuses_a_suspended_supplier() {
    let w = World::new();
    w.invoice(1, &w.payout, LIMIT, USDC);
    w.suppliers.suspend_supplier(&w.admin, &w.supplier);
    w.assert_refused(1, "SUPPLIER_SUSPENDED");
}

/// The bypass: claim a small amount to get an approval for a large invoice.
#[test]
fn claims_must_match_the_recorded_invoice() {
    let w = World::new();
    let huge = LIMIT * 50;
    w.invoice(1, &w.payout, huge, USDC);
    let mismatch = Error::InvoiceMismatch;

    let (s, p) = (&w.supplier, &w.payout);
    assert_eq!(w.evaluate_error(1, s, p, 1, USDC), mismatch);
    assert_eq!(
        w.evaluate_error(1, s, &Address::generate(&w.env), huge, USDC),
        mismatch
    );
    assert_eq!(
        w.evaluate_error(1, s, p, huge, symbol_short!("EURC")),
        mismatch
    );
    assert_eq!(w.evaluate_error(1, &id(&w.env, 9), p, huge, USDC), mismatch);
    // Told the truth, the limit applies.
    w.assert_refused(1, "AMOUNT_OVER_POLICY");
}

#[test]
fn a_changed_address_is_refused_until_the_cooldown_ends() {
    let w = World::new();
    let new = Address::generate(&w.env);
    w.change_payout(&new);
    w.invoice(1, &new, LIMIT, USDC);

    w.assert_refused(1, "COOLDOWN_ACTIVE");
    w.env.ledger().set_timestamp(NOW + HOUR - 1);
    w.assert_refused(1, "COOLDOWN_ACTIVE");
    w.env.ledger().set_timestamp(NOW + HOUR);
    assert!(w.evaluate(1).allowed);
}

#[test]
fn a_zero_cooldown_allows_payment_right_after_a_change() {
    let w = World::new();
    let new = Address::generate(&w.env);
    w.policy
        .set_policy(&w.admin, &w.supplier, &LIMIT, &vec![&w.env, USDC], &0);
    w.change_payout(&new);
    w.invoice(1, &new, LIMIT, USDC);
    assert!(w.evaluate(1).allowed);
    // The old address stops working at the same moment.
    w.invoice(2, &w.payout, LIMIT, USDC);
    w.assert_refused(2, "BENEFICIARY_MISMATCH");
}

#[test]
fn an_extreme_cooldown_does_not_overflow() {
    let w = World::new();
    let new = Address::generate(&w.env);
    w.policy.set_policy(
        &w.admin,
        &w.supplier,
        &LIMIT,
        &vec![&w.env, USDC],
        &u64::MAX,
    );
    w.change_payout(&new);
    w.invoice(1, &new, LIMIT, USDC);
    w.assert_refused(1, "COOLDOWN_ACTIVE");
}

#[test]
fn a_verdict_cannot_outlive_a_day() {
    let w = World::new();
    w.invoice(1, &w.payout, LIMIT, USDC);
    let v = w.policy.evaluate(
        &id(&w.env, 1),
        &w.supplier,
        &w.payout,
        &LIMIT,
        &USDC,
        &u64::MAX,
    );
    assert_eq!(v.expiry, NOW + 24 * HOUR);
}

/// On the network an id that moved with the clock would point at a storage key
/// the simulated transaction never declared, and every evaluate would fail.
#[test]
fn the_verdict_id_does_not_depend_on_the_clock() {
    let w = World::new();
    w.invoice(1, &w.payout, LIMIT, USDC);
    let first = w.evaluate(1);

    w.env.ledger().set_timestamp(NOW + 10);
    w.env
        .ledger()
        .set_sequence_number(w.env.ledger().sequence() + 2);
    let later = w.evaluate(1);
    assert_eq!(later.verdict_id, first.verdict_id);
    assert_eq!(later.expiry, first.expiry + 10);
    assert_ne!(later.context_hash, first.context_hash);

    // Someone else asking for a zero lifetime cannot expire this verdict.
    let short = w
        .policy
        .evaluate(&id(&w.env, 1), &w.supplier, &w.payout, &LIMIT, &USDC, &0);
    assert_ne!(short.verdict_id, first.verdict_id);
    assert_eq!(w.policy.get_verdict(&first.verdict_id), later);
}

#[test]
fn the_verdict_changes_with_the_state_behind_it() {
    let w = World::new();
    w.invoice(1, &w.payout, LIMIT, USDC);
    let before = w.evaluate(1);

    w.policy.set_policy(
        &w.admin,
        &w.supplier,
        &(LIMIT * 2),
        &vec![&w.env, USDC],
        &HOUR,
    );
    let new_policy = w.evaluate(1);
    assert_ne!(new_policy.policy_hash, before.policy_hash);
    assert_ne!(new_policy.verdict_id, before.verdict_id);

    w.suppliers.suspend_supplier(&w.admin, &w.supplier);
    let new_state = w.evaluate(1);
    assert_ne!(new_state.registry_hash, before.registry_hash);
    assert_ne!(new_state.verdict_id, new_policy.verdict_id);
}

#[test]
fn errors_from_other_contracts_keep_their_meaning() {
    let w = World::new();
    let (s, p) = (&w.supplier, &w.payout);
    assert_eq!(w.evaluate_error(1, s, p, 1, USDC), Error::InvoiceNotFound);

    // Recorded for a supplier nobody registered.
    let ghost = id(&w.env, 9);
    w.invoices.submit_invoice(
        &w.admin,
        &id(&w.env, 1),
        &ghost,
        &1,
        &USDC,
        p,
        &0,
        &id(&w.env, 200),
    );
    assert_eq!(
        w.evaluate_error(1, &ghost, p, 1, USDC),
        Error::SupplierNotFound
    );

    // Already paid.
    w.invoice(2, p, 1, USDC);
    w.invoices.set_settler(&w.admin, &w.admin);
    w.invoices
        .mark_settled(&w.admin, &id(&w.env, 2), &id(&w.env, 3));
    assert_eq!(
        w.evaluate_error(2, s, p, 1, USDC),
        Error::InvoiceAlreadySettled
    );

    assert_eq!(
        w.policy.try_get_verdict(&id(&w.env, 7)),
        Err(Ok(Error::VerdictNotFound))
    );
    assert_eq!(
        w.policy.try_policy_hash(&ghost),
        Err(Ok(Error::PolicyNotFound))
    );
}

#[test]
fn only_the_admin_sets_policy() {
    let w = World::new();
    let before = w.policy.policy_hash(&w.supplier);
    let stranger = Address::generate(&w.env);
    let none = vec![&w.env];
    assert_eq!(
        w.policy
            .try_set_policy(&stranger, &w.supplier, &i128::MAX, &none, &0),
        Err(Ok(Error::Unauthorized))
    );
    w.env.set_auths(&[]);
    assert!(w
        .policy
        .try_set_policy(&w.admin, &w.supplier, &i128::MAX, &none, &0)
        .is_err());
    assert_eq!(w.policy.policy_hash(&w.supplier), before);
}
