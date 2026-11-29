// Device private keys stay as non-extractable CryptoKeys in this browser's IndexedDB.
const solanaRpc = "https://api.devnet.solana.com";
let database;

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function toBase58(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let num = 0n;
  for (let i = zeros; i < bytes.length; i++) num = (num << 8n) + BigInt(bytes[i]);
  let encoded = "";
  while (num > 0n) {
    const rem = num % 58n;
    num = num / 58n;
    encoded = ALPHABET[Number(rem)] + encoded;
  }
  return "1".repeat(zeros) + encoded;
}

function openKeys() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("mama-wallet-solana", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("device");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function storage(key, method, value) {
  const db = await openKeys();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("device", method === "get" ? "readonly" : "readwrite");
    const store = transaction.objectStore("device");
    const request = method === "put" ? store.put(value, key) : store[method](key);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function createKey() {
  const keys = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const base58 = toBase58(raw);
  return { account: base58, base58, raw, privateKey: keys.privateKey };
}

export async function newDevice(setupId, elder = false) {
  const key = `setup:${setupId}`;
  let device = await storage(key, "get");
  if (!device) {
    device = { primary: await createKey(), scoped: elder ? await createKey() : null };
    await storage(key, "put", device);
  }
  return { account: device.primary.account, scoped: device.scoped?.account };
}

export async function rememberDevice(setupId, address) {
  const key = `setup:${setupId}`;
  const device = await storage(key, "get");
  if (!device) throw new Error("The Solana device key is missing from this browser");
  await storage(address, "put", device);
  await storage(key, "delete");
}

export async function hasDevice(address, account) {
  const device = await storage(address, "get");
  return Boolean(
    device?.primary.privateKey &&
      (device.primary.account === account || device.primary.base58 === account)
  );
}

export async function signTestnet(api, address, op, args, expectedAccount) {
  const device = await storage(address, "get");
  if (!device || (expectedAccount && device.primary.account !== expectedAccount && device.primary.base58 !== expectedAccount)) {
    throw new Error(op === "scope" || op === "pay"
      ? "Open this wallet in the browser profile that accepted the current pairing link"
      : "Use the original Family browser to sign this transaction");
  }
  const lockBytes = new TextEncoder().encode(JSON.stringify(args));
  const fingerprint = new Uint8Array(await crypto.subtle.digest("SHA-256", lockBytes));
  const lock = `transaction:${address}:${op}:${btoa(String.fromCharCode(...fingerprint))}`;
  let id = await storage(lock, "get");
  if (!id) {
    id = crypto.randomUUID();
    await storage(lock, "put", id);
  }
  try {
    const { bytes } = await api("chain-prepare", { ...args, id, op });
    const message = Uint8Array.from(atob(bytes), value => value.charCodeAt(0));
    const key = op === "pay" ? device.scoped : device.primary;

    // Solana Ed25519 signs the raw transaction message
    const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", key.privateKey, message));
    const signed = new Uint8Array(1 + signature.length + message.length);
    signed[0] = 1; // 1 signature
    signed.set(signature, 1);
    signed.set(message, 1 + signature.length);
    const encoded = btoa(String.fromCharCode(...signed));

    let rejection;
    try {
      const response = await fetch(solanaRpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "sendTransaction",
          params: [encoded, { encoding: "base64" }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      rejection = (await response.json()).error;
    } catch {
      // Fall back to checking status on chain-finish
    }

    let finalized;
    try {
      finalized = await api("chain-finish", { id });
    } catch (error) {
      if (rejection && [409, 503].includes(error.status)) {
        const details = JSON.stringify(rejection);
        if (/insufficient lamports|insufficient balance|InvalidAccountForFee|pay transaction fees/i.test(details)) {
          throw new Error("Solana Devnet reported insufficient balance to pay network fees. Send test SOL to your device or vault.");
        }
        if (/BlockhashNotFound|Transaction signature verification failure/i.test(details)) {
          throw new Error("Solana Devnet rejected this transaction. Please retry.");
        }
      }
      throw error;
    }
    await storage(lock, "delete");
    return finalized;
  } catch (error) {
    if (error.status === 422 || error.status === 400) await storage(lock, "delete");
    throw error;
  }
}
