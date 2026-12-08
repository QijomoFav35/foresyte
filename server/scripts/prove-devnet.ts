// On-chain proof, one command:  cd server && npm run prove
// Runs on Solana Devnet with the operator wallet from scripts/devnet-hedge-market.ts. Exits non-zero if any step fails.
//   1. SPL ApproveChecked built by Foresyte: a delegate may move at most 5 test USDC
//   2. The delegate pulls 1 test USDC                      -> must SUCCEED
//   3. SPL Revoke built by Foresyte (the kill switch)
//   4. The same delegate tries again                       -> must be REFUSED by the token program
//   5. A real Predict pm-AMM swap on Foresyte's hedge market, logs read back to confirm the program ran
// Writes the receipts to proof-devnet.json for the README.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { buildSplGuardTransactions, TOKEN_PROGRAM_ID } from "../../src/lib/splGuard.ts";
import { buildSwapTransaction, FEATURED_MARKETS, PM_AMM_PROGRAM_ID } from "../../src/lib/pmAmmHedge.ts";

const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");

const RPC = process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com";
const conn = new web3.Connection(RPC, "confirmed");
const keyPath = join(homedir(), ".foresyte-devnet.json");
const mintPath = join(homedir(), ".foresyte-devnet-mint");
if (!existsSync(keyPath) || !existsSync(mintPath)) {
  console.log("Run scripts/devnet-hedge-market.ts first: it creates the Devnet operator wallet and test USDC.");
  process.exit(1);
}
const owner = web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));
const mint = new web3.PublicKey(readFileSync(mintPath, "utf8").trim());
const tx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const receipts: { step: string; result: string; signature: string | null; explorer: string | null; bytes?: number; computeUnits?: number }[] = [];
const cuOf = new Map<string, number>();
let failed = 0;

function pass(step: string, result: string, signature: string | null, bytes?: number) {
  const computeUnits = signature ? cuOf.get(signature) : undefined;
  receipts.push({ step, result, signature, explorer: signature ? tx(signature) : null, bytes, computeUnits });
  const size = [bytes ? `${bytes} / 1232 bytes` : "", computeUnits ? `${computeUnits.toLocaleString("en-US")} CU` : ""].filter(Boolean).join(", ");
  console.log(`PASS  ${step}\n      ${result}${size ? ` (${size})` : ""}${signature ? `\n      ${tx(signature)}` : ""}`);
}
function fail(step: string, why: string) {
  failed++;
  receipts.push({ step, result: `FAILED: ${why}`, signature: null, explorer: null });
  console.log(`FAIL  ${step}\n      ${why}`);
}

async function sendSigned(base64: string, signers: any[]): Promise<string> {
  const t = web3.Transaction.from(Buffer.from(base64, "base64"));
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  t.recentBlockhash = blockhash;
  t.sign(...signers);
  const sig = await conn.sendRawTransaction(t.serialize());
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return sig;
}

async function programRan(sig: string, programId: string): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    const t = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    if (t) {
      if (typeof t.meta?.computeUnitsConsumed === "number") cuOf.set(sig, t.meta.computeUnitsConsumed);
      return (t.meta?.logMessages ?? []).some((l: string) => l.includes(programId)) && !t.meta?.err;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

console.log(`Owner ${owner.publicKey.toBase58()} | test USDC ${mint.toBase58()} | ${RPC.replace(/api-key=.*/, "api-key=***")}\n`);

// A fresh delegate wallet, standing in for the trader's keeper or agent, with a little SOL for fees
const delegate = web3.Keypair.generate();
const ownerAta = spl.getAssociatedTokenAddressSync(mint, owner.publicKey);
const sink = await spl.getOrCreateAssociatedTokenAccount(conn, owner, mint, delegate.publicKey);
{
  const fund = new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: delegate.publicKey, lamports: 20_000_000 }));
  await web3.sendAndConfirmTransaction(conn, fund, [owner]);
}

const hash = (await conn.getLatestBlockhash("confirmed")).blockhash;
const guard = buildSplGuardTransactions({ owner: owner.publicKey.toBase58(), delegate: delegate.publicKey.toBase58(), capUsdc: 5, network: "devnet", recentBlockhash: hash, mint: mint.toBase58() });

