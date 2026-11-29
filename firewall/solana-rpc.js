import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { WardInputError } from "./mock-ward.js";
import { base58Decode, base58Encode, isSolanaAddress } from "./solana-usdc.js";

export const SOLANA_DEVNET_RPC = "https://api.devnet.solana.com";

// Field arithmetic for Ed25519 to verify whether a candidate point is on curve.
const P = (1n << 255n) - 19n;
function mod(n) { return ((n % P) + P) % P; }
function pow(base, exp) {
  let res = 1n;
  base = mod(base);
  while (exp > 0n) {
    if (exp & 1n) res = mod(res * base);
    base = mod(base * base);
    exp >>= 1n;
  }
  return res;
}
function inv(n) { return pow(n, P - 2n); }
const D = mod(-121665n * inv(121666n));

export function isOnCurve(bytes) {
  let y = 0n;
  for (let i = 0; i < 32; i++) y += BigInt(bytes[i]) << (BigInt(i) * 8n);
  y &= (1n << 255n) - 1n;
  if (y >= P) return false;
  const y2 = mod(y * y);
  const u = mod(y2 - 1n);
  const v = mod(D * y2 + 1n);
  const uv = mod(u * inv(v));
  if (uv === 0n) return true;
  return pow(uv, (P - 1n) / 2n) === 1n;
}

export function findProgramAddress(seeds, programIdBytes) {
  const marker = Buffer.from("ProgramDerivedAddress");
  const progBytes = typeof programIdBytes === "string" ? base58Decode(programIdBytes) : programIdBytes;
  for (let nonce = 255; nonce >= 0; nonce--) {
    const hasher = createHash("sha256");
    for (const seed of seeds) {
      hasher.update(typeof seed === "string" ? Buffer.from(seed) : seed);
    }
    hasher.update(Uint8Array.of(nonce));
    hasher.update(progBytes);
    hasher.update(marker);
    const hash = hasher.digest();
    if (!isOnCurve(hash)) {
      return { address: base58Encode(hash), addressBytes: new Uint8Array(hash), bump: nonce };
    }
  }
  throw new Error("Unable to find PDA off curve");
}

export function findVaultPda(approverPubkey, programId) {
  const approverBytes = typeof approverPubkey === "string" ? base58Decode(approverPubkey) : approverPubkey;
  return findProgramAddress([Buffer.from("ward_vault"), approverBytes], programId);
}

export function findVaultTokenAccount(vaultPda, mintPubkey) {
  const vaultBytes = typeof vaultPda === "string" ? base58Decode(vaultPda) : vaultPda;
  const mintBytes = typeof mintPubkey === "string" ? base58Decode(mintPubkey) : mintPubkey;
  // Associated Token Account: seeds = [vault, TOKEN_PROGRAM_ID, mint] with ASSOCIATED_TOKEN_PROGRAM_ID
  const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
  return findProgramAddress([vaultBytes, base58Decode(TOKEN_PROGRAM), mintBytes], ATA_PROGRAM);
}

export function anchorSighash(name, type = "global") {
  return createHash("sha256").update(`${type}:${name}`).digest().subarray(0, 8);
}

