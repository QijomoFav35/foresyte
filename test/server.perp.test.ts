// Integration tests for the perp routes: the real Express handlers, with Jupiter, Binance, Coinbase and
// Polymarket replaced by in-process fakes. Covers the verdict path, the fail-closed guard, the wallet scan,
// the watchlist, input refusals, and the refusal that runs before the x402 paywall.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { perpRoutes, perpAuditGuard } from "../server/perp.ts";
import { MINTS } from "../src/lib/jupiterPerps.ts";

const require = createRequire(new URL("../server/package.json", import.meta.url));
const express = require("express");

const realFetch = globalThis.fetch;
const state = { binanceDown: false, coinbase: 140.02, positions: [] as unknown[], webhooks: [] as string[] };

function fake(url: string): unknown | null {
  const u = new URL(url);
  if (u.host === "perps-api.jup.ag" && u.pathname === "/v1/market-stats") return { price: "140", priceHigh24H: "146", priceLow24H: "134", priceChange24H: "1", volume: "1" };
  if (u.host === "perps-api.jup.ag" && u.pathname === "/v1/pool-info") return { longBorrowRatePercent: "0.008", shortBorrowRatePercent: "0.01", openFeePercent: "0.06", longAvailableLiquidity: "5000000", shortAvailableLiquidity: "5000000" };
  if (u.host === "perps-api.jup.ag" && u.pathname === "/v1/positions") return { dataList: state.positions, count: state.positions.length };
  if (u.pathname === "/api/v3/ticker/bookTicker") return state.binanceDown ? null : { bidPrice: "139.99", askPrice: "140.01" };
  if (u.host === "api.coinbase.com") return { data: { amount: String(state.coinbase) } };
  if (u.host === "gamma-api.polymarket.com") return [];
  return null;
}

