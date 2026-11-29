# Ward + Mama Wallet (Solana)

**Send money home without handing it to scammers.**
**Demo video:** [X post](https://x.com/0xAfterSnow/status/2121690698349203595)

A caller pretends to be Mama’s bank and tells her to move her money to a “safe account.”
Her family can send money home and set rules about how much she can spend and when to ask them first.
Ward checks payments against those rules; Mama Wallet is the family-facing app.

Built on **Solana**: **Security · Real-World Money · Family Protection**.

<table><tr>
<td><img src="docs/screenshots/welcome-390.png" alt="Create a family wallet" width="195"></td>
<td><img src="docs/screenshots/elder-home-390.png" alt="Mama’s wallet" width="195"></td>
<td><img src="docs/screenshots/pay-question-390.png" alt="Payment safety question" width="195"></td>
<td><img src="docs/screenshots/family-needs-you-390.png" alt="Family review inbox" width="195"></td>
</tr></table>

## Implementation and Architecture Status

| Component | Status | Details |
| --- | --- | --- |
| **Mama Wallet (Solana Devnet)** | Ready | Supports native SOL & SPL Devnet USDC. Signed using device Ed25519 WebCrypto keys stored in IndexedDB. |
| **Solana Anchor Vault** | Complete | Program Derived Address (PDA) vault (`programs/ward-vault`) enforcing daily caps, ceilings, time windows, and threshold holds. |
| **Policy Engine** | 42 JavaScript tests | Runs offline or alongside RPC. Evaluates all hard limits and deterministic scam-note screening. |
| **Offline Demo Mode** | Zero-credential | Local mock ledger and demo dollars for evaluating UI and scam detection without network calls. |

## Try it in 2 minutes

Use **Node.js 22.23.4+** (verified on 22.23.4 and 24.22.1). From the repository root:

```sh
npm install
npm test
npm run --silent demo:bank-scam
```

The scripted bank-scam test scenario uses a separate in-memory ledger and prints:

```text
SCRIPTED BANK SCAM | Pay now or your account will be frozen. Do not call your family.
HOLD | someone_asked | Mama says someone asked her to send this
FAMILY INBOX | new payee | Bank safe account | safe-account.test
NEW PAYEE | rejected
AUDIT
HOLD | someone_asked | Mama says someone asked her to send this
ACTIVITY | payee_requested | Mama asked to add a new place
ACTIVITY | payee_rejected | Family rejected a new place
```

### Running the App

1. **Offline Demo Mode** (no Solana setup needed):
   ```sh
   npm run dev
   ```
   Open [http://127.0.0.1:4173/family](http://127.0.0.1:4173/family).

2. **Solana Devnet (Native SOL)**:
   ```sh
   npm run dev:solana
   ```
   Connects to Solana Devnet (`https://api.devnet.solana.com`).

3. **Solana Devnet (USDC)**:
   ```sh
   npm run dev:solana:usdc
   ```
   Uses Circle's official Devnet USDC mint (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`).

### 5-Step Demo Walkthrough

1. **Create family:** Enter Chinedu and Mama, keep limits 10 / 3 / 1, and add Oak Street Pharmacy (`pharmacy.test`) as an approved place.
2. **Pair Mama:** Generate a pairing link and open it in a separate browser profile on the same computer; accept the invitation.
3. **Send money:** In Family, send 50.25, preview the quote, and confirm the demo transfer.
4. **Pressure payment held:** In Elder, pay the pharmacy 1, answer **Not sure**, enter “Pay now. Your account will be frozen.”, review, and confirm. Family sees **Needs you · 1**.
5. **Approve or reject:** Resolve the held payment in Family. Approval sends it; rejection stops it without debiting the balance.

[Full 11-step PWA walkthrough](docs/pwa-walkthrough.md) · [Playwright QA and screenshots](docs/qa.md)

## How the rules apply

| Rule | Solana Anchor Vault (`programs/ward-vault`) | Mama Wallet Offline Demo Mode |
| --- | --- | --- |
| **Daily cap and per-payment ceiling** | Hard checks; PDA verifies remaining spend before release. | Balance and spending checks in the local SQLite ledger. |
| **Payee allowlist** | Enforced when `open_payees = false`. | Open recipient with saved places as shortcuts. |
| **Approval threshold** | Above threshold becomes `HOLD`; requires approver signature. | Threshold hold and family review inbox. |
| **UTC spending windows** | Up to eight windows; empty list allows any time. | Defaults to no spending windows; cap resets at UTC midnight. |
| **Note screening** | Screening layer runs before chain submission; hold can be forced. | Deterministic scoring; pressure answers trigger app-layer hold. |

```text
Family
  |
  v
Mama Wallet
  -> Ward check
       -> (mock ledger | Solana PDA vault)
```

[Architecture, storage, and replay](docs/architecture.md)

## Testing the Solana Program

The Anchor program is located in `programs/ward-vault`:

```sh
# Run the complete test suite
npm test

# Run Anchor contract tests
npm run test:vault
```
