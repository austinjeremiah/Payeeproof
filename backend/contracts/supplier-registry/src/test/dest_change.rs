use super::*;
use ml_dsa::{Keypair, MlDsa65, SigningKey};
use soroban_sdk::testutils::Ledger as _;

fn key(seed: u8) -> SigningKey<MlDsa65> {
    SigningKey::from_seed(&[seed; 32].into())
}

fn sign(env: &Env, key: &SigningKey<MlDsa65>, message: &Bytes, context: &[u8]) -> BytesN<3309> {
    let message: Vec<u8> = message.iter().collect();
    let sig = key
        .expanded_key()
        .sign_deterministic(&message, context)
        .unwrap()
        .encode();
    BytesN::from_array(env, sig.as_slice().try_into().unwrap())
}

/// A registry with an approver and supplier 1, whose key is `key(1)`.
struct World {
    s: Setup,
    buyer: Address,
    supplier: BytesN<32>,
    original: Address,
}

impl World {
    fn new() -> Self {
        let s = setup();
        let buyer = Address::generate(&s.env);
        s.client.set_approver(&s.admin, &buyer);
        let supplier = id(&s.env, 1);
        let original = Address::generate(&s.env);
        let pk = key(1).verifying_key().encode();
        s.client.register_supplier(
            &s.admin,
            &supplier,
            &BytesN::from_array(&s.env, pk.as_slice().try_into().unwrap()),
            &original,
            &id(&s.env, 2),
        );
        World {
            s,
            buyer,
            supplier,
            original,
        }
    }

    fn signed(&self, dest: &Address, nonce: u64) -> BytesN<3309> {
        let msg = self
            .s
            .client
            .dest_change_message(&self.supplier, dest, &nonce);
        sign(&self.s.env, &key(1), &msg, DEST_CHANGE_CONTEXT)
    }

    fn request(&self, dest: &Address, nonce: u64) {
        self.s.client.request_destination_change(
            &self.supplier,
            dest,
            &nonce,
            &self.signed(dest, nonce),
        );
    }

    fn request_error(&self, dest: &Address, nonce: u64, sig: &BytesN<3309>) -> Error {
        self.s
            .client
            .try_request_destination_change(&self.supplier, dest, &nonce, sig)
            .unwrap_err()
            .unwrap()
    }

    fn approve_error(&self, who: &Address) -> Error {
        self.s
            .client
            .try_approve_destination_change(who, &self.supplier)
            .unwrap_err()
            .unwrap()
    }
}

/// vectors.json is written by packages/mldsa. Passing here means bytes built
/// and signed in TypeScript are the bytes this contract verifies.
#[test]
fn accepts_changes_signed_in_typescript() {
    let v: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../packages/mldsa/test/vectors.json"
    ))
    .unwrap();
    let bytes = |v: &serde_json::Value| hex::decode(v.as_str().unwrap()).unwrap();
    let changes = v["changes"].as_array().unwrap();
    assert_eq!(changes.len(), 2);

    for change in changes {
        let s = setup();
        let env = &s.env;
        let supplier = BytesN::from_array(env, &bytes(&v["supplier_id"]).try_into().unwrap());
        let dest = Address::from_str(env, change["destination"].as_str().unwrap());
        let nonce = v["nonce"].as_u64().unwrap();
        s.client.register_supplier(
            &s.admin,
            &supplier,
            &BytesN::from_array(env, &bytes(&v["public_key"]).try_into().unwrap()),
            &Address::generate(env),
            &id(env, 2),
        );

        assert_eq!(
            address_commit(env, &dest).to_array().as_slice(),
            bytes(&change["commit"])
        );
        let message = s.client.dest_change_message(&supplier, &dest, &nonce);
        assert_eq!(message.len(), 87);
        assert_eq!(
            message.iter().collect::<Vec<u8>>(),
            bytes(&change["message"])
        );
        s.client.request_destination_change(
            &supplier,
            &dest,
            &nonce,
            &BytesN::from_array(env, &bytes(&change["signature"]).try_into().unwrap()),
        );
        assert_eq!(
            s.client
                .get_pending_change(&supplier)
                .unwrap()
                .new_destination,
            dest
        );
    }
}

