use anchor_lang::prelude::*;
use crate::events::DeviceReplacedEvent;

#[derive(Accounts)]
pub struct SetRequester<'info> {
    pub approver: Signer<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,
}

pub fn handle_set_requester(
    _ctx: Context<SetRequester>,
    new_requester: Option<Pubkey>,
) -> Result<()> {
    emit!(DeviceReplacedEvent {
        old_requester: None,
        new_requester,
    });

    Ok(())
}
