// Perps routes (built for the Solana Perps & Prediction Markets hackathon). The Polymarket routes in index.ts are unchanged.
//   GET  /api/perp-check            free: live Jupiter Perps trap check + Polymarket CLOB hedge + Predict pm-AMM hedge quote
//   GET  /api/perp-wallet/:address  free: scan a wallet's open Jupiter Perps positions
//   POST /api/perp-guard-tx         free: unsigned SPL ApproveChecked + Revoke transactions
//   POST /api/pm-amm/quote          free: pm-AMM curve quote for a seeded hedge market
//   GET  /api/pm-amm/markets        free: open pm-AMM markets on Devnet (2.5 s timeout)
//   POST /api/pm-amm/build-swap     free: unsigned pm-AMM swap (YES/NO ATAs created idempotently)
//   POST /api/watch, GET /api/watch/:id/check   free: agent watchlist with optional webhook
//   GET  /api/perp-audit            paid over x402: the same firewall as one agent-ready verdict

import { randomBytes } from "node:crypto";
import type express from "express";
import { runPerpCheck, scanWallet } from "../src/lib/perpCheck.ts";
import { buildSplGuardTransactions, latestBlockhash } from "../src/lib/splGuard.ts";
import { web3 } from "../src/lib/solanaDeps.ts";
import { existsSync, readFileSync } from "node:fs";
import { buildSwapTransaction, fetchFeaturedMarkets, fullCoverHedge, listOpenMarkets, PM_AMM_PROGRAM_ID, quoteProposedHedge } from "../src/lib/pmAmmHedge.ts";
import { barrierTouchProbability, computeParkinsonVol, type Side } from "../src/lib/perpRisk.ts";
import type { FeedItem, Watch } from "./store.ts";
import type { PerpCheck } from "../src/lib/perpCheck.ts";

type Mw = express.RequestHandler;

// Foresyte's Devnet test USDC (made by scripts/devnet-hedge-market.ts). Anyone with Devnet SOL can sign a real guard with it.
const DEVNET_TEST_USDC = process.env.FORESYTE_DEVNET_MINT || "8z1enUvUAB9snQPbJYDMyWitcotdyCnyFQ2Y5j5c3nMV";

class BadInput extends Error {}

export function parsePerpQuery(q: Record<string, unknown>) {
  const asset = String(q.asset ?? "SOL").toUpperCase();
  const sideRaw = String(q.side ?? "LONG").toUpperCase();
  const side = (sideRaw === "SHORT" ? "SHORT" : sideRaw === "LONG" ? "LONG" : null) as Side | null;
  const collateralUsdc = Number(q.collateral ?? q.collateralUsdc ?? 100);
  const leverage = Number(q.leverage ?? 10);
  if (!["SOL", "BTC", "ETH"].includes(asset)) throw new BadInput("asset must be SOL, BTC or ETH (the Jupiter Perps markets).");
  if (!side) throw new BadInput("side must be LONG or SHORT.");
  if (!(collateralUsdc > 0 && collateralUsdc <= 1_000_000)) throw new BadInput("collateral must be between 0 and 1,000,000 USDC.");
  if (!(leverage >= 1.1 && leverage <= 100)) throw new BadInput("leverage must be between 1.1 and 100.");
  return { asset, side, collateralUsdc, leverage };
}

const SOL_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function fail(res: express.Response, e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof BadInput || /must be|not a Solana|not one of|different wallet|Cap must/.test(msg)) return res.status(400).json({ error: msg });
  console.error("[perp]", msg);
  return res.status(502).json({ error: `Live data did not answer in time: ${msg}` });
}

// Webhooks go only to public https hosts
function safeWebhook(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  let u: URL;
  try { u = new URL(url); } catch { throw new BadInput("webhookUrl is not a URL."); }
  if (u.protocol !== "https:") throw new BadInput("webhookUrl must be https.");
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(u.hostname) || u.hostname.endsWith(".internal")) throw new BadInput("webhookUrl must be a public host.");
  return u.toString();
}

