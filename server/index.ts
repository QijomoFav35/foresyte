// Foresyte web service.
//   Free:  GET  /api/check       the trap_check verdict for any Polymarket link (the page's live box uses it)
//          POST /api/code        turn a link into a request code + a prompt to paste into PayBox
//          GET  /api/code/:code  what a code asks for, and its pay URL
//          GET  /api/proof       every paid scan with its transaction on Solana or Base
//   Paid:  GET  /api/deep-scan   the full deep scan, $0.10 USDC on Solana or Base over x402
// x402 v2 with @x402/express, exact scheme, USDC on Solana (setup per solana.com x402 docs), PayAI facilitator.
// The server never holds keys or funds.

import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { facilitator } from "@payai/facilitator";
import { BASE, CHAIN_NAME, FACILITATOR_URL, PAY_TO_BASE, PAY_TO_SOLANA, PORT, PUBLIC_URL, SCAN_PRICE, SOLANA, explorerFor } from "./config.ts";
import { STORE_KIND, getRequest, getWatch, listWatches, paidScans, pushFeed, readFeed, recordPaid, saveRequest, saveWatch } from "./store.ts";
import { perpRoutes, perpAuditGuard, perpAuditHandler, startSelfCheck, startWatchLoop } from "./perp.ts";
import { UserError, fullScan, parseRequest, quickCheck } from "./scan.ts";
import { agentPrompt, normalizeCode, type ScanRequest } from "../src/lib/codes.ts";
import { landingPage } from "./page.ts";
import { brandKitPage } from "./brand.ts";

const app = express();
app.set("trust proxy", true); // correct https:// URLs behind Render's proxy
app.disable("x-powered-by");

// Security headers (OWASP Secure Headers). The page uses inline script and style, Google Fonts, and calls only this server.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://api.mainnet-beta.solana.com https://api.devnet.solana.com",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");
app.use((_req, res, next) => {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  next();
});
app.set("case sensitive routing", true); // /API/DEEP-SCAN can't slip past the paywall
app.set("strict routing", true); // /api/deep-scan/ can't slip past the paywall
app.use(express.json({ limit: "20kb" }));

// Let the page and any browser-based agent call the free API.
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type, payment-signature, x-payment");
  res.setHeader("Access-Control-Expose-Headers", "payment-required, payment-response, x-payment-response");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// The hero picture and any other static files. Cached for a week.
app.use(express.static(new URL("./public", import.meta.url).pathname, { maxAge: "7d", index: false }));

// Free routes are rate limited per visitor so nobody can hammer Polymarket through us
const hits = new Map<string, { n: number; reset: number }>();
const FREE_PER_MIN = Number(process.env.FREE_CHECKS_PER_MIN || "20");
function freeLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = req.ip || "unknown";
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now > h.reset) hits.set(ip, { n: 1, reset: now + 60_000 });
  else if (++h.n > FREE_PER_MIN) {
    res.setHeader("Retry-After", String(Math.ceil((h.reset - now) / 1000)));
    return res.status(429).json({ error: "Too many checks in a minute, wait a few seconds and try again" });
  }
  if (hits.size > 20_000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
  next();
}

const wantsHtml = (req: express.Request) => req.query.format !== "json" && req.accepts(["json", "html"]) === "html";

function payUrl(r: ScanRequest | { code: string }): string {
  if ("code" in r) return `${PUBLIC_URL}/api/deep-scan?code=${r.code}`;
  const q = new URLSearchParams({ market: r.market, stake: String(r.stakeUsdc) });
  if (r.outcome) q.set("outcome", r.outcome);
  return `${PUBLIC_URL}/api/deep-scan?${q}`;
}

function sendError(res: express.Response, error: unknown) {
  if (error instanceof UserError) return res.status(error.status).json({ error: error.message, options: error.options ?? undefined });
  console.error(error);
  return res.status(502).json({ error: "Polymarket didn't answer in time. Try again in a moment." });
}

// ───────────────────────── Free routes ─────────────────────────

