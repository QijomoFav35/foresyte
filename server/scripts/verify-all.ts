// Verify it yourself, one command:  cd server && npx tsx scripts/verify-all.ts [https://foresyte.onrender.com]
// 1. live Jupiter Perps read (Solana Mainnet)   2. live Binance + Coinbase price guard
// 3. real SPL ApproveChecked / Revoke wire bytes  4. Predict pm-AMM quote (+ live Devnet markets)
// 5. HTTP 402 x402 challenge on /api/perp-audit of the deployed server

import { Deadline } from "../../src/lib/http.ts";
import { fetchJupiterMarket } from "../../src/lib/jupiterPerps.ts";
import { fetchOracle } from "../../src/lib/oracle.ts";
import { assessPerpWickRisk } from "../../src/lib/perpRisk.ts";
import { buildSplGuardTransactions, decodeApproveCheckedData, latestBlockhash } from "../../src/lib/splGuard.ts";
import { listOpenMarkets, quoteProposedHedge } from "../../src/lib/pmAmmHedge.ts";

const BASE = (process.argv[2] || "https://foresyte.onrender.com").replace(/\/+$/, "");
let failures = 0;
const ok = (name: string, detail: string) => console.log(`PASS  ${name}\n      ${detail}`);
const bad = (name: string, e: unknown) => { failures++; console.log(`FAIL  ${name}\n      ${e instanceof Error ? e.message : String(e)}`); };

async function step(name: string, fn: () => Promise<string>) {
  try { ok(name, await fn()); } catch (e) { bad(name, e); }
}

let rangeBps = 5940;

await step("1. Jupiter Perps live (Solana Mainnet)", async () => {
  const m = await fetchJupiterMarket("SOL", "LONG", new Deadline(8000));
  const a = assessPerpWickRisk(m, { side: "LONG", collateralUsdc: 500, leverage: 15 });
  rangeBps = a.initialPriceBps;
  return `SOL $${m.price} | 24h ${m.low24h}-${m.high24h} | open fee ${m.openFeePct}% | borrow ${m.borrowRatePctPerHour}%/h -> 15x long $500: ${a.verdict}, liq ${a.liqPrice.now.toFixed(2)} -> ${a.liqPrice.h72.toFixed(2)} (72h)`;
});

await step("2. Dual-venue price guard (Binance + Coinbase)", async () => {
  const m = await fetchJupiterMarket("SOL", "LONG", new Deadline(8000));
  const o = await fetchOracle("SOL", m.price, new Deadline(8000));
  if (!o.guardPassed) throw new Error(`guard failed closed: ${o.reason}`);
  return `mid ${o.mid?.toFixed(3)} | conf ${o.confBps?.toFixed(1)} bps | vs Jupiter ${o.vsJupiterBps?.toFixed(1)} bps | ${o.reason}`;
});

await step("3. SPL ApproveChecked + Revoke wire bytes", async () => {
  const hash = await latestBlockhash("mainnet").catch(() => "11111111111111111111111111111111");
  const g = buildSplGuardTransactions({ owner: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", delegate: "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph", capUsdc: 50, recentBlockhash: hash });
  const d = decodeApproveCheckedData(Buffer.from(g.approve.dataHex, "hex"));
  return `ApproveChecked opcode ${d.opcode}, ${d.amountRaw} raw (${d.decimals} dp), ${g.approve.wireSizeBytes}/1232 bytes | Revoke opcode ${g.revoke.opcode}, ${g.revoke.wireSizeBytes}/1232 bytes | blockhash ${hash.slice(0, 8)}…`;
});

await step("4. Predict pm-AMM quote (GV1FM…N16y)", async () => {
  const q = quoteProposedHedge(rangeBps, 25);
  const live = await listOpenMarkets("devnet").then((m) => `${m.length} open Devnet markets`).catch((e) => `Devnet markets: ${e.message}`);
  return `seed ${rangeBps} bps, $25 -> ${q.sharesOut.toFixed(2)} YES, ${q.payoutMultiple.toFixed(2)}x, fee $${q.feeUsdc} | ${live}`;
});

await step(`5. x402 challenge on ${BASE}/api/perp-audit`, async () => {
  const r = await fetch(`${BASE}/api/perp-audit?asset=SOL&side=LONG&collateral=500&leverage=15`, { signal: AbortSignal.timeout(15000) });
  if (r.status !== 402) throw new Error(`expected 402, got ${r.status}`);
  const h = r.headers.get("payment-required");
  const c = h ? JSON.parse(Buffer.from(h, "base64").toString("utf8")) : null;
  const acc = c?.accepts?.[0];
  return `402 Payment Required | ${acc?.network ?? "?"} | amount ${acc?.amount ?? acc?.maxAmountRequired ?? "?"} | payTo ${acc?.payTo ?? "?"}`;
});

console.log(failures ? `\n${failures} step(s) failed` : "\nAll 5 checks passed");
process.exit(failures ? 1 : 0);
