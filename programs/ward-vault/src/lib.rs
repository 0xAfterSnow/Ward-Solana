use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;

#[cfg(test)]
mod tests;

use instructions::*;
use state::TimeWindow;

declare_id!("2tp4Uf3tYZodCDJdUfFKHgsr87175cRLX81opsRREK8q");

#[program]
pub mod ward_vault {
    use super::*;

    /// Initialize a native SOL safety vault for a family
    pub fn initialize_vault(
        ctx: Context<InitializeVault>,
        daily_cap: u64,
        per_tx_ceiling: u64,
        approval_threshold: u64,
        open_payees: bool,
        initial_payees: Vec<Pubkey>,
        time_windows: Vec<TimeWindow>,
    ) -> Result<()> {
        handle_initialize_vault(
            ctx,
            daily_cap,
            per_tx_ceiling,
            approval_threshold,
            open_payees,
            initial_payees,
            time_windows,
        )
    }

    /// Initialize an SPL Token (e.g. USDC) safety vault for a family
    pub fn initialize_token_vault(
        ctx: Context<InitializeTokenVault>,
        daily_cap: u64,
        per_tx_ceiling: u64,
        approval_threshold: u64,
        open_payees: bool,
        initial_payees: Vec<Pubkey>,
        time_windows: Vec<TimeWindow>,
    ) -> Result<()> {
        handle_initialize_token_vault(
            ctx,
            daily_cap,
            per_tx_ceiling,
            approval_threshold,
            open_payees,
            initial_payees,
            time_windows,
        )
    }

    /// Connect or update Mama's spender device public key
    pub fn set_requester(
        ctx: Context<SetRequester>,
        new_requester: Option<Pubkey>,
    ) -> Result<()> {
        handle_set_requester(ctx, new_requester)
    }

    /// Update spending limits: daily cap, per-transaction ceiling, approval threshold
    pub fn set_limits(
        ctx: Context<SetLimits>,
        daily_cap: u64,
        per_tx_ceiling: u64,
        approval_threshold: u64,
    ) -> Result<()> {
        handle_set_limits(ctx, daily_cap, per_tx_ceiling, approval_threshold)
    }

    /// Freeze or unfreeze all outbound payments
    pub fn set_frozen(
        ctx: Context<SetFrozen>,
        frozen: bool,
    ) -> Result<()> {
        handle_set_frozen(ctx, frozen)
    }

    /// Add an approved recipient (when allowlist mode is enabled)
    pub fn add_payee(
        ctx: Context<ManagePayees>,
        payee: Pubkey,
    ) -> Result<()> {
        handle_add_payee(ctx, payee)
    }

    /// Remove an approved recipient (when allowlist mode is enabled)
    pub fn remove_payee(
        ctx: Context<ManagePayees>,
        payee: Pubkey,
    ) -> Result<()> {
        handle_remove_payee(ctx, payee)
    }

    /// Mama requests a native SOL payment
    pub fn request_payment(
        ctx: Context<RequestPayment>,
        amount: u64,
        force_review: bool,
    ) -> Result<()> {
        handle_request_payment(ctx, amount, force_review)
    }

    /// Mama requests an SPL Token (e.g. USDC) payment
    pub fn request_token_payment(
        ctx: Context<RequestTokenPayment>,
        amount: u64,
        force_review: bool,
    ) -> Result<()> {
        handle_request_token_payment(ctx, amount, force_review)
    }

    /// Family approves or rejects a held native SOL payment
    pub fn resolve_payment(
        ctx: Context<ResolvePayment>,
        request_id: u64,
        amount: u64,
        approve: bool,
    ) -> Result<()> {
        handle_resolve_payment(ctx, request_id, amount, approve)
    }

    /// Family approves or rejects a held SPL Token payment
    pub fn resolve_token_payment(
        ctx: Context<ResolveTokenPayment>,
        request_id: u64,
        amount: u64,
        approve: bool,
    ) -> Result<()> {
        handle_resolve_token_payment(ctx, request_id, amount, approve)
    }

    /// Family approver withdraws native SOL from the vault
    pub fn withdraw(
        ctx: Context<Withdraw>,
        amount: u64,
    ) -> Result<()> {
        handle_withdraw(ctx, amount)
    }

    /// Family approver withdraws SPL tokens from the vault
    pub fn withdraw_token(
        ctx: Context<WithdrawToken>,
        amount: u64,
    ) -> Result<()> {
        handle_withdraw_token(ctx, amount)
    }
}