// Each alert carries what an agent can do next: the top-up, the SPL guard request to sign, and the cost of a
// pm-AMM hedge that would repay the collateral if the position is liquidated.
export function withFixes<T extends { safeTopUpUsdc: number; position: { collateralUsd: number }; distanceAfter72hPct: number; range24hPct: number }>(rows: T[], wallet: string) {
  return rows.map((r) => {
    const cap = Math.max(10, Math.ceil(r.safeTopUpUsdc));
    // Same model as the perp check: Parkinson daily vol from today's swing, then 72h barrier-touch odds
    // for the position's real distance to liquidation after 72h of borrow, clamped to the pm-AMM seed range.
    const vol = computeParkinsonVol(1 + r.range24hPct, 1);
    const touch = barrierTouchProbability(1, Math.max(1e-6, 1 - r.distanceAfter72hPct), vol, 72);
    const odds = Math.round(Math.min(9500, Math.max(500, touch * 10_000)));
    let fullCoverUsdc: number | null = null;
    try { const f = fullCoverHedge(odds, r.position.collateralUsd); fullCoverUsdc = f.reachable ? Math.round(f.costUsdc * 100) / 100 : null; } catch {}
    return {
      ...r,
      fix: {
        topUpUsdc: Math.ceil(r.safeTopUpUsdc),
        splGuard: { method: "POST", path: "/api/perp-guard-tx", body: { owner: wallet, delegate: "<your keeper or agent wallet>", capUsdc: cap } },
        pmAmmFullCoverUsdc: fullCoverUsdc,
        pmAmmSeedBpsUsed: odds,
      },
    };
  });
}

// Background checker: every WATCH_INTERVAL_MIN minutes, scan each armed wallet and POST to its webhook when it
// goes to ALERT (and again every 30 minutes while it stays there). Agents get pinged without polling.
async function postWebhook(url: string, payload: unknown): Promise<string> {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(3000), redirect: "error" })
    .then((r) => `delivered ${r.status}`).catch((e) => `failed: ${e.message}`);
}

export function startWatchLoop(deps: { listWatches: () => Promise<Watch[]>; saveWatch: (w: Watch) => Promise<void> }) {
  const everyMin = Number(process.env.WATCH_INTERVAL_MIN || "5");
  if (!(everyMin > 0)) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const watches = (await deps.listWatches()).filter((w) => w.webhookUrl).slice(0, 50);
      for (const w of watches) {
        try {
          const scan = await scanWallet(w.wallet, w.minBufferPct);
          const status = scan.alerts > 0 ? "ALERT" : "OK";
          const last = w.lastAlertAt ? Date.parse(w.lastAlertAt) : 0;
          const due = status === "ALERT" && (w.lastStatus !== "ALERT" || Date.now() - last > 30 * 60_000);
          let webhook = w.lastWebhook ?? null;
          if (due) webhook = await postWebhook(w.webhookUrl!, { status, watchId: w.id, wallet: w.wallet, minBufferPct: w.minBufferPct, positions: scan.count, alerts: withFixes(scan.rows.filter((r) => r.alert), w.wallet), checkedAt: scan.checkedAt, source: "foresyte-watch-loop" });
          await deps.saveWatch({ ...w, lastStatus: status, lastCheckedAt: scan.checkedAt, ...(due ? { lastAlertAt: scan.checkedAt, lastWebhook: webhook } : {}) });
          if (due) console.log(`[watch] ${w.id} ALERT -> ${webhook}`);
        } catch (e) { console.error(`[watch] ${w.id}`, e instanceof Error ? e.message : e); }
      }
    } finally { running = false; }
  };
  setInterval(() => void tick(), everyMin * 60_000).unref();
  console.log(`[watch] background checker every ${everyMin} min`);
}