// Compiles a standard Solana legacy transaction message
export function compileSolanaMessage({ feePayer, recentBlockhash, instructions }) {
  const accountMap = new Map();
  function addAccount(pubkey, isSigner, isWritable) {
    const existing = accountMap.get(pubkey) || { isSigner: false, isWritable: false };
    accountMap.set(pubkey, {
      isSigner: existing.isSigner || isSigner,
      isWritable: existing.isWritable || isWritable,
    });
  }

  addAccount(feePayer, true, true);

  for (const ix of instructions) {
    for (const acc of ix.keys) {
      addAccount(acc.pubkey, acc.isSigner, acc.isWritable);
    }
    addAccount(ix.programId, false, false);
  }

  const accounts = Array.from(accountMap.entries());
  const writableSigners = accounts.filter(([k, p]) => p.isSigner && p.isWritable);
  const feePayerIdx = writableSigners.findIndex(([k]) => k === feePayer);
  if (feePayerIdx > 0) {
    const [fp] = writableSigners.splice(feePayerIdx, 1);
    writableSigners.unshift(fp);
  }
  const readonlySigners = accounts.filter(([k, p]) => p.isSigner && !p.isWritable);
  const writableNonSigners = accounts.filter(([k, p]) => !p.isSigner && p.isWritable);
  const readonlyNonSigners = accounts.filter(([k, p]) => !p.isSigner && !p.isWritable);

  const orderedAccounts = [
    ...writableSigners.map(([k]) => k),
    ...readonlySigners.map(([k]) => k),
    ...writableNonSigners.map(([k]) => k),
    ...readonlyNonSigners.map(([k]) => k),
  ];

  const accountIndexes = new Map(orderedAccounts.map((k, i) => [k, i]));

  const header = Uint8Array.of(
    writableSigners.length + readonlySigners.length,
    readonlySigners.length,
    readonlyNonSigners.length
  );

  const accountKeysCount = encodeCompactU16(orderedAccounts.length);
  const accountKeysBytes = [];
  for (const acc of orderedAccounts) {
    accountKeysBytes.push(...base58Decode(acc));
  }

  const blockhashBytes = base58Decode(recentBlockhash);

  const ixParts = [encodeCompactU16(instructions.length)];
  for (const ix of instructions) {
    const progIdx = accountIndexes.get(ix.programId);
    const keyIndexes = ix.keys.map(k => accountIndexes.get(k.pubkey));
    ixParts.push(Uint8Array.of(progIdx));
    ixParts.push(encodeCompactU16(keyIndexes.length));
    ixParts.push(Uint8Array.from(keyIndexes));
    ixParts.push(encodeCompactU16(ix.data.length));
    ixParts.push(ix.data instanceof Uint8Array ? ix.data : new Uint8Array(ix.data));
  }

  let totalIxLen = 0;
  for (const part of ixParts) totalIxLen += part.length;
  const flatIx = new Uint8Array(totalIxLen);
  let cur = 0;
  for (const part of ixParts) {
    flatIx.set(part, cur);
    cur += part.length;
  }

  const totalLen =
    header.length +
    accountKeysCount.length +
    accountKeysBytes.length +
    blockhashBytes.length +
    flatIx.length;

  const message = new Uint8Array(totalLen);
  let offset = 0;
  message.set(header, offset); offset += header.length;
  message.set(accountKeysCount, offset); offset += accountKeysCount.length;
  message.set(accountKeysBytes, offset); offset += accountKeysBytes.length;
  message.set(blockhashBytes, offset); offset += blockhashBytes.length;
  message.set(flatIx, offset);

  return message;
}

// Compact-u16 encoding used by Solana transaction wire format
export function encodeCompactU16(value) {
  const bytes = [];
  let val = value;
  while (true) {
    let elem = val & 0x7f;
    val >>= 7;
    if (val === 0) {
      bytes.push(elem);
      break;
    } else {
      elem |= 0x80;
      bytes.push(elem);
    }
  }
  return Uint8Array.from(bytes);
}

