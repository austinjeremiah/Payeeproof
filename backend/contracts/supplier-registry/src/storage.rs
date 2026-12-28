use soroban_sdk::{contracttype, BytesN};

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Registers and suspends suppliers, and names the approver.
    Admin,
    /// Buyer account that approves payout address changes.
    Approver,
    /// supplier_id -> Supplier
    Supplier(BytesN<32>),
    /// supplier_id -> PendingChange
    Pending(BytesN<32>),
}
