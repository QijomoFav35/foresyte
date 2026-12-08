// A full liquidation-hedge lifecycle on Predict's pm-AMM (Devnet): price, enter, settle.
//   npm run lifecycle -- [SOL|BTC|ETH] [LONG|SHORT] [collateral] [leverage] [minutes]
// Defaults: SOL LONG 500 100 15. High leverage puts the liquidation price close enough to touch in minutes.
//   1. price   live Jupiter read; strike = liquidation price; seed = odds of touching it within the window
//   2. create  a pm-AMM market for the window, seeded at those odds, funded with test USDC
//   3. enter   buy $5 of YES
//   4. settle  after it ends, read Binance and Coinbase 1-minute candles; both must agree it did or did not touch
//   5. resolve the market on chain from that answer (or refuse, and leave it unresolved, if they disagree)
//   6. claim   winnings and the LP residuals back to the operator
// Uses the Devnet operator wallet and test USDC from scripts/devnet-hedge-market.ts. Receipts go to lifecycle-devnet.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { Deadline } from "../../src/lib/http.ts";
import { fetchJupiterMarket } from "../../src/lib/jupiterPerps.ts";
import { assessPerpWickRisk, barrierTouchProbability, type Side } from "../../src/lib/perpRisk.ts";
import { buildSwapTransaction, chainNow, PM_AMM_PROGRAM_ID, PM_AMM_USDC_DEVNET } from "../../src/lib/pmAmmHedge.ts";
import { decideSettlement, fetchWindowCandles } from "../../src/lib/settle.ts";

const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { AnchorProvider } = require("@anchor-lang/core");

const [assetArg = "SOL", sideArg = "LONG", collArg = "500", levArg = "100", minArg = "15"] = process.argv.slice(2);
const RPC = process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com";
const conn = new web3.Connection(RPC, "confirmed");
const keyPath = join(homedir(), ".foresyte-devnet.json");
const mintPath = join(homedir(), ".foresyte-devnet-mint");
if (!existsSync(keyPath) || !existsSync(mintPath)) { console.log("Run scripts/devnet-hedge-market.ts first."); process.exit(1); }
const kp = web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));
const mint = new web3.PublicKey(readFileSync(mintPath, "utf8").trim());
const wallet = {
  publicKey: kp.publicKey,
  signTransaction: async (tx: any) => { tx.partialSign(kp); return tx; },
  signAllTransactions: async (txs: any[]) => txs.map((tx) => { tx.partialSign(kp); return tx; }),
};
const client = PmAmmClient.fromProvider(new AnchorProvider(conn, wallet, { commitment: "confirmed" }), new web3.PublicKey(PM_AMM_PROGRAM_ID), new web3.PublicKey(PM_AMM_USDC_DEVNET));
const ex = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const receipts: Record<string, unknown>[] = [];
const log = (step: string, detail: string, sig?: string) => {
  receipts.push({ step, detail, signature: sig ?? null, explorer: sig ? ex(sig) : null });
  console.log(`${step}\n      ${detail}${sig ? `\n      ${ex(sig)}` : ""}`);
};
const save = (extra: Record<string, unknown>) => writeFileSync("lifecycle-devnet.json", JSON.stringify({ at: new Date().toISOString(), network: "devnet", ...extra, receipts }, null, 2));

// 1. price
const side = (sideArg.toUpperCase() === "SHORT" ? "SHORT" : "LONG") as Side;
const minutes = Math.max(3, Math.min(60, Number(minArg)));
const m = await fetchJupiterMarket(assetArg.toUpperCase(), side, new Deadline(8000));
const a = assessPerpWickRisk(m, { side, collateralUsdc: Number(collArg), leverage: Number(levArg) });
const strike = a.liqPrice.now;
const odds = barrierTouchProbability(m.price, strike, a.dailyVolPct, minutes / 60);
const seedBps = Math.round(Math.min(9500, Math.max(500, odds * 10_000)));
const direction = side === "LONG" ? "below" : "above";
const s = strike >= 1000 ? Math.round(strike).toString() : strike.toFixed(2);
const name = `${a.asset} ${direction} $${s} in ${minutes}m`.slice(0, 32);
log("1. Price", `Jupiter ${a.asset} $${m.price.toFixed(4)}; a ${a.leverage}x ${side.toLowerCase()} with $${a.collateralUsdc} liquidates at $${s}; odds of touching it within ${minutes} min: ${(odds * 100).toFixed(1)}%, seed ${seedBps} bps`);