export function decodeCompactU16(buffer, offset = 0) {
  let value = 0;
  let cursor = offset;
  let shift = 0;
  while (true) {
    const byte = buffer[cursor++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value, length: cursor - offset };
}

// Deserializes Anchor FamilyVault state account
export function decodeFamilyVault(data) {
  const bytes = Buffer.from(data, "base64");
  if (bytes.length < 8) return null;
  const expectedDiscriminator = anchorSighash("FamilyVault", "account");
  if (!bytes.subarray(0, 8).equals(expectedDiscriminator)) {
    throw new Error("Invalid FamilyVault account discriminator");
  }

  let offset = 8;
  const approver = base58Encode(bytes.subarray(offset, offset + 32));
  offset += 32;

  const hasRequester = bytes.readUInt8(offset++);
  let requester = null;
  if (hasRequester) {
    requester = base58Encode(bytes.subarray(offset, offset + 32));
    offset += 32;
  }

  const hasMint = bytes.readUInt8(offset++);
  let mint = null;
  if (hasMint) {
    mint = base58Encode(bytes.subarray(offset, offset + 32));
    offset += 32;
  }

  const isFrozen = Boolean(bytes.readUInt8(offset++));
  const openPayees = Boolean(bytes.readUInt8(offset++));

  const dailyCap = bytes.readBigUInt64LE(offset); offset += 8;
  const perTxCeiling = bytes.readBigUInt64LE(offset); offset += 8;
  const approvalThreshold = bytes.readBigUInt64LE(offset); offset += 8;
  const dailySpent = bytes.readBigUInt64LE(offset); offset += 8;
  const spendDay = bytes.readBigInt64LE(offset); offset += 8;
  const nextRequestId = bytes.readBigUInt64LE(offset); offset += 8;

  const payeesLen = bytes.readUInt32LE(offset); offset += 4;
  const payees = [];
  for (let i = 0; i < payeesLen; i++) {
    payees.push(base58Encode(bytes.subarray(offset, offset + 32)));
    offset += 32;
  }

  const timeWindowsLen = bytes.readUInt32LE(offset); offset += 4;
  const timeWindows = [];
  for (let i = 0; i < timeWindowsLen; i++) {
    const startMinute = bytes.readUInt16LE(offset); offset += 2;
    const endMinute = bytes.readUInt16LE(offset); offset += 2;
    timeWindows.push({ startMinute, endMinute });
  }

  const hasPending = bytes.readUInt8(offset++);
  let pending = null;
  if (hasPending) {
    const id = bytes.readBigUInt64LE(offset); offset += 8;
    const payee = base58Encode(bytes.subarray(offset, offset + 32)); offset += 32;
    const amount = bytes.readBigUInt64LE(offset); offset += 8;
    pending = { id: String(id), payee, amount: String(amount) };
  }

  const bump = bytes.readUInt8(offset++);

  return {
    approver,
    requester,
    mint,
    isFrozen,
    openPayees,
    dailyCap: String(dailyCap),
    perTxCeiling: String(perTxCeiling),
    approvalThreshold: String(approvalThreshold),
    dailySpent: String(dailySpent),
    spendDay: Number(spendDay),
    nextRequestId: String(nextRequestId),
    payees,
    timeWindows,
    pending,
    bump,
  };
}

export function createSolanaReader(rpcUrl = SOLANA_DEVNET_RPC, fetcher = fetch, pause = sleep) {
  async function rpc(method, params = []) {
    let reply;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetcher(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: "ward-solana", method, params }),
          signal: AbortSignal.timeout(6_000),
        });
        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        reply = await response.json();
        break;
      } catch {
        if (attempt === 2) {
          throw new WardInputError("Solana network is temporarily unreachable. Retry in a moment.", 503);
        }
        await pause(300 * (attempt + 1));
      }
    }
    if (reply?.error) {
      throw new WardInputError(`Solana RPC error: ${reply.error.message}`, 503);
    }
    return reply?.result;
  }

  async function getBalance(pubkey) {
    if (!isSolanaAddress(pubkey)) return 0n;
    const res = await rpc("getBalance", [pubkey, { commitment: "confirmed" }]);
    return res?.value !== undefined ? BigInt(res.value) : 0n;
  }

  async function getTokenAccountBalance(tokenAccountPubkey) {
    if (!isSolanaAddress(tokenAccountPubkey)) return 0n;
    try {
      const res = await rpc("getTokenAccountBalance", [tokenAccountPubkey, { commitment: "confirmed" }]);
      return res?.value?.amount ? BigInt(res.value.amount) : 0n;
    } catch {
      return 0n;
    }
  }

  async function getTokenBalanceForOwner(ownerPubkey, mintPubkey) {
    if (!isSolanaAddress(ownerPubkey) || !isSolanaAddress(mintPubkey)) return 0n;
    try {
      const res = await rpc("getTokenAccountsByOwner", [
        ownerPubkey,
        { mint: mintPubkey },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]);
      const accounts = res?.value ?? [];
      let total = 0n;
      for (const acc of accounts) {
        const raw = acc.account?.data?.parsed?.info?.tokenAmount?.amount;
        if (raw) total += BigInt(raw);
      }
      return total;
    } catch {
      return 0n;
    }
  }

  async function getAccountInfo(pubkey) {
    if (!isSolanaAddress(pubkey)) return null;
    const res = await rpc("getAccountInfo", [pubkey, { encoding: "base64", commitment: "confirmed" }]);
    return res?.value;
  }

  async function getLatestBlockhash() {
    const res = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
    return res?.value;
  }

  async function sendTransaction(rawTxBase64) {
    const signature = await rpc("sendTransaction", [
      rawTxBase64,
      { encoding: "base64", preflightCommitment: "confirmed" },
    ]);
    return signature;
  }

  async function confirmTransaction(signature, attempts = 15) {
    for (let i = 0; i < attempts; i++) {
      const res = await rpc("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]);
      const status = res?.value?.[0];
      if (status) {
        if (status.err) {
          throw new WardInputError(`Transaction rejected: ${JSON.stringify(status.err)}`, 409);
        }
        if (["confirmed", "finalized"].includes(status.confirmationStatus)) {
          return status;
        }
      }
      await pause(1_000);
    }
    throw new WardInputError("Transaction confirmation timed out. Check the transaction on explorer.", 409);
  }

  return {
    rpc,
    getBalance,
    getTokenAccountBalance,
    getTokenBalanceForOwner,
    getAccountInfo,
    getLatestBlockhash,
    sendTransaction,
    confirmTransaction,
  };
}
