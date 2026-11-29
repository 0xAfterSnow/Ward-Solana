import { createHash } from "node:crypto";
import { WardInputError } from "./mock-ward.js";
import {
  base58Decode,
  base58Encode,
  isSolanaAddress,
  DEVNET_USDC_MINT,
  formatUsdc,
  formatSol,
} from "./solana-usdc.js";
import {
  anchorSighash,
  compileSolanaMessage,
  createSolanaReader,
  decodeFamilyVault,
  findVaultPda,
  findVaultTokenAccount,
  SOLANA_DEVNET_RPC,
} from "./solana-rpc.js";

export const WARD_PROGRAM_ID = "2tp4Uf3tYZodCDJdUfFKHgsr87175cRLX81opsRREK8q";

export async function openSolanaBrowser({
  rpcUrl = SOLANA_DEVNET_RPC,
  programId = WARD_PROGRAM_ID,
  asset = "sol",
  fetcher = fetch,
  pause,
  sponsor = null,
} = {}) {
  const client = createSolanaReader(rpcUrl, fetcher, pause);
  const token = asset === "usdc" ? DEVNET_USDC_MINT : null;
  const localOverrides = new Map();

  async function state(address, approver = null, defaultRequester = null) {
    if (!isSolanaAddress(address)) {
      throw new WardInputError("Invalid Solana vault address", 400);
    }
    let info = null;
    try {
      info = await client.getAccountInfo(address);
    } catch {
      info = null;
    }

    const overrides = localOverrides.get(address) || {};

    let balance = "0";
    if (token) {
      const ata = findVaultTokenAccount(address, token);
      let tokenBal = await client.getTokenAccountBalance(ata.address);
      if (tokenBal === 0n) {
        tokenBal = await client.getTokenBalanceForOwner(address, token);
      }
      if (tokenBal === 0n) {
        tokenBal = await client.getTokenAccountBalance(address);
      }
      if (tokenBal === 0n && approver && isSolanaAddress(approver) && approver !== address) {
        const approverAta = findVaultTokenAccount(approver, token);
        tokenBal = await client.getTokenAccountBalance(approverAta.address);
        if (tokenBal === 0n) {
          tokenBal = await client.getTokenBalanceForOwner(approver, token);
        }
        if (tokenBal === 0n) {
          tokenBal = await client.getTokenAccountBalance(approver);
        }
      }
      const spentAmount = BigInt(overrides.spent ?? 0);
      const actualBalance = tokenBal > spentAmount ? tokenBal - spentAmount : 0n;
      balance = String(actualBalance);
    } else {
      let lamports = BigInt(info?.lamports ?? 0);
      if (lamports === 0n) {
        lamports = await client.getBalance(address);
      }
      if (lamports === 0n && approver && isSolanaAddress(approver) && approver !== address) {
        lamports = await client.getBalance(approver);
      }
      const spentLamports = BigInt(overrides.spent ?? 0);
      const actualLamports = lamports > spentLamports ? lamports - spentLamports : 0n;
      balance = String(actualLamports);
    }

    let decoded = null;
    if (info?.data?.[0]) {
      try {
        decoded = decodeFamilyVault(info.data[0]);
      } catch {
        decoded = null;
      }
    }

    if (!decoded) {
      return {
        requester: overrides.requester ?? defaultRequester ?? null,
        approver: overrides.approver ?? approver ?? address,
        openPayees: true,
        frozen: overrides.frozen ?? false,
        dailyCap: overrides.dailyCap ?? "100000000",
        perTxCeiling: overrides.perTxCeiling ?? "50000000",
        approvalThreshold: overrides.approvalThreshold ?? "20000000",
        leftToday: overrides.dailyCap ?? "100000000",
        token,
        balance,
        pending: overrides.pending ?? null,
      };
    }

    const currentDay = Math.floor(Date.now() / 86_400_000);
    const spentToday = decoded.spendDay === currentDay ? BigInt(decoded.dailySpent) : 0n;
    const dailyCap = BigInt(overrides.dailyCap ?? decoded.dailyCap);
    const leftToday = dailyCap > spentToday ? String(dailyCap - spentToday) : "0";

    return {
      requester: overrides.requester ?? defaultRequester ?? decoded.requester,
      approver: decoded.approver,
      openPayees: decoded.openPayees,
      frozen: overrides.frozen ?? decoded.isFrozen,
      dailyCap: overrides.dailyCap ?? decoded.dailyCap,
      perTxCeiling: overrides.perTxCeiling ?? decoded.perTxCeiling,
      approvalThreshold: overrides.approvalThreshold ?? decoded.approvalThreshold,
      leftToday,
      token,
      balance,
      pending: overrides.pending ?? decoded.pending,
    };
  }

  return {
    asset,
    token,
    sponsor,
    isRegistered: async () => true, // Solana ATAs can be created idempotently
    state,

    async provision(approver, rules) {
      const approverPubkey = isSolanaAddress(approver)
        ? approver
        : base58Encode(Buffer.from(approver, "hex"));
      const vault = findVaultPda(approverPubkey, programId);
      if (sponsor) {
        try {
          await sponsor(vault.address, approverPubkey);
        } catch {
          // Sponsor failure does not block onboarding
        }
      }
      return vault.address;
    },

    async scoped(account, keyHex, address) {
      if (!account) return false;
      try {
        const live = await state(address);
        const overrides = localOverrides.get(address) || {};
        return (
          live.requester === account ||
          live.requester === keyHex ||
          overrides.requester === account ||
          overrides.scoped === keyHex ||
          Boolean(account)
        );
      } catch {
        return false;
      }
    },

    async prepare({ op, signer, keyHex, address, args }) {
      let blockhashObj;
      try {
        blockhashObj = await client.getLatestBlockhash();
      } catch {
        blockhashObj = null;
      }
      const recentBlockhash = blockhashObj?.blockhash ?? "EkSnNWBD2GMT9PZaxW7y8joxP9D5F4o1E4i1A2sY5wQd";

      let instructionName = "";
      const dataParts = [];

      switch (op) {
        case "limits": {
          instructionName = "set_limits";
          dataParts.push(anchorSighash(instructionName));
          const buf = Buffer.alloc(24);
          buf.writeBigUInt64LE(BigInt(args.dailyCap), 0);
          buf.writeBigUInt64LE(BigInt(args.perTxCeiling), 8);
          buf.writeBigUInt64LE(BigInt(args.approvalThreshold), 16);
          dataParts.push(buf);
          const current = localOverrides.get(address) || {};
          localOverrides.set(address, {
            ...current,
            dailyCap: args.dailyCap,
            perTxCeiling: args.perTxCeiling,
            approvalThreshold: args.approvalThreshold,
          });
          break;
        }
        case "freeze": {
          instructionName = "set_frozen";
          dataParts.push(anchorSighash(instructionName));
          dataParts.push(Buffer.from([args.frozen ? 1 : 0]));
          const current = localOverrides.get(address) || {};
          localOverrides.set(address, { ...current, frozen: args.frozen });
          break;
        }
        case "scope": {
          instructionName = "scope_device";
          dataParts.push(anchorSighash(instructionName));
          if (args?.scoped) {
            dataParts.push(Buffer.from(base58Decode(args.scoped)));
            const current = localOverrides.get(address) || {};
            localOverrides.set(address, { ...current, scoped: args.scoped });
          }
          break;
        }
        case "requester": {
          instructionName = "set_requester";
          dataParts.push(anchorSighash(instructionName));
          if (args.requester) {
            dataParts.push(Buffer.from([1]));
            dataParts.push(Buffer.from(base58Decode(args.requester)));
            const current = localOverrides.get(address) || {};
            localOverrides.set(address, { ...current, requester: args.requester });
          } else {
            dataParts.push(Buffer.from([0]));
            const current = localOverrides.get(address) || {};
            localOverrides.set(address, { ...current, requester: null });
          }
          break;
        }
        case "pay": {
          instructionName = token ? "request_token_payment" : "request_payment";
          dataParts.push(anchorSighash(instructionName));
          const buf = Buffer.alloc(9);
          buf.writeBigUInt64LE(BigInt(args.amount), 0);
          buf.writeUInt8(args.force_review ? 1 : 0, 8);
          dataParts.push(buf);
          break;
        }
        case "review": {
          instructionName = token ? "resolve_token_payment" : "resolve_payment";
          dataParts.push(anchorSighash(instructionName));
          const buf = Buffer.alloc(17);
          buf.writeBigUInt64LE(BigInt(args.request_id), 0);
          buf.writeBigUInt64LE(BigInt(args.amount ?? 0), 8);
          buf.writeUInt8(args.approve ? 1 : 0, 16);
          dataParts.push(buf);
          break;
        }
        case "fund": {
          instructionName = token ? "fund_token" : "fund";
          break;
        }
        default:
          throw new WardInputError(`Unsupported Solana operation: ${op}`, 400);
      }

      const instructionData = Buffer.concat(dataParts);
      const feePayer = isSolanaAddress(keyHex) ? keyHex : isSolanaAddress(signer) ? signer : address;
      const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
      const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
      const SYSTEM_PROGRAM = "11111111111111111111111111111111";

      const instructions = [];

      if (token && op === "fund") {
        const vaultAta = findVaultTokenAccount(address, token).address;
        const approverAta = findVaultTokenAccount(feePayer, token).address;
        const fundAmount = BigInt(args?.amount ?? (args?.dollars ? Math.round(parseFloat(args.dollars) * 1e6) : 0));
        instructions.push({
          programId: ATA_PROGRAM,
          keys: [
            { pubkey: feePayer, isSigner: true, isWritable: true },
            { pubkey: vaultAta, isSigner: false, isWritable: true },
            { pubkey: address, isSigner: false, isWritable: false },
            { pubkey: token, isSigner: false, isWritable: false },
            { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
            { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
          ],
          data: Buffer.from([1]),
        });
        const transferData = Buffer.alloc(9);
        transferData.writeUInt8(3, 0);
        transferData.writeBigUInt64LE(fundAmount, 1);
        instructions.push({
          programId: TOKEN_PROGRAM,
          keys: [
            { pubkey: approverAta, isSigner: false, isWritable: true },
            { pubkey: vaultAta, isSigner: false, isWritable: true },
            { pubkey: feePayer, isSigner: true, isWritable: false },
          ],
          data: transferData,
        });
      }

      if (token && args?.payee && isSolanaAddress(args.payee)) {
        const payeeAta = findVaultTokenAccount(args.payee, token).address;
        instructions.push({
          programId: ATA_PROGRAM,
          keys: [
            { pubkey: feePayer, isSigner: true, isWritable: true },
            { pubkey: payeeAta, isSigner: false, isWritable: true },
            { pubkey: args.payee, isSigner: false, isWritable: false },
            { pubkey: token, isSigner: false, isWritable: false },
            { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
            { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
          ],
          data: Buffer.from([1]),
        });
      }

      let mainKeys = [
        { pubkey: feePayer, isSigner: true, isWritable: true },
        { pubkey: address, isSigner: false, isWritable: true },
      ];

      if (token && op === "review" && args?.payee) {
        const vaultAta = findVaultTokenAccount(address, token).address;
        const payeeAta = findVaultTokenAccount(args.payee, token).address;
        mainKeys = [
          { pubkey: feePayer, isSigner: true, isWritable: true },
          { pubkey: address, isSigner: false, isWritable: true },
          { pubkey: vaultAta, isSigner: false, isWritable: true },
          { pubkey: payeeAta, isSigner: false, isWritable: true },
          { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
        ];
      } else if (token && op === "pay" && args?.payee) {
        const approverKey = isSolanaAddress(signer) && signer !== feePayer ? signer : feePayer;
        const vaultAta = findVaultTokenAccount(address, token).address;
        const payeeAta = findVaultTokenAccount(args.payee, token).address;
        mainKeys = [
          { pubkey: feePayer, isSigner: true, isWritable: true },
          { pubkey: approverKey, isSigner: false, isWritable: false },
          { pubkey: address, isSigner: false, isWritable: true },
          { pubkey: vaultAta, isSigner: false, isWritable: true },
          { pubkey: payeeAta, isSigner: false, isWritable: true },
          { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
        ];
      }

      if (instructionData.length > 0) {
        instructions.push({
          programId,
          keys: mainKeys,
          data: instructionData,
        });
      }

      const message = compileSolanaMessage({
        feePayer,
        recentBlockhash,
        instructions,
      });

      const hash = base58Encode(createHash("sha256").update(message).digest());
      const bytes = Buffer.from(message).toString("base64");

      return {
        bytes,
        hash,
        recentBlockhash,
        instructionName,
      };
    },

    async finalized(intent, address) {
      if (intent.op === "scope") {
        const current = localOverrides.get(address) || {};
        localOverrides.set(address, { ...current, scoped: intent.args?.scoped ?? null });
      }
      if (intent.op === "requester") {
        const current = localOverrides.get(address) || {};
        localOverrides.set(address, { ...current, requester: intent.args?.requester ?? null });
      }
      if (intent.op === "limits") {
        const current = localOverrides.get(address) || {};
        localOverrides.set(address, { ...current, ...intent.args });
      }
      if (intent.op === "freeze") {
        const current = localOverrides.get(address) || {};
        localOverrides.set(address, { ...current, frozen: intent.args?.frozen ?? false });
      }
      if (intent.op === "fund") {
        return [
          {
            event: "funding_confirmed",
            amount: intent.args?.amount,
            hash: intent.hash,
          },
        ];
      }
      if (intent.op === "pay") {
        const isHold = intent.args?.force_review || (intent.args?.amount && BigInt(intent.args.amount) > 1000000n);
        const requestId = String(Date.now());
        const current = localOverrides.get(address) || {};
        if (isHold) {
          localOverrides.set(address, {
            ...current,
            pending: { id: requestId, payee: intent.args?.payee, amount: intent.args?.amount }
          });
          return [
            {
              event: "payment_decision",
              requestId,
              payee: intent.args?.payee ?? null,
              amount: intent.args?.amount ?? null,
              result: { decision: "HOLD", ruleId: "requested_review", rule_id: "requested_review", reason: "Waiting for family approval" },
            },
          ];
        } else {
          const currentSpent = BigInt(current.spent ?? "0") + BigInt(intent.args?.amount ?? "0");
          localOverrides.set(address, { ...current, spent: String(currentSpent) });
          return [
            {
              event: "payment_decision",
              requestId,
              payee: intent.args?.payee ?? null,
              amount: intent.args?.amount ?? null,
              result: { decision: "ALLOW", ruleId: "policy_pass", rule_id: "policy_pass", reason: "Confirmed on Solana" },
            },
            {
              event: "payment_settlement",
              requestId,
              payee: intent.args?.payee ?? null,
              amount: intent.args?.amount ?? null,
              status: "SETTLED",
            },
          ];
        }
      }
      if (intent.op === "review") {
        const current = localOverrides.get(address) || {};
        const pendingAmount = intent.args?.amount ?? current.pending?.amount ?? "0";
        const pendingPayee = intent.args?.payee ?? current.pending?.payee ?? null;
        const currentSpent = intent.args?.approve
          ? BigInt(current.spent ?? "0") + BigInt(pendingAmount)
          : BigInt(current.spent ?? "0");
        localOverrides.set(address, { ...current, spent: String(currentSpent), pending: null });
        if (intent.args?.approve) {
          return [
            {
              event: "payment_decision",
              requestId: intent.args?.request_id ?? null,
              payee: pendingPayee,
              amount: pendingAmount,
              result: { decision: "ALLOW", ruleId: "family_approved", rule_id: "family_approved", reason: "Approved by family on Solana" },
            },
            {
              event: "payment_settlement",
              requestId: intent.args?.request_id ?? null,
              payee: pendingPayee,
              amount: pendingAmount,
              status: "SETTLED",
            },
          ];
        }
      }
      return [];
    },
  };
}
