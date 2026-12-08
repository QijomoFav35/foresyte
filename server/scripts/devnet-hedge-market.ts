// Create a real Predict pm-AMM liquidation hedge market on Devnet, seeded at Foresyte's live liquidation odds.
//   npx tsx scripts/devnet-hedge-market.ts <your wallet> [SOL|BTC|ETH] [LONG|SHORT] [collateral] [leverage]
// It uses a throwaway Devnet keypair saved at ~/.foresyte-devnet.json. Fund it with ~1 Devnet SOL the first time.
// It makes its own 6-decimal test USDC (fUSDC), mints some to you, then creates and funds the market.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { Deadline } from "../../src/lib/http.ts";
import { fetchJupiterMarket } from "../../src/lib/jupiterPerps.ts";
import { assessPerpWickRisk, formatStrikeMarketName, type Side } from "../../src/lib/perpRisk.ts";
import { PM_AMM_PROGRAM_ID, PM_AMM_USDC_DEVNET } from "../../src/lib/pmAmmHedge.ts";

const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { AnchorProvider } = require("@anchor-lang/core");

const [userArg, assetArg = "SOL", sideArg = "LONG", collArg = "500", levArg = "15"] = process.argv.slice(2);
if (!userArg) { console.log("Usage: npx tsx scripts/devnet-hedge-market.ts <your wallet> [SOL|BTC|ETH] [LONG|SHORT] [collateral] [leverage]"); process.exit(1); }
const user = new web3.PublicKey(userArg);
const RPC = process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com";
const conn = new web3.Connection(RPC, "confirmed");

const keyPath = join(homedir(), ".foresyte-devnet.json");
let kp: any;
if (existsSync(keyPath)) kp = web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));
else { kp = web3.Keypair.generate(); writeFileSync(keyPath, JSON.stringify([...kp.secretKey]), { mode: 0o600 }); }
console.log(`Devnet operator: ${kp.publicKey.toBase58()} (key in ${keyPath}, Devnet only)`);

const bal = (await conn.getBalance(kp.publicKey)) / 1e9;
if (bal < 0.3) {
  console.log(`It has ${bal} Devnet SOL. Send it 1 Devnet SOL from Phantom (Devnet mode), then run this again.`);
  process.exit(1);
}

// 1. Our own test USDC
const mintFile = join(homedir(), ".foresyte-devnet-mint");
let mint: any;
if (existsSync(mintFile)) mint = new web3.PublicKey(readFileSync(mintFile, "utf8").trim());
else {
  mint = await spl.createMint(conn, kp, kp.publicKey, null, 6);
  writeFileSync(mintFile, mint.toBase58());
  console.log(`Created test USDC mint ${mint.toBase58()}`);
}
const opAta = await spl.getOrCreateAssociatedTokenAccount(conn, kp, mint, kp.publicKey);
const userAta = await spl.getOrCreateAssociatedTokenAccount(conn, kp, mint, user);
await spl.mintTo(conn, kp, mint, opAta.address, kp, 5_000_000_000n); // 5,000 to the operator
await spl.mintTo(conn, kp, mint, userAta.address, kp, 1_000_000_000n); // 1,000 to you
console.log(`Minted 1,000 test USDC to ${user.toBase58()}`);

// 2. Live Foresyte assessment
const side = (sideArg.toUpperCase() === "SHORT" ? "SHORT" : "LONG") as Side;
const m = await fetchJupiterMarket(assetArg.toUpperCase(), side, new Deadline(8000));
const a = assessPerpWickRisk(m, { side, collateralUsdc: Number(collArg), leverage: Number(levArg) });
const durationSecs = 72 * 3600;
const name = formatStrikeMarketName(a.asset, side, a.hedgeStrike, Math.floor(Date.now() / 1000) + durationSecs);
console.log(`Jupiter ${a.asset} $${m.price}: ${a.verdict}. 72h liquidation $${a.hedgeStrike.toFixed(2)}, touch odds ${(a.touchProbability.h72 * 100).toFixed(1)}%, seed ${a.initialPriceBps} bps`);

// 3. Create and fund the pm-AMM market
const wallet = {
  publicKey: kp.publicKey,
  signTransaction: async (tx: any) => { tx.partialSign(kp); return tx; },
  signAllTransactions: async (txs: any[]) => txs.map((tx) => { tx.partialSign(kp); return tx; }),
};
const provider = new AnchorProvider(conn, wallet, { commitment: "confirmed" });
const client = PmAmmClient.fromProvider(provider, new web3.PublicKey(PM_AMM_PROGRAM_ID), new web3.PublicKey(PM_AMM_USDC_DEVNET));
try {
  const r = await client.send.createMarket({ name, durationSecs, initialPriceBps: a.initialPriceBps, depositUsdc: 250, collateralMint: mint });
  console.log(`\nMarket created: ${r.marketPda}\n"${name}" seeded at ${(a.initialPriceBps / 100).toFixed(1)}%, 250 test USDC liquidity`);
  console.log(`https://solscan.io/tx/${r.signature}?cluster=devnet`);
  console.log(`https://solscan.io/account/${r.marketPda}?cluster=devnet`);
} catch (e: any) {
  console.log(`\nMarket creation failed: ${e?.message ?? e}`);
  if (e?.logs) console.log(e.logs.slice(-8).join("\n"));
  process.exit(1);
}
