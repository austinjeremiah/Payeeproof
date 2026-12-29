extern crate std;

use super::*;
use payeeproof_common::testutils::{event_topics, test_env};
use soroban_sdk::testutils::{Address as _, Ledger as _};
use std::vec::Vec;

mod dest_change;

struct Setup {
    env: Env,
    admin: Address,
    client: SupplierRegistryClient<'static>,
}

fn setup() -> Setup {
    let env = test_env();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(SupplierRegistry, (admin.clone(),));
    let client = SupplierRegistryClient::new(&env, &id);
    Setup { env, admin, client }
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn public_key(env: &Env) -> BytesN<1952> {
    BytesN::from_array(env, &[7; 1952])
}

fn register(s: &Setup, n: u8) -> Address {
    let dest = Address::generate(&s.env);
    s.client.register_supplier(
        &s.admin,
        &id(&s.env, n),
        &public_key(&s.env),
        &dest,
        &id(&s.env, 2),
    );
    dest
}

#[test]
fn registers_and_reads_back() {
    let s = setup();
    let dest = register(&s, 1);
    assert_eq!(
        event_topics(&s.env),
        [["payeeproof", "supplier_registered"]]
    );

    let got = s.client.get_supplier(&id(&s.env, 1));
    assert_eq!(got.payout_destination, dest);
    assert_eq!(got.mldsa_public_key, public_key(&s.env));
    assert_eq!(got.metadata_hash, id(&s.env, 2));
    assert_eq!(got.status, SupplierStatus::Active);
    assert_eq!(s.client.get_destination(&id(&s.env, 1)), dest);
    assert_eq!(s.client.get_nonce(&id(&s.env, 1)), 0);
    assert!(s.client.get_pending_change(&id(&s.env, 1)).is_none());
}

#[test]
fn a_second_registration_cannot_replace_the_payout_address() {
    let s = setup();
    let dest = register(&s, 1);
    let res = s.client.try_register_supplier(
        &s.admin,
        &id(&s.env, 1),
        &public_key(&s.env),
        &Address::generate(&s.env),
        &id(&s.env, 2),
    );
    assert_eq!(res, Err(Ok(Error::SupplierExists)));
    assert_eq!(s.client.get_destination(&id(&s.env, 1)), dest);
}

#[test]
fn only_the_admin_can_write() {
    let s = setup();
    register(&s, 1);
    let stranger = Address::generate(&s.env);
    let denied = Err(Ok(Error::Unauthorized));

    assert_eq!(
        s.client.try_register_supplier(
            &stranger,
            &id(&s.env, 9),
            &public_key(&s.env),
            &stranger,
            &id(&s.env, 2),
        ),
        denied
    );
    assert_eq!(
        s.client.try_suspend_supplier(&stranger, &id(&s.env, 1)),
        denied
    );
    assert_eq!(
        s.client.try_reactivate_supplier(&stranger, &id(&s.env, 1)),
        denied
    );
    assert_eq!(s.client.try_set_approver(&stranger, &stranger), denied);
}

#[test]
fn naming_the_admin_without_its_signature_fails() {
    let s = setup();
    register(&s, 1);
    s.env.set_auths(&[]);

    assert!(s
        .client
        .try_suspend_supplier(&s.admin, &id(&s.env, 1))
        .is_err());
    assert!(s.client.try_set_approver(&s.admin, &s.admin).is_err());
    assert_eq!(
        s.client.get_supplier(&id(&s.env, 1)).status,
        SupplierStatus::Active
    );
    assert!(s.client.get_approver().is_none());
}

#[test]
fn admin_names_and_replaces_the_approver() {
    let s = setup();
    assert!(s.client.get_approver().is_none());
    for _ in 0..2 {
        let buyer = Address::generate(&s.env);
        s.client.set_approver(&s.admin, &buyer);
        assert_eq!(event_topics(&s.env), [["payeeproof", "approver_changed"]]);
        assert_eq!(s.client.get_approver(), Some(buyer));
    }
}

#[test]
fn registry_hash_tracks_supplier_state() {
    let s = setup();
    register(&s, 1);
    register(&s, 3);
    let before = s.client.registry_hash(&id(&s.env, 1));
    assert_eq!(before, s.client.registry_hash(&id(&s.env, 1)));
    assert_ne!(before, s.client.registry_hash(&id(&s.env, 3)));

    s.client.suspend_supplier(&s.admin, &id(&s.env, 1));
    assert_eq!(event_topics(&s.env), [["payeeproof", "supplier_suspended"]]);
    assert_ne!(before, s.client.registry_hash(&id(&s.env, 1)));
}

#[test]
fn reactivating_keeps_the_payout_address_and_counts_as_a_change() {
    let s = setup();
    let dest = register(&s, 1);
    let before = s.client.registry_hash(&id(&s.env, 1));

    // Nothing to lift, so nothing changes.
    s.client.reactivate_supplier(&s.admin, &id(&s.env, 1));
    assert_eq!(before, s.client.registry_hash(&id(&s.env, 1)));

    s.client.suspend_supplier(&s.admin, &id(&s.env, 1));
    s.env
        .ledger()
        .set_timestamp(s.env.ledger().timestamp() + 60);
    s.client.reactivate_supplier(&s.admin, &id(&s.env, 1));
    assert_eq!(
        event_topics(&s.env),
        [["payeeproof", "supplier_reactivated"]]
    );

    let got = s.client.get_supplier(&id(&s.env, 1));
    assert_eq!(got.status, SupplierStatus::Active);
    assert_eq!(got.payout_destination, dest);
    assert_eq!(got.last_change_at, s.env.ledger().timestamp());
    assert_ne!(before, s.client.registry_hash(&id(&s.env, 1)));
}

#[test]
fn unknown_suppliers_are_reported_as_missing() {
    let s = setup();
    let missing = id(&s.env, 8);
    let not_found = Error::SupplierNotFound;
    assert_eq!(s.client.try_get_supplier(&missing), Err(Ok(not_found)));
    assert_eq!(s.client.try_get_destination(&missing), Err(Ok(not_found)));
    assert_eq!(s.client.try_registry_hash(&missing), Err(Ok(not_found)));
    assert_eq!(
        s.client.try_suspend_supplier(&s.admin, &missing),
        Err(Ok(not_found))
    );
    assert_eq!(
        s.client.try_reactivate_supplier(&s.admin, &missing),
        Err(Ok(not_found))
    );
    assert_eq!(s.client.get_nonce(&missing), 0);
}
