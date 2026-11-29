use anchor_lang::prelude::*;

#[event]
pub struct PaymentDecisionEvent {
    pub request_id: Option<u64>,
    pub payee: Pubkey,
    pub amount: u64,
    pub decision: String,
    pub rule_id: String,
    pub reason: String,
}

#[event]
pub struct PaymentSettlementEvent {
    pub request_id: u64,
    pub payee: Pubkey,
    pub amount: u64,
    pub settled: bool,
}

#[event]
pub struct DeviceReplacedEvent {
    pub old_requester: Option<Pubkey>,
    pub new_requester: Option<Pubkey>,
}

#[event]
pub struct LimitsUpdatedEvent {
    pub daily_cap: u64,
    pub per_tx_ceiling: u64,
    pub approval_threshold: u64,
}

#[event]
pub struct FreezeStatusEvent {
    pub is_frozen: bool,
}
