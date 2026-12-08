// Cross-market hedge: find a live Polymarket crypto price-barrier market that pays out when the
// perp would be liquidated, then walk its real CLOB book for the fill. Returns null when nothing liquid matches.

import { Deadline, getJson } from "./http.ts";
import { GAMMA, getBook, marketLink, normalizeMarket } from "./polymarket.ts";
import { walkAsks, exitDepth } from "./book.ts";
import type { Side } from "./perpRisk.ts";

const NAMES: Record<string, RegExp> = {
  SOL: /\b(solana|sol)\b/i,
  BTC: /\b(bitcoin|btc)\b/i,
  ETH: /\b(ethereum|eth|ether)\b/i,
};

// "$118.5", "$120k", "$1.2m", "$95,000"
export function parseDollarStrike(text: string): number | null {
  const m = text.match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s*([km])?\b/i);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ""));
  const mult = m[2]?.toLowerCase() === "k" ? 1e3 : m[2]?.toLowerCase() === "m" ? 1e6 : 1;
  const v = n * mult;
  return Number.isFinite(v) && v > 0 ? v : null;
}

// Does "Yes" on this question pay when price goes DOWN through the strike, or UP?
export function classifyBarrierMarket(question: string): "down" | "up" | null {
  const q = question.toLowerCase();
  if (/(dip|fall|drop|below|under|less than|crash|hit \$?\d.*low)/.test(q)) return "down";
  if (/(reach|above|over|hit|exceed|greater than|rise|pump)/.test(q)) return "up";
  return null;
}

export const MIN_HEDGE_FILL = 0.02;
export const MAX_HEDGE_SLIPPAGE = 0.25;
export function isLiquidHedge(avgPrice: number | null, bestAsk: number): boolean {
  if (avgPrice === null || !(avgPrice >= MIN_HEDGE_FILL) || !(bestAsk > 0)) return false;
  return (avgPrice - bestAsk) / bestAsk <= MAX_HEDGE_SLIPPAGE;
}

export type CrossHedge = {
  venue: "Polymarket";
  question: string;
  link: string;
  strike: number;
  direction: "down" | "up";
  outcome: string;
  stakeUsdc: number;
  fillPrice: number | null;
  shares: number;
  payoutIfHit: number;
  payoutMultiple: number;
  slippagePct: number | null;
  exitDepthUsdc: number;
  filled: boolean;
};

export async function findCrossMarketHedge(asset: string, side: Side, liqPrice: number, stakeUsdc: number, deadline: Deadline): Promise<CrossHedge | null> {
  const want: "down" | "up" = side === "LONG" ? "down" : "up";
  const list = (await getJson(`${GAMMA}/markets?closed=false&active=true&limit=200&order=volume24hr&ascending=false&tag_slug=crypto`, deadline).catch(() =>
    getJson(`${GAMMA}/markets?closed=false&active=true&limit=200&order=volume24hr&ascending=false`, deadline),
  )) as unknown[];
  const candidates = (Array.isArray(list) ? list : [])
    .map((raw) => {
      try { return normalizeMarket(raw); } catch { return null; }
    })
    .filter((m): m is NonNullable<typeof m> => !!m && NAMES[asset]?.test(m.question) === true)
    .map((m) => ({ m, strike: parseDollarStrike(m.question), dir: classifyBarrierMarket(m.question) }))
    .filter((c) => c.strike !== null && c.dir === want)
    // a barrier between spot and liquidation (or just past it) actually hedges the wick
    .sort((a, b) => Math.abs(a.strike! - liqPrice) - Math.abs(b.strike! - liqPrice));

  for (const c of candidates.slice(0, 3)) {
    if (!deadline.hasTimeFor(600)) break;
    const yesIdx = c.m.outcomes.findIndex((o) => /^yes$/i.test(o));
    const token = c.m.tokenIds[yesIdx >= 0 ? yesIdx : 0];
    if (!token) continue;
    const book = await getBook(token, deadline).catch(() => null);
    if (!book || book.asks.length === 0) continue;
    const fill = walkAsks(book.asks, stakeUsdc);
    if (fill.shares <= 0) continue;
    const best = Math.min(...book.asks.map((l) => l.price));
    // A dust book is not a hedge: skip fills under 2 cents or more than 25% worse than the best ask
    if (!isLiquidHedge(fill.avgPrice, best)) continue;
    return {
      venue: "Polymarket",
      question: c.m.question,
      link: marketLink(c.m.eventSlug, c.m.slug),
      strike: c.strike!,
      direction: c.dir!,
      outcome: c.m.outcomes[yesIdx >= 0 ? yesIdx : 0] ?? "Yes",
      stakeUsdc,
      fillPrice: fill.avgPrice,
      shares: fill.shares,
      payoutIfHit: fill.shares,
      payoutMultiple: fill.spent > 0 ? fill.shares / fill.spent : 0,
      slippagePct: fill.avgPrice && best > 0 ? (fill.avgPrice - best) / best : null,
      exitDepthUsdc: exitDepth(book.bids),
      filled: fill.filled,
    };
  }
  return null;
}
