use anchor_lang::prelude::*;
use crate::errors::WardError;

pub const DAY_SECONDS: i64 = 86_400;
pub const MINUTES_PER_DAY: u16 = 1440;
pub const MAX_PAYEES: usize = 32;
pub const MAX_TIME_WINDOWS: usize = 8;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct TimeWindow {
    pub start_minute: u16,
    pub end_minute: u16,
}

impl TimeWindow {
    pub fn is_valid(&self) -> bool {
        self.start_minute < MINUTES_PER_DAY
            && self.end_minute <= MINUTES_PER_DAY
            && self.start_minute != self.end_minute
    }

    pub fn contains(&self, minute: u16) -> bool {
        if self.start_minute < self.end_minute {
            (self.start_minute..self.end_minute).contains(&minute)
        } else {
            // Window crosses midnight
            minute >= self.start_minute || minute < self.end_minute
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct PendingPayment {
    pub id: u64,
    pub payee: Pubkey,
    pub amount: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DecisionResult {
    pub decision: &'static str,
    pub rule_id: &'static str,
    pub reason: &'static str,
}

impl DecisionResult {
    pub fn block(rule_id: &'static str, reason: &'static str) -> Self {
        Self {
            decision: "BLOCK",
            rule_id,
            reason,
        }
    }
}

#[account]
pub struct FamilyVault {
    pub approver: Pubkey,
    pub requester: Option<Pubkey>,
    pub mint: Option<Pubkey>, // None = SOL, Some(mint) = SPL Token (e.g. USDC)
    pub is_frozen: bool,
    pub open_payees: bool,
    pub daily_cap: u64,
    pub per_tx_ceiling: u64,
    pub approval_threshold: u64,
    pub daily_spent: u64,
    pub spend_day: i64,
    pub next_request_id: u64,
    pub payees: Vec<Pubkey>,
    pub time_windows: Vec<TimeWindow>,
    pub pending: Option<PendingPayment>,
    pub bump: u8,
}

impl FamilyVault {
    pub const LEN: usize = 8 // discriminator
        + 32 // approver
        + (1 + 32) // requester Option<Pubkey>
        + (1 + 32) // mint Option<Pubkey>
        + 1 // is_frozen
        + 1 // open_payees
        + 8 // daily_cap
        + 8 // per_tx_ceiling
        + 8 // approval_threshold
        + 8 // daily_spent
        + 8 // spend_day
        + 8 // next_request_id
        + (4 + MAX_PAYEES * 32) // payees
        + (4 + MAX_TIME_WINDOWS * 4) // time_windows
        + (1 + 8 + 32 + 8) // pending Option<PendingPayment>
        + 1 // bump
        + 64; // reserve space for future upgrades

    pub fn validate_limits(daily: u64, ceiling: u64, threshold: u64) -> Result<()> {
        require!(
            daily > 0 && ceiling > 0 && ceiling <= daily && threshold <= ceiling,
            WardError::InvalidSpendingLimits
        );
        Ok(())
    }

    pub fn spent_on(&self, day: i64) -> u64 {
        if self.spend_day == day {
            self.daily_spent
        } else {
            0
        }
    }

    pub fn remaining_today(&self, day: i64) -> u64 {
        self.daily_cap.saturating_sub(self.spent_on(day))
    }

    pub fn check_hard_rules(
        &self,
        payee: &Pubkey,
        amount: u64,
        now_ts: i64,
        vault_key: &Pubkey,
        available_balance: u64,
    ) -> Option<DecisionResult> {
        if self.is_frozen {
            return Some(DecisionResult::block("wallet_frozen", "Your family paused payments"));
        }

        if amount == 0 || payee == vault_key {
            return Some(DecisionResult::block(
                "invalid_payment",
                "Use a positive amount and a separate recipient",
            ));
        }

        if amount > self.per_tx_ceiling {
            return Some(DecisionResult::block(
                "per_tx_ceiling",
                "Payment exceeds per-transaction ceiling",
            ));
        }

        let current_day = now_ts / DAY_SECONDS;
        if amount > self.remaining_today(current_day) {
            return Some(DecisionResult::block(
                "daily_cap",
                "Payment exceeds remaining daily cap",
            ));
        }

        if !self.open_payees && !self.payees.contains(payee) {
            return Some(DecisionResult::block(
                "payee_allowlist",
                "Payee is outside the allowlist",
            ));
        }

        if !self.time_windows.is_empty() {
            let minute_of_day = ((now_ts % DAY_SECONDS) / 60) as u16;
            if !self.time_windows.iter().any(|w| w.contains(minute_of_day)) {
                return Some(DecisionResult::block(
                    "time_window",
                    "Payment is outside the UTC spending windows",
                ));
            }
        }

        if available_balance < amount {
            return Some(DecisionResult::block(
                "vault_balance",
                "Vault has insufficient spendable balance",
            ));
        }

        None
    }
}