const manifest = () => ({
  name: "Foresyte",
  tagline: "Know if a trade is a trap before you place it: Jupiter Perps on Solana and Polymarket, with SPL margin guards, Predict pm-AMM hedges and agent alerts.",
  network: CHAIN_NAME,
  endpoints: {
    check: { method: "GET", url: `${PUBLIC_URL}/api/check?market=<polymarket link>&outcome=<Yes|No|...>&stake=<usd>`, price: "free" },
    code: { method: "POST", url: `${PUBLIC_URL}/api/code`, body: { market: "<link>", outcome: "<optional>", stake: 50 }, price: "free" },
    deepScan: { method: "GET", url: `${PUBLIC_URL}/api/deep-scan?code=<FSY-XXXXXX>  or  ?market=<link>&outcome=&stake=`, price: SCAN_PRICE, payment: "x402" },
    proof: { method: "GET", url: `${PUBLIC_URL}/api/proof`, price: "free" },
    perpCheck: { method: "GET", url: `${PUBLIC_URL}/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=15`, price: "free" },
    perpWallet: { method: "GET", url: `${PUBLIC_URL}/api/perp-wallet/<solana wallet>`, price: "free" },
    perpGuardTx: { method: "POST", url: `${PUBLIC_URL}/api/perp-guard-tx`, body: { owner: "<wallet>", delegate: "<keeper wallet>", capUsdc: 50 }, price: "free" },
    pmAmmQuote: { method: "POST", url: `${PUBLIC_URL}/api/pm-amm/quote`, body: { initialPriceBps: 3000, amountUsdc: 25 }, price: "free" },
    pmAmmBuildSwap: { method: "POST", url: `${PUBLIC_URL}/api/pm-amm/build-swap`, body: { user: "<wallet>", market: "<pm-AMM market>", side: "yes", amountUsdc: 5 }, price: "free" },
    watch: { method: "POST", url: `${PUBLIC_URL}/api/watch`, body: { wallet: "<solana wallet>", minBufferPct: 8, webhookUrl: "<optional https url>" }, price: "free" },
    watchCheck: { method: "GET", url: `${PUBLIC_URL}/api/watch/<id>/check`, price: "free" },
    perpAudit: { method: "GET", url: `${PUBLIC_URL}/api/perp-audit?asset=SOL&side=LONG&collateral=500&leverage=15`, price: SCAN_PRICE, payment: "x402" },
    pmAmmMarkets: { method: "GET", url: `${PUBLIC_URL}/api/pm-amm/markets`, price: "free" },
    feed: { method: "GET", url: `${PUBLIC_URL}/api/feed`, price: "free" },
    proofDevnet: { method: "GET", url: `${PUBLIC_URL}/api/proof-devnet`, price: "free" },
    lifecycleDevnet: { method: "GET", url: `${PUBLIC_URL}/api/lifecycle-devnet`, price: "free" },
  },
  agentInstructions:
    "Solana perps: call /api/perp-check (asset SOL|BTC|ETH, side LONG|SHORT, collateral, leverage) for a free ALLOW / CAUTION / TRAP verdict with the liquidation price now, after 24h and after 72h of borrow, today's swing, the safe top-up and leverage cap, and Polymarket and Predict pm-AMM hedges. Call /api/perp-wallet/<solana wallet> to scan open Jupiter Perps positions. POST /api/perp-guard-tx returns unsigned SPL ApproveChecked + Revoke transactions for the user's wallet to sign. GET /api/pm-amm/markets lists open pm-AMM markets; POST /api/pm-amm/build-swap returns an unsigned hedge swap. POST /api/watch arms a wallet alert with an optional https webhook. Bots that want one paid verdict call /api/perp-audit over x402 ($0.10 USDC on Solana) and read 'decision'. Polymarket: /api/check for a free verdict, /api/deep-scan over x402 for the full audit; show the 'report' field exactly as written. Foresyte never holds keys or funds; every transaction is unsigned.",
});

app.get("/", (req, res) => {
  if (wantsHtml(req)) return res.type("html").send(landingPage({ publicUrl: PUBLIC_URL, price: SCAN_PRICE, chain: CHAIN_NAME }));
  res.json(manifest());
});

app.get("/brand-kit", (_req, res) => res.type("html").send(brandKitPage()));

app.get("/health", (_req, res) => res.json({ ok: true, network: CHAIN_NAME }));