let base = "";
const feed: any[] = [];
let server: any;
before(async () => {
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith("http://127.0.0.1")) return realFetch(input, init);
    if (init?.method === "POST" && !url.includes("127.0.0.1")) { state.webhooks.push(url); return new Response("{}", { status: 200 }); }
    const body = fake(url);
    if (body === null) return new Response("unavailable", { status: 451 });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const app = express();
  app.use(express.json());
  const store = new Map<string, any>();
  const pass = (_req: any, _res: any, next: any) => next();
  perpRoutes(app, pass, { getWatch: async (id) => store.get(id) ?? null, saveWatch: async (w) => void store.set(w.id, w), publicUrl: "http://test", price: "$0.10", pushFeed: async (i) => void feed.unshift(i), readFeed: async () => feed });
  app.use("/api/perp-audit", perpAuditGuard);
  app.get("/api/perp-audit", (_req: any, res: any) => res.status(402).json({ error: "Payment required" }));
  await new Promise<void>((r) => { server = app.listen(0, "127.0.0.1", () => r()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { globalThis.fetch = realFetch; server?.close(); });

const get = async (p: string) => { const r = await realFetch(base + p); return { status: r.status, body: await r.json() as any }; };
const post = async (p: string, b: unknown) => { const r = await realFetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() as any }; };

test("perp-check: 25x long inside the daily swing is a TRAP with a top-up and hedges", async () => {
  state.binanceDown = false; state.coinbase = 140.02;
  const { status, body } = await get("/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=25");
  assert.equal(status, 200);
  assert.equal(body.verdict, "TRAP");
  assert.equal(body.oracle.guardPassed, true);
  assert.ok(body.assessment.safeTopUpUsdc > 0);
  assert.equal(body.hedges.polymarket, null);
  assert.equal(body.hedges.pmAmm.programId, "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
  assert.ok(body.hedges.pmAmm.seedPriceBps >= 500 && body.hedges.pmAmm.seedPriceBps <= 9500);
});

test("perp-check: 2x long clears the swing and is ALLOW", async () => {
  const { body } = await get("/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=2");
  assert.equal(body.verdict, "ALLOW");
});

test("perp-check fails closed to TRAP when every Binance host refuses", async () => {
  state.binanceDown = true;
  const { status, body } = await get("/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=2");
  state.binanceDown = false;
  assert.equal(status, 200);
  assert.equal(body.verdict, "TRAP");
  assert.equal(body.oracle.guardPassed, false);
  assert.match(body.assessment.reasons[0], /Fail-closed price guard/);
});

test("perp-check fails closed when Coinbase and Binance disagree by more than 1%", async () => {
  state.coinbase = 143;
  const { body } = await get("/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=2");
  state.coinbase = 140.02;
  assert.equal(body.verdict, "TRAP");
  assert.match(body.oracle.reason, /disagree/);
});

test("bad perp inputs are refused with 400", async () => {
  for (const q of ["asset=DOGE", "asset=SOL&side=UP", "asset=SOL&leverage=500", "asset=SOL&collateral=-5"]) {
    const { status } = await get("/api/perp-check?" + q);
    assert.equal(status, 400, q);
  }
});

test("perp-audit refuses bad input before the paywall, so nobody pays for a request that can't run", async () => {
  assert.equal((await get("/api/perp-audit?asset=DOGE")).status, 400);
  assert.equal((await get("/api/perp-audit?asset=SOL&side=LONG&collateral=500&leverage=15")).status, 402);
});

test("wallet scan reads Jupiter positions and flags the one near liquidation", async () => {
  state.positions = [
    { marketMint: MINTS.SOL, side: "long", size: "12500.00", sizeUsdDelta: "12500000000", collateral: "500.00", collateralUsd: "500000000", leverage: "25.00", entryPrice: "140", liquidationPrice: "135" },
    { marketMint: MINTS.SOL, side: "long", size: "1000.00", sizeUsdDelta: "1000000000", collateral: "500.00", collateralUsd: "500000000", leverage: "2.00", entryPrice: "140", liquidationPrice: "70" },
    { side: "long" },
  ];
  const { status, body } = await get("/api/perp-wallet/9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM");
  assert.equal(status, 200);
  assert.equal(body.count, 2);
  assert.equal(body.alerts, 1);
  assert.equal(body.rows[0].alert, true);
  assert.equal(body.rows[1].alert, false);
  assert.equal(body.rows[0].position.sizeUsd, 12500);
  assert.equal((await get("/api/perp-wallet/not-a-wallet")).status, 400);
});

test("watchlist: arm, check returns ALERT, webhook fires; private webhooks are refused", async () => {
  state.webhooks = [];
  const armed = await post("/api/watch", { wallet: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", minBufferPct: 8, webhookUrl: "https://hooks.example.com/foresyte" });
  assert.equal(armed.status, 201);
  const check = await get(`/api/watch/${armed.body.id}/check`);
  assert.equal(check.body.status, "ALERT");
  assert.equal(check.body.alerts.length, 1);
  const fix = check.body.alerts[0].fix;
  assert.ok(fix.topUpUsdc >= 0);
  assert.equal(fix.splGuard.path, "/api/perp-guard-tx");
  assert.equal(fix.splGuard.body.owner, "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM");
  assert.ok(fix.splGuard.body.capUsdc >= 10);
  assert.ok(fix.pmAmmFullCoverUsdc > 0 && fix.pmAmmFullCoverUsdc < 500);
  assert.match(check.body.webhook, /^delivered/);
  assert.deepEqual(state.webhooks, ["https://hooks.example.com/foresyte"]);
  for (const hook of ["https://127.0.0.1/x", "http://hooks.example.com/x", "https://192.168.1.2/x", "https://metadata.internal/x"]) {
    assert.equal((await post("/api/watch", { wallet: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", webhookUrl: hook })).status, 400, hook);
  }
  assert.equal((await get("/api/watch/w_nope/check")).status, 404);
});

test("pm-AMM quote endpoint prices a seeded hedge and refuses out-of-range seeds", async () => {
  const ok = await post("/api/pm-amm/quote", { initialPriceBps: 3000, amountUsdc: 25 });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.sharesOut > 25 && ok.body.feeUsdc === 0.5);
  assert.equal((await post("/api/pm-amm/quote", { initialPriceBps: 50, amountUsdc: 25 })).status, 400);
});

test("every perp check lands in the live feed, labeled by source", async () => {
  feed.length = 0;
  await get("/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=25");
  await new Promise((r) => setTimeout(r, 20));
  const { body } = await get("/api/feed");
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].source, "visitor");
  assert.equal(body.items[0].verdict, "TRAP");
  assert.equal(body.items[0].asset, "SOL");
  assert.ok(body.items[0].distance72hPct >= 0 && body.items[0].range24hPct > 0);
});
