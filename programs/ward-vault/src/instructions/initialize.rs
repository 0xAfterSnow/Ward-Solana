use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};
use crate::state::{FamilyVault, TimeWindow, MAX_PAYEES, MAX_TIME_WINDOWS};
use crate::errors::WardError;

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub approver: Signer<'info>,

    #[account(
        init,
        payer = approver,
        space = FamilyVault::LEN,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, FamilyVault>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitializeTokenVault<'info> {
    #[account(mut)]
    pub approver: Signer<'info>,

    pub mint: Account<'info, Mint>,

    #[account(
        init,
        payer = approver,
        space = FamilyVault::LEN,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, FamilyVault>,

    #[account(
        init,
        payer = approver,
        seeds = [b"vault_token", vault.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault,
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handle_initialize_vault(
    ctx: Context<InitializeVault>,
    daily_cap: u64,
    per_tx_ceiling: u64,
    approval_threshold: u64,
    open_payees: bool,
    initial_payees: Vec<Pubkey>,
    time_windows: Vec<TimeWindow>,
) -> Result<()> {
    FamilyVault::validate_limits(daily_cap, per_tx_ceiling, approval_threshold)?;
    require!(initial_payees.len() <= MAX_PAYEES, WardError::PayeeListFull);
    require!(time_windows.len() <= MAX_TIME_WINDOWS, WardError::TooManyTimeWindows);
    for tw in &time_windows {
        require!(tw.is_valid(), WardError::InvalidTimeWindow);
    }

    let vault = &mut ctx.accounts.vault;
    vault.approver = ctx.accounts.approver.key();
    vault.requester = None;
    vault.mint = None;
    vault.is_frozen = false;
    vault.open_payees = open_payees;
    vault.daily_cap = daily_cap;
    vault.per_tx_ceiling = per_tx_ceiling;
    vault.approval_threshold = approval_threshold;
    vault.daily_spent = 0;
    vault.spend_day = 0;
    vault.next_request_id = 1;
    vault.payees = initial_payees;
    vault.time_windows = time_windows;
    vault.pending = None;
    vault.bump = ctx.bumps.vault;

    Ok(())
}

pub fn handle_initialize_token_vault(
    ctx: Context<InitializeTokenVault>,
    daily_cap: u64,
    per_tx_ceiling: u64,
    approval_threshold: u64,
    open_payees: bool,
    initial_payees: Vec<Pubkey>,
    time_windows: Vec<TimeWindow>,
) -> Result<()> {
    FamilyVault::validate_limits(daily_cap, per_tx_ceiling, approval_threshold)?;
    require!(initial_payees.len() <= MAX_PAYEES, WardError::PayeeListFull);
    require!(time_windows.len() <= MAX_TIME_WINDOWS, WardError::TooManyTimeWindows);
    for tw in &time_windows {
        require!(tw.is_valid(), WardError::InvalidTimeWindow);
    }

    let vault = &mut ctx.accounts.vault;
    vault.approver = ctx.accounts.approver.key();
    vault.requester = None;
    vault.mint = Some(ctx.accounts.mint.key());
    vault.is_frozen = false;
    vault.open_payees = open_payees;
    vault.daily_cap = daily_cap;
    vault.per_tx_ceiling = per_tx_ceiling;
    vault.approval_threshold = approval_threshold;
    vault.daily_spent = 0;
    vault.spend_day = 0;
    vault.next_request_id = 1;
    vault.payees = initial_payees;
    vault.time_windows = time_windows;
    vault.pending = None;
    vault.bump = ctx.bumps.vault;

    Ok(())
}
