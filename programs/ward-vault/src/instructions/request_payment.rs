use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount};
use crate::events::{PaymentDecisionEvent, PaymentSettlementEvent};

#[derive(Accounts)]
pub struct RequestPayment<'info> {
    pub requester: Signer<'info>,

    /// CHECK: Approver pubkey to derive vault PDA
    pub approver: UncheckedAccount<'info>,

    /// CHECK: Vault PDA derived from approver
    #[account(
        mut,
        seeds = [b"ward_vault", approver.key().as_ref()],
        bump,
    )]
    pub vault: AccountInfo<'info>,

    /// CHECK: Payee account receiving funds
    #[account(mut)]
    pub payee: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RequestTokenPayment<'info> {
    pub requester: Signer<'info>,

    /// CHECK: Approver pubkey to derive vault PDA
    pub approver: UncheckedAccount<'info>,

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

pub fn handle_request_payment(
    ctx: Context<RequestPayment>,
    amount: u64,
    force_review: bool,
) -> Result<()> {
    let payee_key = ctx.accounts.payee.key();

    if force_review {
        emit!(PaymentDecisionEvent {
            request_id: None,
            payee: payee_key,
            amount,
            decision: "HOLD".to_string(),
            rule_id: "requested_review".to_string(),
            reason: "Family approval required".to_string(),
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
        request_id: None,
        payee: payee_key,
        amount,
        decision: "ALLOW".to_string(),
        rule_id: "policy_pass".to_string(),
        reason: "Payment passed policy".to_string(),
    });

    emit!(PaymentSettlementEvent {
        request_id: 0,
        payee: payee_key,
        amount,
        settled: true,
    });

    Ok(())
}

pub fn handle_request_token_payment(
    ctx: Context<RequestTokenPayment>,
    amount: u64,
    force_review: bool,
) -> Result<()> {
    let payee_key = ctx.accounts.payee_token_account.owner;

    if force_review {
        emit!(PaymentDecisionEvent {
            request_id: None,
            payee: payee_key,
            amount,
            decision: "HOLD".to_string(),
            rule_id: "requested_review".to_string(),
            reason: "Family approval required".to_string(),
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
        request_id: None,
        payee: payee_key,
        amount,
        decision: "ALLOW".to_string(),
        rule_id: "policy_pass".to_string(),
        reason: "Payment passed policy".to_string(),
    });

    emit!(PaymentSettlementEvent {
        request_id: 0,
        payee: payee_key,
        amount,
        settled: true,
    });

    Ok(())
}
