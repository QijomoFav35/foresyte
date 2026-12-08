// Perps tools (built for the Solana Perps & Prediction Markets hackathon).
// They call the hosted Foresyte API, which reads Jupiter Perps on Solana Mainnet, so the plugin bundle
// stays small and needs no Solana libraries inside the agent's sandbox.

import * as z from "zod/v4";
import type { McpServer } from "@modelcontextprotocol/server";
import { errorResult, messageOf, okResult } from "./common.ts";

export const FORESYTE_API = (process.env.FORESYTE_URL || "https://foresyte.onrender.com").replace(/\/+$/, "");
const solAddr = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "A Solana wallet address (base58).");
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

async function call(path: string, init?: RequestInit): Promise<{ status: number; body: any; headers: Headers }> {
  const res = await fetch(FORESYTE_API + path, { ...init, headers: { accept: "application/json", "content-type": "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(9000) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, headers: res.headers };
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const usd = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

const perpInput = {
  asset: z.enum(["SOL", "BTC", "ETH"]).describe("Jupiter Perps market."),
  side: z.enum(["LONG", "SHORT"]),
  collateralUsdc: z.number().positive().max(1_000_000).describe("Collateral in USDC."),
  leverage: z.number().min(1.1).max(100),
};

function perpQuery(i: { asset: string; side: string; collateralUsdc: number; leverage: number }) {
  return new URLSearchParams({ asset: i.asset, side: i.side, collateral: String(i.collateralUsdc), leverage: String(i.leverage) }).toString();
}

export function perpSummary(r: any): string {
  const a = r.assessment;
  const lines = [
    `${r.verdict}: ${r.headline}`,
    ...a.reasons.map((x: string) => `- ${x}`),
    "",
    `Jupiter price ${usd(a.entryPrice)}. Size ${usd(a.sizeUsd)}.`,
    `Liquidation is at ${usd(a.liqPrice.now)} now (${pct(a.distanceToLiqPct.now)} away), ${usd(a.liqPrice.h24)} after 24h of borrow and ${usd(a.liqPrice.h72)} after 72h (${pct(a.distanceToLiqPct.h72)} away).`,
    `Today's high-to-low swing: ${pct(a.range24hPct)}. Chance price touches the 72h liquidation level within 72h: ${pct(a.touchProbability.h72)}.`,
    `Fixes: top up ${usd(a.safeTopUpUsdc)} or cap leverage at ${a.safeLeverageCap}x. 24h all-in break-even ${usd(a.allInBreakEven24h)}.`,
    `Price guard: ${r.oracle.reason}`,
  ];
  const pm = r.hedges?.pmAmm;
  if (pm) lines.push(`Predict pm-AMM hedge: "${pm.marketName}" seeded at ${(pm.seedPriceBps / 100).toFixed(1)}%. ${usd(pm.amountInUsdc)} buys ${pm.sharesOut.toFixed(2)} YES (pays ${pm.payoutMultiple.toFixed(2)}x if hit, 2% fee included).${pm.fullCover?.reachable ? ` Full cover: ${usd(pm.fullCover.costUsdc)} buys ${Math.round(pm.fullCover.sharesOut)} YES, enough to repay the collateral if liquidated.` : ""}`);
  const poly = r.hedges?.polymarket;
  lines.push(poly ? `Polymarket hedge: "${poly.question}" ${usd(poly.stakeUsdc)} fills at ${poly.fillPrice?.toFixed(3)} on the live book, pays ${poly.payoutMultiple.toFixed(2)}x. ${poly.link}` : "Polymarket hedge: no liquid price-barrier market matches this level right now.");
  lines.push("", "Information only, not financial advice. Foresyte never places trades or holds funds.");
  return lines.join("\n");
}

export function registerPerpTools(server: McpServer) {
  server.registerTool(
    "perp_trap_check",
    {
      title: "Is this Solana perp trade a liquidation trap?",
      description: "Run before opening a Jupiter Perps position (SOL, BTC, ETH on Solana Mainnet). Uses live price, 24h high/low, open fee and hourly borrow rate to show how liquidation creeps closer over 24h and 72h, compares that to today's swing, and returns ALLOW, CAUTION or TRAP with the exact USDC top-up or leverage cap that fixes it, plus a Polymarket and a Predict pm-AMM hedge quote. Fails closed if Binance and Coinbase prices disagree. Read-only.",
      inputSchema: z.object(perpInput).strict(),
      annotations: RO,
    },
    async (i) => {
      try {
        const r = await call(`/api/perp-check?${perpQuery(i)}`);
        if (r.status !== 200) return errorResult(r.body?.error ?? `Foresyte answered HTTP ${r.status}.`);
        return okResult(perpSummary(r.body), { verdict: r.body.verdict, headline: r.body.headline, assessment: r.body.assessment, oracle: r.body.oracle, hedges: r.body.hedges });
      } catch (e) { return errorResult(`Couldn't run the perp check: ${messageOf(e)}`); }
    },
  );

  server.registerTool(
    "perp_wallet_watch",
    {
      title: "Which of my Jupiter Perps positions are near liquidation?",
      description: "Scans a Solana wallet's open Jupiter Perps positions and flags each one whose liquidation buffer is under the floor (default 8%) or whose 72h borrow creep puts liquidation inside today's swing. Set arm=true to register a watch: the result includes a check URL an agent or cron can poll, which returns ALERT or OK and can POST to a webhook. Read-only.",
      inputSchema: z.object({ walletAddress: solAddr, minBufferPct: z.number().min(0.5).max(50).optional(), arm: z.boolean().optional(), webhookUrl: z.string().url().optional() }).strict(),
      annotations: { ...RO, idempotentHint: false },
    },
    async ({ walletAddress, minBufferPct, arm, webhookUrl }) => {
      try {
        const floor = minBufferPct ?? 8;
        const r = await call(`/api/perp-wallet/${walletAddress}?minBufferPct=${floor}`);
        if (r.status !== 200) return errorResult(r.body?.error ?? `Foresyte answered HTTP ${r.status}.`);
        let watch: any = null;
        if (arm) {
          const w = await call(`/api/watch`, { method: "POST", body: JSON.stringify({ wallet: walletAddress, minBufferPct: floor, webhookUrl }) });
          watch = w.status === 201 ? w.body : { error: w.body?.error };
        }
        const rows = r.body.rows as any[];
        const lines = rows.length === 0
          ? [`No open Jupiter Perps positions for ${walletAddress}.`]
          : [`${r.body.alerts} of ${r.body.count} positions need attention.`, ...rows.map((x) => `- ${x.alert ? "ALERT" : "ok"} ${x.position.asset} ${x.position.side} ${x.position.leverage.toFixed(1)}x ${usd(x.position.sizeUsd)}: ${pct(x.distanceToLiqPct)} to liquidation, ${pct(x.distanceAfter72hPct)} after 72h borrow, today's swing ${pct(x.range24hPct)}${x.safeTopUpUsdc > 0 ? `, top up ${usd(x.safeTopUpUsdc)}` : ""}${x.stopLossFirst ? `, stop-loss at ${usd(x.position.stopLossPrice)} fires before liquidation` : ""}.`)];
        if (watch?.checkUrl) lines.push("", `Watch armed. Poll ${watch.checkUrl} for ALERT / OK.`);
        return okResult(lines.join("\n"), { ...r.body, watch });
      } catch (e) { return errorResult(`Couldn't scan the wallet: ${messageOf(e)}`); }
    },
  );

  server.registerTool(
    "build_spl_guard",
    {
      title: "Build a non-custodial USDC margin reserve (SPL ApproveChecked + Revoke)",
      description: "Returns two unsigned Solana transactions on the standard SPL Token program: ApproveChecked lets the user's own keeper or agent wallet move at most capUsdc of USDC from the user's account to top up margin; Revoke removes that permission. The user signs in their own wallet. Foresyte never holds keys or funds. Includes byte sizes and decoded instruction data.",
      inputSchema: z.object({ ownerWallet: solAddr, delegateWallet: solAddr.describe("The keeper or agent wallet allowed to top up margin."), capUsdc: z.number().positive().max(10_000_000), network: z.enum(["mainnet", "devnet"]).optional() }).strict(),
      annotations: RO,
    },
    async ({ ownerWallet, delegateWallet, capUsdc, network }) => {
      try {
        const r = await call(`/api/perp-guard-tx`, { method: "POST", body: JSON.stringify({ owner: ownerWallet, delegate: delegateWallet, capUsdc, network }) });
        if (r.status !== 200) return errorResult(r.body?.error ?? `Foresyte answered HTTP ${r.status}.`);
        const b = r.body;
        return okResult(
          [`Margin reserve ready for ${b.owner}: ${b.delegate} may move up to ${usd(b.capUsdc)} USDC from ${b.ownerUsdcAta}.`,
            `ApproveChecked: opcode 13, data ${b.approve.dataHex}, ${b.approve.wireSizeBytes}/${b.approve.maxTxBytes} bytes.`,
            `Revoke: opcode 5, ${b.revoke.wireSizeBytes}/${b.revoke.maxTxBytes} bytes. Sign it any time to remove the permission.`,
            "Both are unsigned. Ask the user to sign approve.txBase64 in their wallet (Solflare or Phantom)."].join("\n"),
          b,
        );
      } catch (e) { return errorResult(`Couldn't build the guard: ${messageOf(e)}`); }
    },
  );

  server.registerTool(
    "pm_amm_hedge",
    {
      title: "Price, find or build a Predict pm-AMM liquidation hedge",
      description: "Predict's pm-AMM on Solana (GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y). action quote: price a YES hedge on a market seeded at seedBps, and the full cover that would repay coverUsdc if the level is hit (2% fee included, L_eff = L0 sqrt(T-t)). action markets: list open pm-AMM markets on Devnet, Foresyte's own hedge market first. action build: an unsigned swap transaction for userWallet to buy amountUsdc of YES on market (Devnet), with the YES and NO token accounts created if missing; the user signs it in their wallet. Foresyte never signs or holds funds.",
      inputSchema: z.object({
        action: z.enum(["quote", "markets", "build"]),
        seedBps: z.number().int().min(100).max(9900).optional().describe("quote: seed probability in basis points, e.g. 2320 for 23.2%"),
        amountUsdc: z.number().positive().max(10_000).optional(),
        coverUsdc: z.number().positive().max(1_000_000).optional().describe("quote: collateral the hedge should repay"),
        market: solAddr.optional().describe("build: the pm-AMM market address"),
        userWallet: solAddr.optional().describe("build: the wallet that will sign"),
      }).strict(),
      annotations: { ...RO, idempotentHint: false },
    },
    async (i) => {
      try {
        if (i.action === "quote") {
          if (!i.seedBps) return errorResult("quote needs seedBps.");
          const r = await call(`/api/pm-amm/quote`, { method: "POST", body: JSON.stringify({ initialPriceBps: i.seedBps, amountUsdc: i.amountUsdc ?? 25 }) });
          if (r.status !== 200) return errorResult(r.body?.error ?? `Foresyte answered HTTP ${r.status}.`);
          const q = r.body;
          return okResult(`pm-AMM at ${(i.seedBps / 100).toFixed(1)}%: ${usd(q.amountInUsdc)} buys ${q.sharesOut.toFixed(2)} YES, pays ${q.payoutMultiple.toFixed(2)}x if hit, fee ${usd(q.feeUsdc)}.`, q);
        }
        if (i.action === "markets") {
          const r = await call(`/api/pm-amm/markets`);
          const ms = (r.body?.markets ?? []) as any[];
          return okResult(ms.length ? ms.slice(0, 10).map((m) => `${m.featured ? "[Foresyte hedge] " : ""}${m.name}: YES ${(m.priceYes * 100).toFixed(1)}%, market ${m.pubkey}`).join("\n") : (r.body?.note ?? "No open pm-AMM markets on Devnet right now."), { markets: ms.slice(0, 25) });
        }
        if (!i.market || !i.userWallet || !i.amountUsdc) return errorResult("build needs market, userWallet and amountUsdc.");
        const r = await call(`/api/pm-amm/build-swap`, { method: "POST", body: JSON.stringify({ user: i.userWallet, market: i.market, side: "yes", amountUsdc: i.amountUsdc }) });
        if (r.status !== 200) return errorResult(r.body?.error ?? `Foresyte answered HTTP ${r.status}.`);
        return okResult(`Unsigned swap: ${usd(i.amountUsdc)} for about ${r.body.quote.sharesOut.toFixed(2)} YES, ${r.body.instructions} instructions, ${r.body.wireSizeBytes}/1232 bytes. Ask the user to sign txBase64 in their wallet on Devnet.`, r.body);
      } catch (e) { return errorResult(`Couldn't reach the pm-AMM hedge: ${messageOf(e)}`); }
    },
  );

  server.registerTool(
    "perp_deep_audit",
    {
      title: "Paid perp firewall verdict over x402",
      description: "The pre-trade firewall for autonomous perp bots: GET /api/perp-audit costs 0.10 USDC on Solana over x402 and returns decision ALLOW / CAUTION / TRAP, the 0/24/72h liquidation ladder with touch probabilities, fixes, hedges and the SPL guard suggestion. This tool returns the payment requirements; pay with any x402 client (PayBox, @x402/fetch) and call the URL.",
      inputSchema: z.object(perpInput).strict(),
      annotations: RO,
    },
    async (i) => {
      try {
        const url = `${FORESYTE_API}/api/perp-audit?${perpQuery(i)}`;
        const r = await call(`/api/perp-audit?${perpQuery(i)}`);
        if (r.status === 400) return errorResult(r.body?.error ?? "Bad input.");
        const challenge = r.headers.get("payment-required");
        let requirements: unknown = null;
        if (challenge) { try { requirements = JSON.parse(Buffer.from(challenge, "base64").toString("utf8")); } catch {} }
        return okResult(`Pay 0.10 USDC on Solana over x402 to: ${url}\nThe response's "decision" field is ALLOW, CAUTION or TRAP.`, { url, status: r.status, paymentRequired: requirements });
      } catch (e) { return errorResult(`Couldn't reach the audit: ${messageOf(e)}`); }
    },
  );
}