export function feedItem(c: PerpCheck, source: FeedItem["source"]): FeedItem {
  const a = c.assessment;
  return { at: c.checkedAt, source, asset: a.asset, side: a.side, leverage: a.leverage, collateralUsdc: a.collateralUsdc, verdict: c.verdict, headline: c.headline, price: a.entryPrice, distance72hPct: a.distanceToLiqPct.h72, range24hPct: a.range24hPct, guardPassed: c.oracle.guardPassed };
}

// Self-check: every SELF_CHECK_MIN minutes the server checks three common trades with live data, so the feed
// always shows current verdicts. Labeled "self-check" everywhere it appears.
export const SELF_CHECKS = [
  { asset: "SOL", side: "LONG" as const, collateralUsdc: 500, leverage: 25 },
  { asset: "BTC", side: "SHORT" as const, collateralUsdc: 1000, leverage: 20 },
  { asset: "ETH", side: "LONG" as const, collateralUsdc: 250, leverage: 5 },
];
export function startSelfCheck(push: (i: FeedItem) => Promise<void>) {
  const everyMin = Number(process.env.SELF_CHECK_MIN || "10");
  if (!(everyMin > 0)) return;
  const tick = async () => {
    for (const t of SELF_CHECKS) {
      try { await push(feedItem(await runPerpCheck(t), "self-check")); }
      catch (e) { console.error("[self-check]", t.asset, e instanceof Error ? e.message : e); }
    }
  };
  setTimeout(() => void tick(), 5000).unref();
  setInterval(() => void tick(), everyMin * 60_000).unref();
}

