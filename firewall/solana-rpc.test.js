import test from "node:test";
import assert from "node:assert/strict";
import {
  base58Encode,
  base58Decode,
  isSolanaAddress,
  usdcToAtomic,
  formatUsdc,
  solToLamports,
  formatSol,
  DEVNET_USDC_MINT,
} from "./solana-usdc.js";
import {
  isOnCurve,
  findProgramAddress,
  findVaultPda,
  findVaultTokenAccount,
  anchorSighash,
  encodeCompactU16,
  decodeCompactU16,
  decodeFamilyVault,
  createSolanaReader,
} from "./solana-rpc.js";

test("Base58 encoding and decoding handles random and edge-case byte arrays", () => {
  const cases = [
    new Uint8Array([]),
    new Uint8Array([0]),
    new Uint8Array([0, 0, 1, 2, 3]),
    new Uint8Array(32).fill(255),
  ];
  for (const c of cases) {
    const encoded = base58Encode(c);
    const decoded = base58Decode(encoded);
    assert.deepEqual(decoded, c);
  }
});

test("Solana address validation correctly distinguishes 32-byte Base58 keys", () => {
  assert.equal(isSolanaAddress(DEVNET_USDC_MINT), true);
  assert.equal(isSolanaAddress("11111111111111111111111111111111"), true);
  assert.equal(isSolanaAddress("invalid_char_0_or_O"), false);
  assert.equal(isSolanaAddress("short"), false);
});

test("USDC and SOL unit conversion formats numbers accurately without floating-point errors", () => {
  assert.equal(usdcToAtomic("10"), "10000000");
  assert.equal(usdcToAtomic("10.5"), "10500000");
  assert.equal(usdcToAtomic("0.25"), "250000");
  assert.equal(formatUsdc("10500000"), "10.5");
  assert.equal(formatUsdc("250000"), "0.25");

  assert.equal(solToLamports("1"), "1000000000");
  assert.equal(solToLamports("2.5"), "2500000000");
  assert.equal(formatSol("2500000000"), "2.5");
});

test("PDA derivation computes deterministic off-curve addresses and bumps", () => {
  const dummyProgram = "11111111111111111111111111111111";
  const dummyApprover = DEVNET_USDC_MINT;

  const vault = findVaultPda(dummyApprover, dummyProgram);
  assert.ok(vault.address.length >= 32);
  assert.ok(vault.bump <= 255);
  // Verify that the resulting address is indeed off-curve
  assert.equal(isOnCurve(vault.addressBytes), false);

  const tokenAccount = findVaultTokenAccount(vault.address, DEVNET_USDC_MINT);
  assert.ok(tokenAccount.address.length >= 32);
  assert.equal(isOnCurve(tokenAccount.addressBytes), false);
});

test("Compact-u16 encodes and decodes Solana wire length prefixes correctly", () => {
  for (const val of [0, 1, 127, 128, 255, 300, 16384]) {
    const encoded = encodeCompactU16(val);
    const decoded = decodeCompactU16(encoded);
    assert.equal(decoded.value, val);
  }
});

test("Anchor discriminator and FamilyVault state account decoding", () => {
  const disc = anchorSighash("FamilyVault", "account");
  assert.equal(disc.length, 8);

  // Construct a mock serialized FamilyVault buffer
  const approverKey = new Uint8Array(32).fill(1);
  const requesterKey = new Uint8Array(32).fill(2);
  const buf = Buffer.alloc(300);
  let offset = 0;

  // Discriminator
  disc.copy(buf, offset); offset += 8;
  // Approver
  Buffer.from(approverKey).copy(buf, offset); offset += 32;
  // Requester (Option<Pubkey>: 1, then pubkey)
  buf.writeUInt8(1, offset++);
  Buffer.from(requesterKey).copy(buf, offset); offset += 32;
  // Mint (Option<Pubkey>: 0)
  buf.writeUInt8(0, offset++);
  // isFrozen: false, openPayees: true
  buf.writeUInt8(0, offset++);
  buf.writeUInt8(1, offset++);
  // Limits: daily_cap=100, per_tx_ceiling=60, approval_threshold=25, daily_spent=10, spend_day=50, next_id=2
  buf.writeBigUInt64LE(100n, offset); offset += 8;
  buf.writeBigUInt64LE(60n, offset); offset += 8;
  buf.writeBigUInt64LE(25n, offset); offset += 8;
  buf.writeBigUInt64LE(10n, offset); offset += 8;
  buf.writeBigInt64LE(50n, offset); offset += 8;
  buf.writeBigUInt64LE(2n, offset); offset += 8;
  // payees vec len = 0
  buf.writeUInt32LE(0, offset); offset += 4;
  // time_windows vec len = 0
  buf.writeUInt32LE(0, offset); offset += 4;
  // pending: None (0)
  buf.writeUInt8(0, offset++);
  // bump = 254
  buf.writeUInt8(254, offset++);

  const decoded = decodeFamilyVault(buf.subarray(0, offset).toString("base64"));
  assert.equal(decoded.dailyCap, "100");
  assert.equal(decoded.perTxCeiling, "60");
  assert.equal(decoded.approvalThreshold, "25");
  assert.equal(decoded.dailySpent, "10");
  assert.equal(decoded.spendDay, 50);
  assert.equal(decoded.isFrozen, false);
  assert.equal(decoded.openPayees, true);
  assert.equal(decoded.bump, 254);
});

test("Solana RPC client retries on transient network failures and formats errors", async () => {
  let attempts = 0;
  const mockFetcher = async () => {
    attempts++;
    if (attempts < 2) throw new Error("Connection reset");
    return {
      ok: true,
      json: async () => ({ jsonrpc: "2.0", id: "ward-solana", result: { value: 5000000000 } }),
    };
  };

  const client = createSolanaReader("https://mock.rpc", mockFetcher, async () => {});
  const balance = await client.getBalance(DEVNET_USDC_MINT);
  assert.equal(balance, 5000000000n);
  assert.equal(attempts, 2);
});
