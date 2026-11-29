# Optional integrations: Solana Devnet and Ramps

[Back to README](../README.md) · Run commands from the repository root.

## Solana Devnet Vault & SPL USDC

Ward's on-chain safety rules run on Solana as an Anchor program located in [`programs/ward-vault`](../programs/ward-vault).
- **Native SOL mode**: The Program Derived Address (PDA) holds lamports directly.
- **USDC mode**: The Program Derived Address owns an Associated Token Account (ATA) holding Circle's Devnet USDC (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`).

## Payment Screening Layer

The screening engine runs before payments can be settled on-chain:
- **Deterministic screening**: Checks payment memos for scam indicators (urgency, secrecy, threat to freeze account, or prompt injection attempting to override rules).
- If flagged, Ward changes an otherwise allowable payment into an on-chain `HOLD` requiring family approver confirmation.
