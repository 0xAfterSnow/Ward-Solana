// Circle's official six-decimal USDC on Solana Devnet.
export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE = 58n;
const ALPHABET_MAP = new Map();
for (let i = 0; i < ALPHABET.length; i++) {
  ALPHABET_MAP.set(ALPHABET[i], BigInt(i));
}

export function base58Encode(bytes) {
  const uint8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let zeros = 0;
  while (zeros < uint8.length && uint8[zeros] === 0) {
    zeros++;
  }
  let num = 0n;
  for (let i = zeros; i < uint8.length; i++) {
    num = (num << 8n) + BigInt(uint8[i]);
  }
  let encoded = "";
  while (num > 0n) {
    const rem = num % BASE;
    num = num / BASE;
    encoded = ALPHABET[Number(rem)] + encoded;
  }
  return "1".repeat(zeros) + encoded;
}

export function base58Decode(str) {
  if (typeof str !== "string") throw new TypeError("Expected base58 string");
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") {
    zeros++;
  }
  let num = 0n;
  for (let i = zeros; i < str.length; i++) {
    const val = ALPHABET_MAP.get(str[i]);
    if (val === undefined) throw new Error(`Invalid Base58 character: ${str[i]}`);
    num = num * BASE + val;
  }
  const bytes = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num = num >> 8n;
  }
  return new Uint8Array([...new Array(zeros).fill(0), ...bytes]);
}

export function isSolanaAddress(value) {
  if (typeof value !== "string" || value.length < 32 || value.length > 44) return false;
  try {
    const decoded = base58Decode(value);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

export function usdcToAtomic(value) {
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return null;
  const [dollars, cents = ""] = value.split(".");
  return String(BigInt(dollars) * 1_000_000n + BigInt(cents.padEnd(2, "0")) * 10_000n);
}

export function formatUsdc(value) {
  const amount = BigInt(value);
  const fraction = String(amount % 1_000_000n).padStart(6, "0").replace(/0+$/, "");
  return `${amount / 1_000_000n}${fraction ? "." + fraction : ""}`;
}

export function solToLamports(value) {
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,9})?$/.test(value)) return null;
  const [sol, fractions = ""] = value.split(".");
  return String(BigInt(sol) * 1_000_000_000n + BigInt(fractions.padEnd(9, "0")));
}

export function formatSol(value) {
  const amount = BigInt(value);
  const fraction = String(amount % 1_000_000_000n).padStart(9, "0").replace(/0+$/, "");
  return `${amount / 1_000_000_000n}${fraction ? "." + fraction : ""}`;
}