#[test]
fn address_moves_only_after_the_buyer_approves() {
    let w = World::new();
    let c = &w.s.client;
    w.s.env.ledger().set_timestamp(1_000);
    let hash_before = c.registry_hash(&w.supplier);
    let new = Address::generate(&w.s.env);

    w.request(&new, 1);
    assert_eq!(
        event_topics(&w.s.env),
        [["payeeproof", "dest_change_requested"]]
    );
    assert_eq!(c.get_destination(&w.supplier), w.original);
    assert_eq!(c.registry_hash(&w.supplier), hash_before);

    w.s.env.ledger().set_timestamp(2_000);
    assert_eq!(c.approve_destination_change(&w.buyer, &w.supplier), new);
    assert_eq!(
        event_topics(&w.s.env),
        [["payeeproof", "dest_change_approved"]]
    );
    let got = c.get_supplier(&w.supplier);
    assert_eq!(got.payout_destination, new);
    assert_eq!((got.nonce, got.last_change_at), (1, 2_000));
    assert!(c.get_pending_change(&w.supplier).is_none());
    assert_ne!(c.registry_hash(&w.supplier), hash_before);
}

#[test]
fn forged_or_misused_signatures_abort() {
    let w = World::new();
    let env = &w.s.env;
    let c = &w.s.client;
    let new = Address::generate(env);
    let attacker = Address::generate(env);
    let msg = c.dest_change_message(&w.supplier, &new, &1);
    let good = w.signed(&new, 1);

    let mut flipped = good.to_array();
    flipped[100] ^= 1;
    let other_supplier = c.dest_change_message(&id(env, 5), &new, &1);

    let attempts = [
        ("flipped bit", &new, BytesN::from_array(env, &flipped)),
        ("redirected to attacker", &attacker, good.clone()),
        ("signed for another nonce", &new, w.signed(&new, 2)),
        (
            "signed for another supplier",
            &new,
            sign(env, &key(1), &other_supplier, DEST_CHANGE_CONTEXT),
        ),
        (
            "attacker's own key",
            &new,
            sign(env, &key(66), &msg, DEST_CHANGE_CONTEXT),
        ),
        ("no context", &new, sign(env, &key(1), &msg, b"")),
    ];
    for (name, dest, sig) in attempts {
        let res = c.try_request_destination_change(&w.supplier, dest, &1, &sig);
        // The host aborts, so there is no contract error code to decode.
        assert!(matches!(res, Err(Err(_))), "{name}: {res:?}");
        assert!(c.get_pending_change(&w.supplier).is_none(), "{name}");
    }

    // The untouched signature still works, so the failures above were real.
    c.request_destination_change(&w.supplier, &new, &1, &good);
}

#[test]
fn signatures_cannot_be_replayed() {
    let w = World::new();
    let c = &w.s.client;
    let (first, second) = (Address::generate(&w.s.env), Address::generate(&w.s.env));

    w.request(&first, 1);
    assert_eq!(c.get_nonce(&w.supplier), 1);
    w.request(&second, 2);

    // The replaced request cannot be brought back before approval...
    let old = w.signed(&first, 1);
    assert_eq!(w.request_error(&first, 1, &old), Error::InvalidNonce);
    c.approve_destination_change(&w.buyer, &w.supplier);
    assert_eq!(c.get_destination(&w.supplier), second);

    // ...or after it, and nonces cannot be skipped.
    assert_eq!(w.request_error(&first, 1, &old), Error::InvalidNonce);
    let skipped = w.signed(&first, 4);
    assert_eq!(w.request_error(&first, 4, &skipped), Error::InvalidNonce);
    w.request(&first, 3);
}

#[test]
fn only_the_approver_can_approve() {
    let w = World::new();
    let c = &w.s.client;
    assert_eq!(w.approve_error(&w.buyer), Error::NoPendingChange);

    w.request(&Address::generate(&w.s.env), 1);
    assert_eq!(w.approve_error(&w.s.admin), Error::Unauthorized);
    assert_eq!(
        w.approve_error(&Address::generate(&w.s.env)),
        Error::Unauthorized
    );

    w.s.env.set_auths(&[]);
    assert!(c
        .try_approve_destination_change(&w.buyer, &w.supplier)
        .is_err());
    assert_eq!(c.get_destination(&w.supplier), w.original);
}

#[test]
fn approval_needs_an_approver_to_be_set() {
    let s = setup();
    register(&s, 1);
    let res = s
        .client
        .try_approve_destination_change(&s.admin, &id(&s.env, 1));
    assert_eq!(res, Err(Ok(Error::NotInitialized)));
}

#[test]
fn suspension_blocks_requests_and_pending_approvals() {
    let w = World::new();
    let new = Address::generate(&w.s.env);
    w.request(&new, 1);
    w.s.client.suspend_supplier(&w.s.admin, &w.supplier);

    assert_eq!(w.approve_error(&w.buyer), Error::SupplierSuspended);
    let next = w.signed(&new, 2);
    assert_eq!(w.request_error(&new, 2, &next), Error::SupplierSuspended);
    assert_eq!(w.s.client.get_destination(&w.supplier), w.original);
}
