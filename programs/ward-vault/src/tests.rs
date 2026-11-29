use super::state::*;
use anchor_lang::prelude::Pubkey;

fn mock_pubkey(byte: u8) -> Pubkey {
    Pubkey::new_from_array([byte; 32])
}

fn mock_vault() -> FamilyVault {
    FamilyVault {
        approver: mock_pubkey(1),
        requester: Some(mock_pubkey(2)),
        mint: None,
        is_frozen: false,
        open_payees: false,
        daily_cap: 100,
        per_tx_ceiling: 60,
        approval_threshold: 25,
        daily_spent: 0,
        spend_day: 0,
        next_request_id: 1,
        payees: vec![mock_pubkey(3)], // Pharmacy
        time_windows: vec![],
        pending: None,
        bump: 255,
    }
}

#[test]
fn test_validate_limits() {
    assert!(FamilyVault::validate_limits(100, 60, 25).is_ok());
    assert!(FamilyVault::validate_limits(100, 100, 100).is_ok());

    // daily_cap == 0 invalid
    assert!(FamilyVault::validate_limits(0, 0, 0).is_err());
    // ceiling > daily invalid
    assert!(FamilyVault::validate_limits(50, 60, 25).is_err());
    // threshold > ceiling invalid
    assert!(FamilyVault::validate_limits(100, 50, 60).is_err());
}

#[test]
fn test_time_window_containment_and_midnight_crossing() {
    let day_window = TimeWindow {
        start_minute: 480, // 8:00 AM
        end_minute: 1080, // 6:00 PM
    };
    assert!(day_window.is_valid());
    assert!(day_window.contains(500));
    assert!(day_window.contains(480));
    assert!(!day_window.contains(1080)); // exclusive end
    assert!(!day_window.contains(300));

    let overnight_window = TimeWindow {
        start_minute: 1380, // 11:00 PM
        end_minute: 60,    // 1:00 AM next day
    };
    assert!(overnight_window.is_valid());
    assert!(overnight_window.contains(1380));
    assert!(overnight_window.contains(1400));
    assert!(overnight_window.contains(30));
    assert!(!overnight_window.contains(60));
    assert!(!overnight_window.contains(500));
}

#[test]
fn test_hard_rules_enforcement() {
    let mut vault = mock_vault();
    let pharmacy = mock_pubkey(3);
    let stranger = mock_pubkey(4);
    let vault_key = mock_pubkey(99);
    let now = 1000 * DAY_SECONDS + 500; // Day 1000

    // Ceiling check
    let block = vault.check_hard_rules(&pharmacy, 61, now, &vault_key, 1000);
    assert_eq!(block.unwrap().rule_id, "per_tx_ceiling");

    // Allowlist check
    let block = vault.check_hard_rules(&stranger, 10, now, &vault_key, 1000);
    assert_eq!(block.unwrap().rule_id, "payee_allowlist");

    // Valid check
    assert!(vault.check_hard_rules(&pharmacy, 20, now, &vault_key, 1000).is_none());

    // Insufficient balance
    let block = vault.check_hard_rules(&pharmacy, 20, now, &vault_key, 10);
    assert_eq!(block.unwrap().rule_id, "vault_balance");

    // Frozen check
    vault.is_frozen = true;
    let block = vault.check_hard_rules(&pharmacy, 10, now, &vault_key, 1000);
    assert_eq!(block.unwrap().rule_id, "wallet_frozen");
}

#[test]
fn test_daily_cap_and_day_rollover() {
    let mut vault = mock_vault();
    let pharmacy = mock_pubkey(3);
    let vault_key = mock_pubkey(99);
    let day1 = 100 * DAY_SECONDS;
    let day2 = 101 * DAY_SECONDS;

    // Simulate spending 80 on Day 1
    vault.daily_spent = 80;
    vault.spend_day = 100;

    // Spending 25 on Day 1 exceeds remaining daily cap (20 left)
    let block = vault.check_hard_rules(&pharmacy, 25, day1, &vault_key, 1000);
    assert_eq!(block.unwrap().rule_id, "daily_cap");

    // On Day 2, daily cap resets to full 100, so 25 passes
    assert!(vault.check_hard_rules(&pharmacy, 25, day2, &vault_key, 1000).is_none());
    assert_eq!(vault.spent_on(101), 0);
    assert_eq!(vault.remaining_today(101), 100);
}

#[test]
fn test_open_payees_mode() {
    let mut vault = mock_vault();
    vault.open_payees = true;
    let stranger = mock_pubkey(4);
    let vault_key = mock_pubkey(99);
    let now = 100 * DAY_SECONDS;

    // When open_payees is true, non-allowlisted payee is allowed within limits
    assert!(vault.check_hard_rules(&stranger, 20, now, &vault_key, 1000).is_none());
}
