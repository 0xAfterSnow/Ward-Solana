import test from "node:test";
import assert from "node:assert/strict";
import { openSolanaBrowser } from "./solana-browser.js";
import { anchorSighash } from "./solana-rpc.js";
import { DEVNET_USDC_MINT } from "./solana-usdc.js";

test("openSolanaBrowser prepares pay, limits, freeze and review transactions", async () => {
  const mockFetcher = async () => ({
    ok: true,
    json: async () => ({
      jsonrpc: "2.0",
      id: "ward-solana",
      result: {
        value: {
          blockhash: "EkSnNWBD2GMT9PZaxW7y8joxP9D5F4o1E4i1A2sY5wQd",
          lastValidBlockHeight: 123456,
        },
      },
    }),
  });

  const solChain = await openSolanaBrowser({ fetcher: mockFetcher, asset: "sol" });
  assert.equal(solChain.asset, "sol");

  // Prepare pay
  const payTx = await solChain.prepare({
    op: "pay",
    signer: "11111111111111111111111111111111",
    keyHex: "11111111111111111111111111111111",
    address: DEVNET_USDC_MINT,
    args: { amount: "1000000", force_review: false },
  });
  assert.ok(payTx.bytes);
  assert.ok(payTx.hash);
  assert.equal(payTx.instructionName, "request_payment");

  // Prepare limits
  const limitsTx = await solChain.prepare({
    op: "limits",
    signer: "11111111111111111111111111111111",
    keyHex: "11111111111111111111111111111111",
    address: DEVNET_USDC_MINT,
    args: { dailyCap: "100", perTxCeiling: "50", approvalThreshold: "20" },
  });
  assert.equal(limitsTx.instructionName, "set_limits");

  // Prepare freeze
  const freezeTx = await solChain.prepare({
    op: "freeze",
    signer: "11111111111111111111111111111111",
    keyHex: "11111111111111111111111111111111",
    address: DEVNET_USDC_MINT,
    args: { frozen: true },
  });
  assert.equal(freezeTx.instructionName, "set_frozen");
});

test("openSolanaBrowser for USDC routes to token payment instructions", async () => {
  const mockFetcher = async () => ({
    ok: true,
    json: async () => ({
      jsonrpc: "2.0",
      id: "ward-solana",
      result: {
        value: {
          blockhash: "EkSnNWBD2GMT9PZaxW7y8joxP9D5F4o1E4i1A2sY5wQd",
          lastValidBlockHeight: 123456,
        },
      },
    }),
  });

  const usdcChain = await openSolanaBrowser({ fetcher: mockFetcher, asset: "usdc" });
  assert.equal(usdcChain.asset, "usdc");
  assert.equal(usdcChain.token, DEVNET_USDC_MINT);

  const payTx = await usdcChain.prepare({
    op: "pay",
    signer: "11111111111111111111111111111111",
    keyHex: "11111111111111111111111111111111",
    address: DEVNET_USDC_MINT,
    args: { amount: "5000000", force_review: true },
  });
  assert.equal(payTx.instructionName, "request_token_payment");
});
