use anchor_lang::prelude::*;

#[error_code]
pub enum WardError {
    #[msg("Invalid spending limits: require daily_cap > 0, ceiling <= daily, threshold <= ceiling")]
    InvalidSpendingLimits,

    #[msg("Only the family approver can perform this action")]
    ApproverOnly,

    #[msg("Only the paired requester device can request payments")]
    RequesterOnly,

    #[msg("Payments are currently frozen by the family")]
    WalletFrozen,

    #[msg("Payment amount must be positive and recipient cannot be the vault")]
    InvalidPayment,

    #[msg("Payment exceeds per-transaction ceiling")]
    PerTxCeilingExceeded,

    #[msg("Payment exceeds remaining daily cap")]
    DailyCapExceeded,

    #[msg("Recipient is not in the approved places list")]
    PayeeNotAllowed,

    #[msg("Payment is outside the family's allowed spending hours")]
    OutsideTimeWindow,

    #[msg("Vault has insufficient balance to complete payment")]
    InsufficientVaultBalance,

    #[msg("A payment is already waiting for family review. Resolve it first.")]
    PendingPaymentExists,

    #[msg("No payment is currently waiting for review")]
    NoPendingPayment,

    #[msg("Pending payment request ID mismatch")]
    RequestIdMismatch,

    #[msg("Approved places list is full (maximum 32)")]
    PayeeListFull,

    #[msg("Payee already exists in allowlist")]
    PayeeAlreadyExists,

    #[msg("Payee not found in allowlist")]
    PayeeNotFound,

    #[msg("Time window must have valid start and end minutes (0..1440)")]
    InvalidTimeWindow,

    #[msg("Too many time windows (maximum 8)")]
    TooManyTimeWindows,

    #[msg("Token mint mismatch for this vault")]
    TokenMintMismatch,
}
