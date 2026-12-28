use soroban_sdk::{contracttype, Address, BytesN, Symbol, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SupplierStatus {
    Pending,
    Active,
    Suspended,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Supplier {
    pub supplier_id: BytesN<32>,
    pub mldsa_public_key: BytesN<1952>,
    pub payout_destination: Address,
    pub metadata_hash: BytesN<32>,
    pub status: SupplierStatus,
    pub nonce: u64,
    /// ledger timestamp of the last approved destination change (0 if never)
    pub last_change_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingChange {
    pub new_destination: Address,
    pub nonce: u64,
    pub requested_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceRecord {
    pub invoice_hash: BytesN<32>,
    pub supplier_id: BytesN<32>,
    pub amount_minor: i128,
    pub currency: Symbol,
    pub beneficiary: Address,
    pub due_date: u64,
    pub doc_sha256: BytesN<32>,
    pub settled: bool,
    pub settled_tx: Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub supplier_id: BytesN<32>,
    pub max_amount_minor: i128,
    pub allowed_currencies: Vec<Symbol>,
    pub cooldown_secs: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verdict {
    pub verdict_id: BytesN<32>,
    pub invoice_hash: BytesN<32>,
    pub supplier_id: BytesN<32>,
    pub policy_hash: BytesN<32>,
    pub intent_hash: BytesN<32>,
    pub registry_hash: BytesN<32>,
    pub context_hash: BytesN<32>,
    pub allowed: bool,
    pub reason: Symbol,
    pub expiry: u64,
}
