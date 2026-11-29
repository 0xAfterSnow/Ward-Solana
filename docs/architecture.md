# Architecture, storage and replay

[Back to README](../README.md) · Run commands from the repository root.

## What is in this repo

| Path | What it is |
| --- | --- |
| `/programs/ward-vault` | Ward's Solana Anchor smart contract (PDA vault, safety rules, hold/approval system). |
| `/firewall` | Ward's `check()` policy engine, offline ledger, Solana RPC reader and browser adapter. |
| `/mama-wallet` | Responsive Elder and Family views, install manifest, service worker and local app server. |
| `/demo` | Credential-free funding, pharmacy payment, scam, approval, injection and audit commands. |

## How the firewall works

`check(tx, policy)` from `firewall/policy.js` returns `{ decision, reason, ruleId, checks }`. The `checks` array lists each evaluated rule in order as `{ ruleId, passed, label }`. Ward supplies `policy.spentToday` from trusted state.

Policy rules:
- Daily cap and per-transaction ceiling
- Payee allowlist in the standalone CLI demos and vault. The multi-family mock wallet allows any valid recipient within the spending rules.
- Approval threshold (amounts above it become `HOLD` until a family member approves)
- Up to eight UTC time windows per day. Each `{ startMinute, endMinute }` uses minutes since midnight with an inclusive start and exclusive end. A start later than the end crosses midnight. An empty list allows any time.

Two layers:
1. **Hard limits (On-chain Solana Vault).** The Program Derived Address (PDA) vault owns the funds (native SOL or SPL USDC). The vault program checks the requester (Mama’s paired device key), verifies daily caps, ceilings, and allowlists, and enforces thresholds. Payments above the approval threshold are placed in an on-chain `HOLD` pending resolution by the family approver.
2. **Screening (second layer, best-effort).** Ward scores optional payment notes after hard policy and balance checks. A score of 60 or higher can turn an otherwise allowed payment into a `HOLD`. Deterministic scoring checks for urgency, secrecy, threats and policy overrides.

The mock ledger stores each decision, rule ID and reason in SQLite. The same database transaction checks the current balance and UTC daily spend and records the decision. A retry with the same payment ID, payee and amount replays the original decision without a second debit.

The local demo uses the multi-family mock backend. The browser testnet app reads spending balances from Solana Devnet (SOL or Circle’s Devnet USDC) and limits from the family vault. Onboarding gives each family its own derived vault PDA, ledger, and starting rules.

Mama can pay any valid recipient, ask for help, or ask the family to save a place. Approving a new place adds a shortcut. Every payment follows the same balance and spending checks. Answering **Yes** or **Not sure** to the pressure question triggers an app-layer hold for a payment that passes the hard rules.

## Try it: do X, see Y

```sh
export WARD_DEMO_DB="$(mktemp -d)/ward.sqlite"
npm run --silent demo:fund
npm run --silent demo:pay-pharmacy
npm run --silent demo:scam
npm run --silent demo:approve -- scam-payment
npm run --silent demo:injection
npm run --silent demo:audit
```

| # | Do | Expected result |
| --- | --- | --- |
| 1 | `npm run --silent demo:fund` | `MOCK FUNDING \| fixture=10 SOL \| balance=10 SOL` |
| 2 | `npm run --silent demo:pay-pharmacy` | `ALLOW \| policy_pass \| Payment passed policy \| balance=9 SOL` |
| 3 | `npm run --silent demo:scam` | `HOLD \| screening_risk \| Payment note needs family review` followed by `FAMILY INBOX \| scam-payment`. The demo uses an allowlisted payee and an amount at the ordinary approval threshold. |
| 4 | `npm run --silent demo:approve -- scam-payment` | `ALLOW \| family_approved \| Family approved payment \| balance=8 SOL` |
| 5 | `npm run --silent demo:injection` | `BLOCK \| per_tx_ceiling \| Payment exceeds per-transaction ceiling \| balance=8 SOL`. Removing the injected note produces the same policy result. |
| 6 | `npm run --silent demo:audit` | The four audit lines shown below. |
| 7 | `npm run --silent demo:bank-scam` | The scripted pressure, new-payee rejection and audit shown below. Uses a separate in-memory ledger. |

```text
ALLOW | pharmacy-payment | policy_pass | Payment passed policy
HOLD | scam-payment | screening_risk | Payment note needs family review
ALLOW | scam-payment | family_approved | Family approved payment
BLOCK | injection-attempt | per_tx_ceiling | Payment exceeds per-transaction ceiling
```
