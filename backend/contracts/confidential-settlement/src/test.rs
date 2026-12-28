extern crate std;

use super::*;
use ml_dsa::{Keypair, MlDsa65, SigningKey};
use payeeproof_common::testutils::{event_topics, test_env};
use payeeproof_invoice_registry::{InvoiceRegistry, InvoiceRegistryClient as Invoices};
use payeeproof_supplier_registry::{SupplierRegistry, SupplierRegistryClient as Suppliers};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    vec, IntoVal, Symbol, Vec,
};

const NOW: u64 = 1_000_000;
const HOUR: u64 = 3_600;
const LOG: Symbol = symbol_short!("log");

/// Records who paid whom. Refuses empty data, as the real one refuses a bad proof.
#[contract]
struct MockToken;

#[contractimpl]
impl MockToken {
    pub fn confidential_transfer(env: Env, from: Address, to: Address, data: Bytes) {
        from.require_auth();
        assert!(!data.is_empty(), "bad proof");
        let mut log = Self::log(env.clone());
        log.push_back((from, to));
        env.storage().instance().set(&LOG, &log);
    }
    pub fn log(env: Env) -> Vec<(Address, Address)> {
        env.storage().instance().get(&LOG).unwrap_or(vec![&env])
    }
}

struct World {
    env: Env,
    admin: Address,
    payer: Address,
    payout: Address,
    supplier: BytesN<32>,
    data: Bytes,
    suppliers: Suppliers<'static>,
    invoices: Invoices<'static>,
    token: MockTokenClient<'static>,
    settlement: ConfidentialSettlementClient<'static>,
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn supplier_key() -> SigningKey<MlDsa65> {
    SigningKey::from_seed(&[7; 32].into())
}

impl World {
    fn new(cooldown: u64) -> Self {
        let env = test_env();
        env.ledger().set_timestamp(NOW);
        let admin = Address::generate(&env);
        let payout = Address::generate(&env);
        let supplier = id(&env, 1);
        let suppliers = Suppliers::new(&env, &env.register(SupplierRegistry, (admin.clone(),)));
        let invoices = Invoices::new(&env, &env.register(InvoiceRegistry, (admin.clone(),)));
        let token = MockTokenClient::new(&env, &env.register(MockToken, ()));
        let settlement = env.register(
            ConfidentialSettlement,
            (
                suppliers.address.clone(),
                invoices.address.clone(),
                token.address.clone(),
                cooldown,
            ),
        );
        let public_key = supplier_key().verifying_key().encode();
        suppliers.register_supplier(
            &admin,
            &supplier,
            &BytesN::from_array(&env, public_key.as_slice().try_into().unwrap()),
            &payout,
            &id(&env, 2),
        );
        World {
            payer: Address::generate(&env),
            data: Bytes::from_array(&env, &[1, 2, 3]),
            settlement: ConfidentialSettlementClient::new(&env, &settlement),
            env,
            admin,
            payout,
            supplier,
            suppliers,
            invoices,
            token,
        }
    }

    fn pay(&self, payment_ref: u8) -> Result<(), Error> {
        self.settlement
            .try_execute_confidential_payment(
                &self.payer,
                &id(&self.env, payment_ref),
                &self.supplier,
                &self.data,
            )
            .map(|ok| ok.unwrap())
            .map_err(|e| e.unwrap())
    }