// 2. create
const created = await client.send.createMarket({ name, durationSecs: minutes * 60, initialPriceBps: seedBps, depositUsdc: 100, collateralMint: mint });
const market = new web3.PublicKey(created.marketPda);
const acct = await client.fetchMarket(market);
const startTs = Number(acct.startTs.toString()), endTs = Number(acct.endTs.toString());
log("2. Create", `"${name}" market ${created.marketPda}, ${new Date(startTs * 1000).toISOString()} to ${new Date(endTs * 1000).toISOString()}, 100 test USDC liquidity`, created.signature);
save({ market: created.marketPda, name, strike, direction });

// 3. enter
const ownerAta = spl.getAssociatedTokenAddressSync(mint, kp.publicKey);
const before = (await spl.getAccount(conn, ownerAta)).amount as bigint;
// Quote on the chain's clock, a few seconds ahead for the time the transaction takes to land; a short market's
// liquidity moves fast, so allow 10% and re-quote once if the program still reports slippage.
let built: any, swapSig = "";
for (let attempt = 1; attempt <= 2 && !swapSig; attempt++) {
  built = await buildSwapTransaction({ user: kp.publicKey.toBase58(), market: created.marketPda, side: "yes", amountUsdc: 5, network: "devnet", slippageBps: 1000, nowTs: (await chainNow(conn)) + 5 });
  const t = web3.Transaction.from(Buffer.from(built.txBase64, "base64"));
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  t.recentBlockhash = blockhash; t.sign(kp);
  try {
    swapSig = await conn.sendRawTransaction(t.serialize());
    await conn.confirmTransaction({ signature: swapSig, blockhash, lastValidBlockHeight }, "confirmed");
  } catch (e: any) {
    const slipped = JSON.stringify(e?.logs ?? e?.transactionLogs ?? e?.message ?? "").includes("SlippageExceeded");
    if (!slipped || attempt === 2) throw e;
    console.log("      slippage on attempt 1, re-quoting on the chain clock");
  }
}
const yesBal = (await spl.getAccount(conn, spl.getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey))).amount as bigint;
log("3. Enter", `bought ${(Number(yesBal) / 1e6).toFixed(2)} YES for $5 (quote ${built.quote.sharesOut.toFixed(2)})`, swapSig);
save({ market: created.marketPda, name, strike, direction });

// 4. wait for the window to close and the last candles to print
const waitUntil = (endTs + 75) * 1000;
while (Date.now() < waitUntil) {
  const left = Math.ceil((waitUntil - Date.now()) / 1000);
  process.stdout.write(`\r      waiting for the window to close and candles to print: ${left}s   `);
  await new Promise((r) => setTimeout(r, Math.min(15000, waitUntil - Date.now())));
}
process.stdout.write("\n");

// 5. settle from two venues, then resolve on chain
const candles = await fetchWindowCandles(a.asset, startTs, endTs);
const decision = decideSettlement(direction, strike, candles.binance, candles.coinbase, startTs, endTs);
if (decision.outcome === "REFUSE") {
  log("4. Settle", `REFUSED: ${decision.reason}. The market is left unresolved.`);
  save({ market: created.marketPda, name, strike, direction, decision });
  process.exit(1);
}
const extremeWord = direction === "below" ? "lowest" : "highest";
log("4. Settle", `${decision.outcome}: Binance ${extremeWord} $${decision.binance.extreme} over ${decision.binance.candles} candles, Coinbase ${extremeWord} $${decision.coinbase.extreme} over ${decision.coinbase.candles} candles, strike $${s}; both venues agree`);
const resolveSig = await client.send.resolveMarket(market, decision.outcome === "YES" ? "yes" : "no");
log("5. Resolve", `market resolved ${decision.outcome} on chain by its authority`, resolveSig);

// 6. claim
try {
  const sig = await client.send.claimWinnings(market);
  const after = (await spl.getAccount(conn, ownerAta)).amount as bigint;
  log("6. Claim winnings", decision.outcome === "YES" ? `YES paid out; test USDC balance ${(Number(after - before) / 1e6).toFixed(2)} vs before the trade` : "claimed (YES lost, so this returns nothing for YES)", sig);
} catch (e: any) { log("6. Claim winnings", decision.outcome === "YES" ? `claim failed: ${(e.message || "").split("\n")[0]}` : "nothing to claim: the hedge did not pay because price never reached the strike"); }
try {
  const sig = await client.send.claimLpResiduals(market);
  log("7. Claim LP residuals", "liquidity and fees returned to the operator", sig);
} catch (e: any) { log("7. Claim LP residuals", `not claimed: ${(e.message || "").split("\n")[0]}`); }

save({ market: created.marketPda, name, strike, direction, decision });
console.log(`\nLifecycle complete: priced, entered, settled and resolved ${decision.outcome}. Receipts in server/lifecycle-devnet.json`);
