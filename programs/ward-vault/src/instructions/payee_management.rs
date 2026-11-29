use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct ManagePayees<'info> {
    pub approver: Signer<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,
}

pub fn handle_add_payee(_ctx: Context<ManagePayees>, _payee: Pubkey) -> Result<()> {
    Ok(())
}

pub fn handle_remove_payee(_ctx: Context<ManagePayees>, _payee: Pubkey) -> Result<()> {
    Ok(())
}
