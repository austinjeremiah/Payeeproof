//! One numbering for every contract. Mirrors 00-CONTRACT section 12;
//! never renumber, only append.

use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    Unauthorized = 3,
    SupplierNotFound = 4,
    SupplierExists = 5,
    SupplierSuspended = 6,
    InvalidNonce = 7,
    NoPendingChange = 8,
    InvoiceNotFound = 9,
    InvoiceExists = 10,
    InvoiceAlreadySettled = 11,
    BeneficiaryMismatch = 12,
    AmountOverPolicy = 13,
    CurrencyNotAllowed = 14,
    VerdictExpired = 15,
    VerdictStale = 16,
    VerdictNotFound = 17,
    CooldownActive = 18,
    ProofInvalid = 19,
    OracleStale = 20,
    DestinationCommitMismatch = 21,
    PolicyNotFound = 22,
    InvalidAmount = 23,
    InvoiceMismatch = 24,
    TokenNotAllowed = 25,
    TransferFailed = 26,
}