app.get("/api/check", freeLimit, async (req, res) => {
  try {
    res.json(await quickCheck(parseRequest(req.query)));
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/code", freeLimit, async (req, res) => {
  try {
    const request = parseRequest(req.body ?? {});
    const preview = await quickCheck(request); // also proves the link works before anyone pays
    const code = await saveRequest({ ...request, market: preview.market.link, outcome: preview.outcome });
    res.status(201).json({
      code,
      prompt: agentPrompt(code),
      prompts: { Solana: agentPrompt(code, "Solana"), ...(PAY_TO_BASE ? { Base: agentPrompt(code, "Base") } : {}) },
      price: SCAN_PRICE,
      payUrl: payUrl({ code }),
      preview,
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/code/:code", async (req, res) => {
  const code = normalizeCode(String(req.params.code));
  const request = code ? await getRequest(code) : null;
  if (!code || !request) return res.status(404).json({ error: "Unknown or expired code. Make a new one on the Foresyte page." });
  res.json({ code, request, price: SCAN_PRICE, payUrl: payUrl({ code }) });
});

app.get("/api/proof", async (_req, res) => {
  const scans = await paidScans();
  const wallets = new Set(scans.map((p) => p.payer).filter(Boolean)).size;
  res.json({
    network: CHAIN_NAME,
    paidScans: scans.length,
    wallets,
    scans: scans.map((p) => ({ ...p, explorer: p.txHash ? explorerFor(p.network ?? undefined, p.txHash) : null })),
  });
});

perpRoutes(app, freeLimit, { getWatch, saveWatch, publicUrl: PUBLIC_URL, price: SCAN_PRICE, pushFeed, readFeed });
startWatchLoop({ listWatches, saveWatch });
startSelfCheck(pushFeed);

// ─────────────── Guard that runs BEFORE the paywall ───────────────
// Nobody pays for a scan that can't run: bad codes and bad links are refused here, free.
// Express app.get() also answers HEAD, which the x402 "GET" route doesn't cover, so only plain GET passes.

type WithScan = express.Request & { scanRequest?: ScanRequest };

app.use("/api/deep-scan", freeLimit, async (req: WithScan, res, next) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET" });
  if (req.path !== "/") return res.status(404).json({ error: "Not found" });
  try {
    if (typeof req.query.code === "string") {
      const code = normalizeCode(req.query.code);
      const request = code ? await getRequest(code) : null;
      if (!request) return res.status(404).json({ error: "Unknown or expired code. Make a new one on the Foresyte page, or pass market=<link>." });
      req.scanRequest = request;
    } else {
      req.scanRequest = parseRequest(req.query);
    }
  } catch (error) {
    return sendError(res, error);
  }
  next();
});

app.use("/api/perp-audit", freeLimit, perpAuditGuard);

// Log why a payment was refused (no secrets: only the network, status and the payment service's reason)
app.use("/api/deep-scan", (req, res, next) => {
  const paid = req.header("payment-signature") || req.header("x-payment");
  if (paid) {
    res.on("finish", () => {
      let reason = "";
      const challenge = res.getHeader("payment-required");
      if (typeof challenge === "string") {
        try { const c = JSON.parse(Buffer.from(challenge, "base64").toString("utf8")); reason = c.error ?? ""; } catch {}
      }
      console.log(`[pay] ${req.method} ${req.originalUrl} -> ${res.statusCode}${reason ? ` reason=${reason}` : ""} header=${req.header("payment-signature") ? "payment-signature" : "x-payment"}`);
    });
  }
  next();
});

// ───────────────────────── x402 paywall ─────────────────────────

const facilitatorClient = new HTTPFacilitatorClient(FACILITATOR_URL ? { url: FACILITATOR_URL } : facilitator);
const resourceServer = new x402ResourceServer(facilitatorClient).register(SOLANA, new ExactSvmScheme());
if (PAY_TO_BASE) resourceServer.register(BASE, new ExactEvmScheme());

// The 402 lists Solana first, then Base if a Base wallet is set. The payer picks the one it can pay on.
const accepts = [
  { scheme: "exact", price: SCAN_PRICE, network: SOLANA, payTo: PAY_TO_SOLANA },
  ...(PAY_TO_BASE ? [{ scheme: "exact", price: SCAN_PRICE, network: BASE, payTo: PAY_TO_BASE }] : []),
];

app.use(
  paymentMiddleware(
    {
      "GET /api/deep-scan": {
        accepts,
        description: "Foresyte deep scan: exit ladder, largest size that can still exit, deadline window and a plain-English risk read for one Polymarket market",
        mimeType: "application/json",
      },
      "GET /api/perp-audit": {
        accepts,
        description: "Foresyte perp firewall: ALLOW / CAUTION / TRAP verdict for a Jupiter Perps trade, multi-horizon liquidation ladder, walked Polymarket hedge and Predict pm-AMM hedge quote",
        mimeType: "application/json",
      },
    },
    resourceServer,
  ),
);

// ───────────────────────── Paid handler ─────────────────────────

function decodeSettlement(header: unknown): { transaction?: string; payer?: string; network?: string } | null {
  if (typeof header !== "string") return null;
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

app.get("/api/deep-scan", async (req: WithScan, res) => {
  if (!req.header("payment-signature") && !req.header("x-payment")) {
    return res.status(402).json({ error: "Payment required" }); // defence in depth
  }
  try {
    const result = await fullScan(req.scanRequest!);
    res.on("finish", () => {
      if (res.statusCode >= 400) return;
      const settle = decodeSettlement(res.getHeader("payment-response") ?? res.getHeader("x-payment-response"));
      void recordPaid({
        at: new Date().toISOString(),
        market: result.market.question,
        verdict: result.verdict,
        txHash: settle?.transaction ?? null,
        payer: settle?.payer ?? null,
        network: settle?.network ?? null,
      }).catch((e) => console.error("Could not record payment", e));
    });
    res.json(result);
  } catch (error) {
    sendError(res, error); // an error status means the payment is not settled
  }
});

app.get("/api/perp-audit", (req, res) => perpAuditHandler(req, res, recordPaid, decodeSettlement, pushFeed));

// ───────────────────────── Errors + start ─────────────────────────

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal error" });
});

app.listen(PORT, () => {
  console.log(`Foresyte listening on ${PORT} | public ${PUBLIC_URL} | deep scan ${SCAN_PRICE} | store ${STORE_KIND} | Solana ${PAY_TO_SOLANA}${PAY_TO_BASE ? ` | Base ${PAY_TO_BASE}` : ""}`);
});
