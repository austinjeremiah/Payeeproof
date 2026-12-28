use super::*;
use payeeproof_common::testutils::{event_topics, test_env};
use soroban_sdk::{symbol_short, testutils::Address as _};

struct Setup {
    env: Env,
    admin: Address,
    client: InvoiceRegistryClient<'static>,
}

fn setup() -> Setup {
    let env = test_env();
    let admin = Address::generate(&env);
    let id = env.register(InvoiceRegistry, (admin.clone(),));
    let client = InvoiceRegistryClient::new(&env, &id);
    Setup { env, admin, client }
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

impl Setup {
    /// Submits invoice `n` and returns the error, if any.
    fn submit(&self, who: &Address, n: u8, amount: i128) -> Option<Error> {
        self.client
            .try_submit_invoice(
                who,
                &id(&self.env, n),
                &id(&self.env, 100),
                &amount,
                &symbol_short!("USDC"),
                &Address::generate(&self.env),
                &1_800_000_000,
                &id(&self.env, 200),
            )
            .err()
            .map(|e| e.unwrap())
    }

    fn settle_error(&self, who: &Address, n: u8) -> Option<Error> {
        self.client
            .try_mark_settled(who, &id(&self.env, n), &id(&self.env, 9))
            .err()
            .map(|e| e.unwrap())
    }
}

#[test]
fn submits_and_reads_back() {
    let s = setup();
    assert!(!s.client.exists(&id(&s.env, 1)));
    assert_eq!(s.submit(&s.admin, 1, 500), None);
    assert_eq!(event_topics(&s.env), [["payeeproof", "invoice_submitted"]]);

    assert!(s.client.exists(&id(&s.env, 1)));
    let got = s.client.get_invoice(&id(&s.env, 1));
    assert_eq!(got.supplier_id, id(&s.env, 100));
    assert_eq!(got.amount_minor, 500);
    assert_eq!(got.currency, symbol_short!("USDC"));
    assert_eq!(got.due_date, 1_800_000_000);
    assert_eq!(got.doc_sha256, id(&s.env, 200));
    assert!(!got.settled && got.settled_tx.is_none());
}

#[test]
fn a_duplicate_is_rejected_and_changes_nothing() {
    let s = setup();
    s.submit(&s.admin, 1, 500);
    let before = s.client.get_invoice(&id(&s.env, 1));
    assert_eq!(s.submit(&s.admin, 1, 900), Some(Error::InvoiceExists));
    assert_eq!(s.client.get_invoice(&id(&s.env, 1)), before);
}

#[test]
fn a_stranger_cannot_claim_an_invoice_hash() {
    let s = setup();
    let stranger = Address::generate(&s.env);
    assert_eq!(s.submit(&stranger, 1, 500), Some(Error::Unauthorized));
    assert!(!s.client.exists(&id(&s.env, 1)));
    // The real submission is not blocked by the attempt.
    assert_eq!(s.submit(&s.admin, 1, 500), None);
}

#[test]
fn amounts_must_be_positive() {
    let s = setup();
    for amount in [0, -1, i128::MIN] {
        assert_eq!(s.submit(&s.admin, 1, amount), Some(Error::InvalidAmount));
    }
}

#[test]
fn only_the_settler_marks_paid_and_only_once() {
    let s = setup();
    let settler = Address::generate(&s.env);
    s.submit(&s.admin, 1, 500);

    assert_eq!(s.settle_error(&settler, 1), Some(Error::NotInitialized));
    assert_eq!(
        s.client.try_set_settler(&settler, &settler),
        Err(Ok(Error::Unauthorized))
    );
    s.client.set_settler(&s.admin, &settler);

    assert_eq!(s.settle_error(&s.admin, 1), Some(Error::Unauthorized));
    assert_eq!(s.settle_error(&settler, 7), Some(Error::InvoiceNotFound));
    assert_eq!(s.settle_error(&settler, 1), None);
    let got = s.client.get_invoice(&id(&s.env, 1));
    assert!(got.settled);
    assert_eq!(got.settled_tx, Some(id(&s.env, 9)));
    assert_eq!(
        s.settle_error(&settler, 1),
        Some(Error::InvoiceAlreadySettled)
    );
}

#[test]
fn writes_need_a_real_signature() {
    let s = setup();
    s.env.set_auths(&[]);
    assert!(s.client.try_set_settler(&s.admin, &s.admin).is_err());
    assert!(s
        .client
        .try_submit_invoice(
            &s.admin,
            &id(&s.env, 1),
            &id(&s.env, 100),
            &500,
            &symbol_short!("USDC"),
            &s.admin,
            &0,
            &id(&s.env, 200),
        )
        .is_err());
    assert!(!s.client.exists(&id(&s.env, 1)));
}
