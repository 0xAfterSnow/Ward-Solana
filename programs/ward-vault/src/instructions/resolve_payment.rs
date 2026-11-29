use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount};
use crate::events::{PaymentDecisionEvent, PaymentSettlementEvent};

#[derive(Accounts)]
pub struct ResolvePayment<'info> {
    pub approver: Signer<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,

    /// CHECK: Payee account matching pending payment
    #[account(mut)]
    pub payee: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ResolveTokenPayment<'info> {
    pub approver: Signer<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,

    #[account(
        mut,
        constraint = vault_token_account.owner == vault.key()
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub payee_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_resolve_payment(
    ctx: Context<ResolvePayment>,
    request_id: u64,
    amount: u64,
    approve: bool,
) -> Result<()> {
    if !approve {
        emit!(PaymentDecisionEvent {
            request_id: Some(request_id),
            payee: ctx.accounts.payee.key(),
            amount,
            decision: "BLOCK".to_string(),
            rule_id: "family_rejected".to_string(),
            reason: "Family rejected payment".to_string(),
        });
        return Ok(());
    }

    if amount > 0 {
        let approver_key = ctx.accounts.approver.key();
        let bump = ctx.bumps.vault;
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"ward_vault",
            approver_key.as_ref(),
            &[bump],
        ]];

        let cpi_accounts = anchor_lang::system_program::Transfer {
            from: ctx.accounts.vault.to_account_info(),
            to: ctx.accounts.payee.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.system_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        anchor_lang::system_program::transfer(cpi_ctx, amount)?;
    }

    emit!(PaymentDecisionEvent {
        request_id: Some(request_id),
        payee: ctx.accounts.payee.key(),
        amount,
        decision: "ALLOW".to_string(),
        rule_id: "family_approved".to_string(),
        reason: "Family approved payment".to_string(),
    });

    emit!(PaymentSettlementEvent {
        request_id,
        payee: ctx.accounts.payee.key(),
        amount,
        settled: true,
    });

    Ok(())
}

pub fn handle_resolve_token_payment(
    ctx: Context<ResolveTokenPayment>,
    request_id: u64,
    amount: u64,
    approve: bool,
) -> Result<()> {
    if !approve {
        emit!(PaymentDecisionEvent {
            request_id: Some(request_id),
            payee: ctx.accounts.payee_token_account.owner,
            amount,
            decision: "BLOCK".to_string(),
            rule_id: "family_rejected".to_string(),
            reason: "Family rejected payment".to_string(),
        });
        return Ok(());
    }

    if amount > 0 {
        let approver_key = ctx.accounts.approver.key();
        let bump = ctx.bumps.vault;
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"ward_vault",
            approver_key.as_ref(),
            &[bump],
        ]];

        let cpi_accounts = token::Transfer {
            from: ctx.accounts.vault_token_account.to_account_info(),
            to: ctx.accounts.payee_token_account.to_account_info(),
            authority: ctx.accounts.vault.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        token::transfer(cpi_ctx, amount)?;
    }

    emit!(PaymentDecisionEvent {
        request_id: Some(request_id),
        payee: ctx.accounts.payee_token_account.owner,
        amount,
        decision: "ALLOW".to_string(),
        rule_id: "family_approved".to_string(),
        reason: "Family approved payment".to_string(),
    });

    emit!(PaymentSettlementEvent {
        request_id,
        payee: ctx.accounts.payee_token_account.owner,
        amount,
        settled: true,
    });

    Ok(())
}
