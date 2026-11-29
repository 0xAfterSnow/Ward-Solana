use anchor_lang::prelude::*;
use crate::events::FreezeStatusEvent;

#[derive(Accounts)]
pub struct SetFrozen<'info> {
    pub approver: Signer<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,
}

pub fn handle_set_frozen(
    _ctx: Context<SetFrozen>,
    frozen: bool,
) -> Result<()> {
    emit!(FreezeStatusEvent {
        is_frozen: frozen,
    });

    Ok(())
}
