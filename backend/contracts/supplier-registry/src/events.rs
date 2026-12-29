//! Event names and payload order are frozen in 00-CONTRACT section 9.5.

use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent(topics = ["payeeproof", "supplier_registered"], data_format = "vec")]
pub struct SupplierRegistered {
    pub supplier_id: BytesN<32>,
    pub destination: Address,
}

#[contractevent(topics = ["payeeproof", "supplier_suspended"], data_format = "vec")]
pub struct SupplierSuspended {
    pub supplier_id: BytesN<32>,
}

#[contractevent(topics = ["payeeproof", "supplier_reactivated"], data_format = "vec")]
pub struct SupplierReactivated {
    pub supplier_id: BytesN<32>,
}

#[contractevent(topics = ["payeeproof", "approver_changed"], data_format = "vec")]
pub struct ApproverChanged {
    pub approver: Address,
}

#[contractevent(topics = ["payeeproof", "dest_change_requested"], data_format = "vec")]
pub struct DestChangeRequested {
    pub supplier_id: BytesN<32>,
    pub new_destination: Address,
    pub nonce: u64,
}

#[contractevent(topics = ["payeeproof", "dest_change_approved"], data_format = "vec")]
pub struct DestChangeApproved {
    pub supplier_id: BytesN<32>,
    pub old_destination: Address,
    pub new_destination: Address,
}