    /// A real signed and approved payout address change.
    fn change_payout(&self, new: &Address) {
        let message: std::vec::Vec<u8> = self
            .suppliers
            .dest_change_message(&self.supplier, new, &1)
            .iter()
            .collect();
        let signature = supplier_key()
            .expanded_key()
            .sign_deterministic(&message, b"PAYEEPROOF-DEST-CHANGE-V1")
            .unwrap()
            .encode();
        self.suppliers.request_destination_change(
            &self.supplier,
            new,
            &1,
            &BytesN::from_array(&self.env, signature.as_slice().try_into().unwrap()),
        );
        self.suppliers.set_approver(&self.admin, &self.admin);
        self.suppliers
            .approve_destination_change(&self.admin, &self.supplier);
    }
}

#[test]
fn pays_the_registered_address_and_announces_it() {
    let w = World::new(0);
    assert!(!w.settlement.is_paid(&w.payer, &id(&w.env, 50)));
    assert_eq!(w.pay(50), Ok(()));
    let topics = event_topics(&w.env);
    assert_eq!(topics, [["payeeproof", "confidential_payment"]]);
    assert_eq!(
        w.token.log(),
        vec![&w.env, (w.payer.clone(), w.payout.clone())]
    );
    assert!(w.settlement.is_paid(&w.payer, &id(&w.env, 50)));
    assert_eq!(w.settlement.get_token(), w.token.address);
}

#[test]
fn follows_a_signed_address_change() {
    let w = World::new(0);
    let new = Address::generate(&w.env);
    w.change_payout(&new);
    assert_eq!(w.pay(50), Ok(()));
    assert_eq!(w.token.log(), vec![&w.env, (w.payer.clone(), new)]);
}

#[test]
fn a_reference_is_paid_only_once() {
    let w = World::new(0);
    assert_eq!(w.pay(50), Ok(()));
    assert_eq!(w.pay(50), Err(Error::InvoiceAlreadySettled));
    assert_eq!(w.pay(51), Ok(()));
    assert_eq!(w.token.log().len(), 2);
}

#[test]
fn a_stranger_cannot_use_up_the_buyers_reference() {
    let mut w = World::new(0);
    let buyer = core::mem::replace(&mut w.payer, Address::generate(&w.env));
    assert_eq!(w.pay(50), Ok(()));
    w.payer = buyer;
    assert!(!w.settlement.is_paid(&w.payer, &id(&w.env, 50)));
    assert_eq!(w.pay(50), Ok(()));
}

#[test]
fn refuses_an_invoice_whose_amount_is_already_public() {
    let w = World::new(0);
    w.invoices.submit_invoice(
        &w.admin,
        &id(&w.env, 50),
        &w.supplier,
        &500,
        &symbol_short!("USDC"),
        &w.payout,
        &0,
        &id(&w.env, 200),
    );
    assert_eq!(w.pay(50), Err(Error::InvoiceExists));
}

#[test]
fn refuses_unknown_and_suspended_suppliers() {
    let mut w = World::new(0);
    w.suppliers.suspend_supplier(&w.admin, &w.supplier);
    assert_eq!(w.pay(50), Err(Error::SupplierSuspended));
    w.supplier = id(&w.env, 99);
    assert_eq!(w.pay(50), Err(Error::SupplierNotFound));
    assert!(w.token.log().is_empty());
}

#[test]
fn waits_for_the_cooldown_after_an_address_change() {
    let w = World::new(HOUR);
    assert_eq!(w.pay(50), Ok(())); // the address never changed

    w.change_payout(&Address::generate(&w.env));
    assert_eq!(w.pay(51), Err(Error::CooldownActive));
    w.env.ledger().set_timestamp(NOW + HOUR - 1);
    assert_eq!(w.pay(51), Err(Error::CooldownActive));
    w.env.ledger().set_timestamp(NOW + HOUR);
    assert_eq!(w.pay(51), Ok(()));
}

#[test]
fn a_refused_transfer_leaves_the_reference_unpaid() {
    let mut w = World::new(0);
    let good = w.data.clone();
    w.data = Bytes::new(&w.env);
    assert_eq!(w.pay(50), Err(Error::TransferFailed));
    assert!(!w.settlement.is_paid(&w.payer, &id(&w.env, 50)));
    w.data = good;
    assert_eq!(w.pay(50), Ok(()));
}

#[test]
fn only_the_payer_can_spend_their_money() {
    let w = World::new(0);
    let thief = Address::generate(&w.env);
    let reference = id(&w.env, 50);
    w.env.mock_auths(&[MockAuth {
        address: &thief,
        invoke: &MockAuthInvoke {
            contract: &w.settlement.address,
            fn_name: "execute_confidential_payment",
            args: (&w.payer, &reference, &w.supplier, &w.data).into_val(&w.env),
            sub_invokes: &[],
        },
    }]);
    assert!(w
        .settlement
        .try_execute_confidential_payment(&w.payer, &reference, &w.supplier, &w.data)
        .is_err());
    assert!(w.token.log().is_empty());
}