export function perpRoutes(app: express.Express, freeLimit: Mw, deps: { getWatch: (id: string) => Promise<Watch | null>; saveWatch: (w: Watch) => Promise<void>; publicUrl: string; price: string; pushFeed?: (i: FeedItem) => Promise<void>; readFeed?: () => Promise<FeedItem[]> }) {
  app.get("/api/perp-check", freeLimit, async (req, res) => {
    try {
      const c = await runPerpCheck(parsePerpQuery(req.query));
      void deps.pushFeed?.(feedItem(c, "visitor")).catch(() => {});
      res.json(c);
    } catch (e) { fail(res, e); }
  });

  app.get("/api/feed", async (_req, res) => {
    res.json({ items: deps.readFeed ? await deps.readFeed().catch(() => []) : [] });
  });

  app.get("/api/perp-wallet/:address", freeLimit, async (req, res) => {
    const wallet = String(req.params.address);
    if (!SOL_ADDR.test(wallet)) return res.status(400).json({ error: "That is not a Solana wallet address." });
    try { res.json(await scanWallet(wallet, Number(req.query.minBufferPct ?? 8))); } catch (e) { fail(res, e); }
  });

  app.post("/api/perp-guard-tx", freeLimit, async (req, res) => {
    try {
      const b = req.body ?? {};
      const network = b.network === "devnet" ? "devnet" : "mainnet";
      // Inspect mode: no wallet needed. Fresh random addresses stand in for owner and delegate.
      if (b.inspect === true) {
        if (!SOL_ADDR.test(String(b.owner ?? ""))) b.owner = web3.Keypair.generate().publicKey.toBase58();
        if (!SOL_ADDR.test(String(b.delegate ?? ""))) b.delegate = web3.Keypair.generate().publicKey.toBase58();
      }
      if (!SOL_ADDR.test(String(b.owner ?? ""))) throw new BadInput("owner must be a Solana wallet address.");
      if (!SOL_ADDR.test(String(b.delegate ?? ""))) throw new BadInput("delegate must be a Solana wallet address (your keeper or agent wallet).");
      const recentBlockhash = await latestBlockhash(network);
      const mint = network === "devnet" ? DEVNET_TEST_USDC : undefined;
      res.json(buildSplGuardTransactions({ owner: b.owner, delegate: b.delegate, capUsdc: Number(b.capUsdc), network, recentBlockhash, mint }));
    } catch (e) { fail(res, e); }
  });

  // On-chain receipts written by scripts/prove-devnet.ts (Devnet transactions, no keys)
  app.get("/api/proof-devnet", (_req, res) => {
    const f = new URL("./proof-devnet.json", import.meta.url).pathname;
    if (!existsSync(f)) return res.json({ receipts: [], note: "Run: cd server && npm run prove" });
    try { res.json(JSON.parse(readFileSync(f, "utf8"))); } catch { res.json({ receipts: [] }); }
  });

  // The full hedge lifecycle written by scripts/hedge-lifecycle.ts / settle-market.ts (Devnet, no keys)
  app.get("/api/lifecycle-devnet", (_req, res) => {
    const f = new URL("./lifecycle-devnet.json", import.meta.url).pathname;
    if (!existsSync(f)) return res.json({ receipts: [], note: "Run: cd server && npm run lifecycle" });
    try { res.json(JSON.parse(readFileSync(f, "utf8"))); } catch { res.json({ receipts: [] }); }
  });

  app.post("/api/pm-amm/quote", freeLimit, (req, res) => {
    try {
      const bps = Number(req.body?.initialPriceBps);
      const amt = Number(req.body?.amountUsdc ?? 25);
      if (!(bps >= 100 && bps <= 9900)) throw new BadInput("initialPriceBps must be between 100 and 9900.");
      if (!(amt > 0 && amt <= 10_000)) throw new BadInput("amountUsdc must be between 0 and 10,000.");
      res.json({ programId: PM_AMM_PROGRAM_ID, ...quoteProposedHedge(bps, amt, Number(req.body?.depositUsdc ?? 250)) });
    } catch (e) { fail(res, e); }
  });

  app.get("/api/pm-amm/markets", freeLimit, async (_req, res) => {
    try {
      const [featured, rest] = await Promise.all([fetchFeaturedMarkets("devnet").catch(() => []), listOpenMarkets("devnet").catch(() => [])]);
      const seen = new Set(featured.map((x) => x.pubkey));
      res.json({ programId: PM_AMM_PROGRAM_ID, network: "devnet", markets: [...featured, ...rest.filter((x) => !seen.has(x.pubkey))].slice(0, 200) });
    }
    catch (e) { res.json({ programId: PM_AMM_PROGRAM_ID, network: "devnet", markets: [], note: e instanceof Error ? e.message : "unavailable" }); }
  });

  app.post("/api/pm-amm/build-swap", freeLimit, async (req, res) => {
    try {
      const b = req.body ?? {};
      if (!SOL_ADDR.test(String(b.user ?? ""))) throw new BadInput("user must be a Solana wallet address.");
      if (!SOL_ADDR.test(String(b.market ?? ""))) throw new BadInput("market must be a pm-AMM market address.");
      const amountUsdc = Number(b.amountUsdc);
      if (!(amountUsdc > 0 && amountUsdc <= 10_000)) throw new BadInput("amountUsdc must be between 0 and 10,000.");
      res.json(await buildSwapTransaction({ user: b.user, market: b.market, side: b.side === "no" ? "no" : "yes", amountUsdc, network: b.network === "mainnet" ? "mainnet" : "devnet" }));
    } catch (e) { fail(res, e); }
  });

  app.post("/api/watch", freeLimit, async (req, res) => {
    try {
      const b = req.body ?? {};
      if (!SOL_ADDR.test(String(b.wallet ?? ""))) throw new BadInput("wallet must be a Solana wallet address.");
      const minBufferPct = Number(b.minBufferPct ?? 8);
      if (!(minBufferPct > 0 && minBufferPct <= 50)) throw new BadInput("minBufferPct must be between 0 and 50.");
      const w: Watch = { id: "w_" + randomBytes(9).toString("base64url"), wallet: b.wallet, minBufferPct, webhookUrl: safeWebhook(b.webhookUrl), createdAt: new Date().toISOString() };
      await deps.saveWatch(w);
      res.status(201).json({ ...w, checkUrl: `${deps.publicUrl}/api/watch/${w.id}/check`, note: w.webhookUrl ? `Foresyte checks this wallet every ${process.env.WATCH_INTERVAL_MIN || "5"} minutes and POSTs to webhookUrl on ALERT. You can also poll checkUrl.` : "Poll checkUrl from your agent or cron, or add a webhookUrl and Foresyte pings it on ALERT." });
    } catch (e) { fail(res, e); }
  });

  app.get("/api/watch/:id/check", freeLimit, async (req, res) => {
    const w = await deps.getWatch(String(req.params.id));
    if (!w) return res.status(404).json({ error: "Unknown or expired watch id." });
    try {
      const scan = await scanWallet(w.wallet, w.minBufferPct);
      const status = scan.alerts > 0 ? "ALERT" : "OK";
      const payload = { status, watchId: w.id, wallet: w.wallet, minBufferPct: w.minBufferPct, positions: scan.count, alerts: withFixes(scan.rows.filter((r) => r.alert), w.wallet), checkedAt: scan.checkedAt };
      let webhook: string | null = null;
      if (status === "ALERT" && w.webhookUrl) {
        webhook = await fetch(w.webhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(3000), redirect: "error" })
          .then((r) => `delivered ${r.status}`).catch((e) => `failed: ${e.message}`);
      }
      await deps.saveWatch({ ...w, lastStatus: status, lastCheckedAt: scan.checkedAt }).catch(() => {});
      res.json({ ...payload, webhook });
    } catch (e) { fail(res, e); }
  });
}

