//! Byte encodings shared with the TypeScript side (00-CONTRACT section 8).

use soroban_sdk::{xdr::ToXdr, Address, Bytes, BytesN, Env, Symbol};

/// Unit separator placed between variable-length fields.
pub const SEP: u8 = 0x1F;

pub fn h(env: &Env, b: &Bytes) -> BytesN<32> {
    env.crypto().sha256(b).to_bytes()
}

pub fn be_i128(env: &Env, v: i128) -> Bytes {
    Bytes::from_array(env, &v.to_be_bytes())
}

pub fn be_u64(env: &Env, v: u64) -> Bytes {
    Bytes::from_array(env, &v.to_be_bytes())
}

pub fn be_u32(env: &Env, v: u32) -> Bytes {
    Bytes::from_array(env, &v.to_be_bytes())
}

/// 32-byte commitment to an address: sha256 of its XDR form.
/// Works for both G... and C... addresses. Parity with TypeScript is proven in A5.
pub fn address_commit(env: &Env, a: &Address) -> BytesN<32> {
    h(env, &a.clone().to_xdr(env))
}

/// Identity of an invoice (00-CONTRACT section 8.2). The payout address is part
/// of it, so a copy with a swapped address is a different invoice.
pub fn invoice_hash(
    env: &Env,
    supplier_id: &BytesN<32>,
    invoice_number: &Bytes,
    amount_minor: i128,
    currency: &Symbol,
    beneficiary: &Address,
    due_date: u64,
) -> BytesN<32> {
    let mut buf = Bytes::from(supplier_id.clone());
    buf.append(invoice_number);
    buf.push_back(SEP);
    buf.append(&be_i128(env, amount_minor));
    buf.append(&currency.clone().to_xdr(env));
    buf.push_back(SEP);
    buf.append(&Bytes::from(address_commit(env, beneficiary)));
    buf.append(&be_u64(env, due_date));
    h(env, &buf)
}

#[cfg(test)]
mod test {
    extern crate std;

    use super::*;
    use soroban_sdk::{testutils::Address as _, Env};

    #[test]
    fn integers_are_big_endian_twos_complement() {
        let env = Env::default();
        assert_eq!(be_u32(&env, 2), Bytes::from_array(&env, &[0, 0, 0, 2]));
        assert_eq!(
            be_u64(&env, 1),
            Bytes::from_array(&env, &[0, 0, 0, 0, 0, 0, 0, 1])
        );
        assert_eq!(be_i128(&env, -1), Bytes::from_array(&env, &[0xFF; 16]));
    }

    #[test]
    fn sha256_matches_the_published_vector() {
        let env = Env::default();
        let expected = [
            0xba, 0x78, 0x16, 0xbf, 0x8f, 0x01, 0xcf, 0xea, 0x41, 0x41, 0x40, 0xde, 0x5d, 0xae,
            0x22, 0x23, 0xb0, 0x03, 0x61, 0xa3, 0x96, 0x17, 0x7a, 0x9c, 0xb4, 0x10, 0xff, 0x61,
            0xf2, 0x00, 0x15, 0xad,
        ];
        assert_eq!(
            h(&env, &Bytes::from_slice(&env, b"abc")).to_array(),
            expected
        );
    }

    /// vectors.json is written by backend/packages/mldsa, so this proves both
    /// languages give the same invoice the same identity.
    #[test]
    fn invoice_hash_matches_typescript() {
        let env = Env::default();
        let v: serde_json::Value =
            serde_json::from_str(include_str!("../../../packages/mldsa/test/vectors.json"))
                .unwrap();
        let text = |v: &serde_json::Value| std::string::String::from(v.as_str().unwrap());
        let supplier: [u8; 32] = hex::decode(text(&v["supplier_id"]))
            .unwrap()
            .try_into()
            .unwrap();
        let invoices = v["invoices"].as_array().unwrap();
        assert_eq!(invoices.len(), 2);

        for i in invoices {
            let got = invoice_hash(
                &env,
                &BytesN::from_array(&env, &supplier),
                &Bytes::from_slice(&env, text(&i["number"]).as_bytes()),
                text(&i["amount_minor"]).parse().unwrap(),
                &Symbol::new(&env, &text(&i["currency"])),
                &Address::from_str(&env, &text(&i["beneficiary"])),
                i["due_date"].as_u64().unwrap(),
            );
            assert_eq!(hex::encode(got.to_array()), text(&i["hash"]));
        }
        assert_ne!(invoices[0]["hash"], invoices[1]["hash"]);
    }

    #[test]
    fn address_commit_is_stable_and_distinct() {
        let env = Env::default();
        let (a, b) = (Address::generate(&env), Address::generate(&env));
        assert_eq!(address_commit(&env, &a), address_commit(&env, &a));
        assert_ne!(address_commit(&env, &a), address_commit(&env, &b));
    }
}