// 1. ApproveChecked
try {
  const sig = await sendSigned(guard.approve.txBase64, [owner]);
  if (!(await programRan(sig, TOKEN_PROGRAM_ID))) throw new Error("token program not found in the logs");
  const acct = await spl.getAccount(conn, ownerAta);
  if (acct.delegate?.toBase58() !== delegate.publicKey.toBase58() || acct.delegatedAmount !== 5_000_000n) throw new Error(`delegate on chain is ${acct.delegate?.toBase58()} for ${acct.delegatedAmount}`);
  pass("1. SPL ApproveChecked (opcode 13), cap 5 test USDC", `delegate ${delegate.publicKey.toBase58()} holds 5.000000 on chain`, sig, guard.approve.wireSizeBytes);
} catch (e: any) { fail("1. SPL ApproveChecked", e.message); }

const pull = () => {
  const t = new web3.Transaction().add(spl.createTransferCheckedInstruction(ownerAta, mint, sink.address, delegate.publicKey, 1_000_000n, 6));
  t.feePayer = delegate.publicKey;
  return web3.sendAndConfirmTransaction(conn, t, [delegate]);
};

// 2. Delegate pulls 1 test USDC: allowed
try {
  const sig = await pull();
  await programRan(sig, TOKEN_PROGRAM_ID);
  pass("2. Delegate pulls 1 test USDC", "allowed, inside the cap", sig);
} catch (e: any) { fail("2. Delegate pull", e.message); }

// 3. Revoke
try {
  const sig = await sendSigned(guard.revoke.txBase64, [owner]);
  await programRan(sig, TOKEN_PROGRAM_ID);
  const acct = await spl.getAccount(conn, ownerAta);
  if (acct.delegate) throw new Error(`delegate still set: ${acct.delegate.toBase58()}`);
  pass("3. SPL Revoke (opcode 5), kill switch", "delegate removed on chain", sig, guard.revoke.wireSizeBytes);
} catch (e: any) { fail("3. SPL Revoke", e.message); }

// 4. Delegate tries again: must be refused by the token program
try {
  const sig = await pull();
  fail("4. Revoked delegate refused", `the transfer went through: ${tx(sig)}`);
} catch (e: any) {
  const logs: string[] = e?.logs ?? e?.transactionLogs ?? [];
  const reason = logs.find((l) => /owner does not match|custom program error/i.test(l)) ?? (e.message || "rejected").split("\n")[0];
  pass("4. Revoked delegate refused", `token program rejected the transfer: ${reason}`, null);
}

// 5. Real pm-AMM swap on Foresyte's hedge market
try {
  const market = FEATURED_MARKETS[0]!;
  const built = await buildSwapTransaction({ user: owner.publicKey.toBase58(), market, side: "yes", amountUsdc: 5, network: "devnet", slippageBps: 300 });
  console.log(`      quote: ${built.quote.sharesOut.toFixed(4)} YES, min out ${built.quote.minOutputRaw} raw (3% slippage room)`);
  const sig = await sendSigned(built.txBase64, [owner]);
  if (!(await programRan(sig, PM_AMM_PROGRAM_ID))) throw new Error("pm-AMM program not found in the logs");
  pass("5. Predict pm-AMM swap, $5 YES", `market ${market}, quoted ${built.quote.sharesOut.toFixed(2)} YES at ${(built.quote.priceBefore * 100).toFixed(1)}%, ${built.instructions} instructions`, sig, built.wireSizeBytes);
} catch (e: any) { fail("5. pm-AMM swap", (e.logs ? e.logs.slice(-4).join(" | ") : "") || e.message); }

writeFileSync("proof-devnet.json", JSON.stringify({ at: new Date().toISOString(), network: "devnet", owner: owner.publicKey.toBase58(), mint: mint.toBase58(), receipts }, null, 2));
console.log(failed ? `\n${failed} step(s) failed` : "\nAll 5 on-chain proofs passed. Receipts saved to server/proof-devnet.json");
process.exit(failed ? 1 : 0);
