use anchor_lang::prelude::*;
use crate::state::FamilyVault;
use crate::events::LimitsUpdatedEvent;

#[derive(Accounts)]
pub struct SetLimits<'info> {
    pub approver: Signer<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,
}

pub fn handle_set_limits(
    _ctx: Context<SetLimits>,
    daily_cap: u64,
    per_tx_ceiling: u64,
    approval_threshold: u64,
) -> Result<()> {
    FamilyVault::validate_limits(daily_cap, per_tx_ceiling, approval_threshold)?;

    emit!(LimitsUpdatedEvent {
        daily_cap,
        per_tx_ceiling,
        approval_threshold,
    });

    Ok(())
}
