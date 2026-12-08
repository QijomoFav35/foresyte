// Finish a hedge market that hedge-lifecycle.ts created: settle from two venues, resolve on chain, claim.
//   npm run settle            uses server/lifecycle-devnet.json
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { PM_AMM_PROGRAM_ID, PM_AMM_USDC_DEVNET } from "../../src/lib/pmAmmHedge.ts";
import { settleAndClaim } from "./settle-lib.ts";

const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { AnchorProvider } = require("@anchor-lang/core");

const file = "lifecycle-devnet.json";
if (!existsSync(file)) { console.log("No lifecycle-devnet.json here; run npm run lifecycle first."); process.exit(1); }
const saved = JSON.parse(readFileSync(file, "utf8"));
const receipts: Record<string, unknown>[] = Array.isArray(saved.receipts) ? saved.receipts.filter((r: any) => !/^[4-7]\./.test(r.step)) : [];
const conn = new web3.Connection(process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com", "confirmed");
const kp = web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(homedir(), ".foresyte-devnet.json"), "utf8"))));
const mint = new web3.PublicKey(readFileSync(join(homedir(), ".foresyte-devnet-mint"), "utf8").trim());
const wallet = { publicKey: kp.publicKey, signTransaction: async (t: any) => { t.partialSign(kp); return t; }, signAllTransactions: async (ts: any[]) => ts.map((t) => { t.partialSign(kp); return t; }) };
const client = PmAmmClient.fromProvider(new AnchorProvider(conn, wallet, { commitment: "confirmed" }), new web3.PublicKey(PM_AMM_PROGRAM_ID), new web3.PublicKey(PM_AMM_USDC_DEVNET));
const market = new web3.PublicKey(saved.market);
const acct = await client.fetchMarket(market);
const startTs = Number(acct.startTs.toString()), endTs = Number(acct.endTs.toString());
if (Date.now() / 1000 < endTs + 60) { console.log(`Market ends at ${new Date(endTs * 1000).toISOString()}; run this a minute after.`); process.exit(1); }
const ex = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const log = (step: string, detail: string, sig?: string) => { receipts.push({ step, detail, signature: sig ?? null, explorer: sig ? ex(sig) : null }); console.log(`${step}\n      ${detail}${sig ? `\n      ${ex(sig)}` : ""}`); };
const asset = String(saved.name).split(" ")[0];
const strike = Number(saved.strike);
const strikeLabel = strike >= 1000 ? Math.round(strike).toString() : strike.toFixed(2);
console.log(`Settling "${saved.name}" (${saved.market})`);
await settleAndClaim({ client, conn, kp, spl, mint, market, startTs, endTs, strike, direction: saved.direction, strikeLabel, asset, before: null, log,
  save: (x) => writeFileSync(file, JSON.stringify({ ...saved, ...x, at: new Date().toISOString(), receipts }, null, 2)) });
