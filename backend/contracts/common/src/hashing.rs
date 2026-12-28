//! Byte encodings shared with the TypeScript side (00-CONTRACT section 8).

use soroban_sdk::{xdr::ToXdr, Address, Bytes, BytesN, Env};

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

#[cfg(test)]
mod test {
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

    #[test]
    fn address_commit_is_stable_and_distinct() {
        let env = Env::default();
        let (a, b) = (Address::generate(&env), Address::generate(&env));
        assert_eq!(address_commit(&env, &a), address_commit(&env, &a));
        assert_ne!(address_commit(&env, &a), address_commit(&env, &b));
    }
}
