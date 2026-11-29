import { readFileSync, existsSync } from "node:fs";
import { createPrivateKey, sign } from "node:crypto";
import { base58Encode, isSolanaAddress } from "./solana-usdc.js";
import { compileSolanaMessage } from "./solana-rpc.js";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const DEFAULT_RPC = "https://api.devnet.solana.com";

export function createSolanaSponsor({
  keyPath = ".keys/deployer.json",
  keyJson = process.env.SOLANA_DEPLOYER_KEY,
  rpcUrl = process.env.SOLANA_RPC_URL ?? DEFAULT_RPC,
  amountLamports = 2000000n, // 0.002 SOL
} = {}) {
  let keyBytes = null;
  if (keyJson) {
    try {
      keyBytes = typeof keyJson === "string" ? JSON.parse(keyJson) : keyJson;
    } catch {
      keyBytes = null;
    }
  }
  if (!keyBytes && existsSync(keyPath)) {
    try {
      keyBytes = JSON.parse(readFileSync(keyPath, "utf8"));
    } catch {
      keyBytes = null;
    }
  }
  if (!keyBytes || !Array.isArray(keyBytes) || keyBytes.length < 64) {
    return null;
  }

  const seed = Buffer.from(keyBytes.slice(0, 32));
  const pubkey = base58Encode(Buffer.from(keyBytes.slice(32)));
  const pkcs8Header = Buffer.from("302e020100300506032b657004220420", "hex");
  const keyObj = createPrivateKey({ key: Buffer.concat([pkcs8Header, seed]), format: "der", type: "pkcs8" });

  return async function sponsor(...targets) {
    for (const target of targets.filter(isSolanaAddress)) {
      try {
        const { result: bhResult } = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestBlockhash" }),
        }).then(r => r.json());

        if (!bhResult?.value?.blockhash) continue;
        const recentBlockhash = bhResult.value.blockhash;

        const data = Buffer.alloc(12);
        data.writeUInt32LE(2, 0); // SystemProgram.transfer index = 2
        data.writeBigUInt64LE(BigInt(amountLamports), 4);

        const instructions = [{
          programId: SYSTEM_PROGRAM,
          keys: [
            { pubkey, isSigner: true, isWritable: true },
            { pubkey: target, isSigner: false, isWritable: true },
          ],
          data,
        }];

        const message = compileSolanaMessage({
          feePayer: pubkey,
          recentBlockhash,
          instructions,
        });

        const signature = sign(null, message, keyObj);
        const signed = Buffer.concat([Buffer.from([1]), signature, message]);

        await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "sendTransaction",
            params: [signed.toString("base64"), { encoding: "base64" }],
          }),
        });
      } catch {
        // Sponsorship failure does not block onboarding
      }
    }
  };
}