// Runs before the x402 paywall so nobody pays for a request that can't run.
export const perpAuditGuard: Mw = (req, res, next) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET" });
  if (req.path !== "/") return res.status(404).json({ error: "Not found" });
  try { (req as any).perpInput = parsePerpQuery(req.query); } catch (e) { return fail(res, e); }
  next();
};

export async function perpAuditHandler(
  req: express.Request,
  res: express.Response,
  recordPaid: (e: { at: string; market: string; verdict: string; txHash: string | null; payer: string | null; network: string | null }) => Promise<void>,
  decodeSettlement: (h: unknown) => { transaction?: string; payer?: string; network?: string } | null,
  pushFeed?: (i: FeedItem) => Promise<void>,
) {
  if (!req.header("payment-signature") && !req.header("x-payment")) return res.status(402).json({ error: "Payment required" });
  try {
    const input = (req as any).perpInput;
    const check = await runPerpCheck(input);
    const a = check.assessment;
    const decision = check.verdict;
    res.on("finish", () => {
      if (res.statusCode >= 400) return;
      const s = decodeSettlement(res.getHeader("payment-response") ?? res.getHeader("x-payment-response"));
      void pushFeed?.(feedItem(check, "paid")).catch(() => {});
      void recordPaid({ at: new Date().toISOString(), market: `Jupiter Perps ${input.asset} ${input.side} ${input.leverage}x $${input.collateralUsdc}`, verdict: decision, txHash: s?.transaction ?? null, payer: s?.payer ?? null, network: s?.network ?? null }).catch(() => {});
    });
    res.json({
      decision,
      allowTrade: decision === "ALLOW",
      ladder: [0, 24, 72].map((h) => ({
        hours: h,
        liqPrice: h === 0 ? a.liqPrice.now : h === 24 ? a.liqPrice.h24 : a.liqPrice.h72,
        distancePct: (h === 0 ? a.distanceToLiqPct.now : h === 24 ? a.distanceToLiqPct.h24 : a.distanceToLiqPct.h72) * 100,
        touchProbability: h === 0 ? null : h === 24 ? a.touchProbability.h24 : a.touchProbability.h72,
      })),
      fixes: { safeTopUpUsdc: a.safeTopUpUsdc, safeLeverageCap: a.safeLeverageCap, allInBreakEven24h: a.allInBreakEven24h },
      splGuard: { endpoint: "/api/perp-guard-tx", suggestedCapUsdc: Math.ceil(a.safeTopUpUsdc) },
      ...check,
    });
  } catch (e) { fail(res, e); }
}
