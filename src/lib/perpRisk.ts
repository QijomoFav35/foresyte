// Perp risk engine for Jupiter Perps. Pure math, no network, unit-tested.
// Inputs are what Jupiter's public API returns: price, 24h high/low, open fee %, hourly borrow rate %.
// Model: equity = collateral - open fee - close fee - hourly borrow on position size.
// Liquidation when equity falls to the maintenance margin (size / MAX_LEVERAGE).

export const MAX_LEVERAGE = 500; // Jupiter Perps maximum, used as the maintenance margin floor
export const HORIZONS = [0, 24, 72] as const;
export const SWING_MULTIPLE = 1.5; // survive 1.5x the live 24h range
export const FAT_TAIL = 1.25; // widen vol for crypto's fat tails when pricing a barrier touch

export type Side = "LONG" | "SHORT";
export type Verdict = "ALLOW" | "CAUTION" | "TRAP";

export type PerpMarket = {
  asset: string;
  price: number;
  high24h: number;
  low24h: number;
  openFeePct: number; // percent of size, e.g. 0.06
  borrowRatePctPerHour: number; // percent of size per hour, e.g. 0.008
  availableLiquidityUsd: number | null;
};

export type PerpInput = { side: Side; collateralUsdc: number; leverage: number; horizonHours?: number };

export type PerpAssessment = {
  asset: string;
  side: Side;
  collateralUsdc: number;
  leverage: number;
  sizeUsd: number;
  entryPrice: number;
  feesUsd: { open: number; close: number; borrowPerHour: number; borrow24h: number; borrow72h: number };
  liqPrice: { now: number; h24: number; h72: number };
  distanceToLiqPct: { now: number; h24: number; h72: number };
  range24hPct: number;
  dailyVolPct: number; // Parkinson estimate from the 24h high/low
  bufferVsRange: number; // distance at 72h divided by the 24h range
  allInBreakEven24h: number;
  safeTopUpUsdc: number;
  safeLeverageCap: number;
  liquidityOk: boolean;
  touchProbability: { h24: number; h72: number };
  hedgeStrike: number; // the price at which the position is liquidated at 72h
  initialPriceBps: number; // seed for a Predict pm-AMM binary hedge market, 500..9500
  verdict: Verdict;
  headline: string;
  reasons: string[];
};

export function normalCdf(x: number): number {
  // Abramowitz-Stegun 7.1.26 via erf, max error 1.5e-7
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

// Parkinson (1980) daily volatility from one day's high and low.
export function computeParkinsonVol(high: number, low: number): number {
  if (!(high > 0) || !(low > 0) || high < low) return 0;
  const hl = Math.log(high / low);
  return Math.sqrt((hl * hl) / (4 * Math.LN2));
}

// Probability that price touches a barrier at least once within `hours`, driftless lognormal,
// reflection principle: P = 2 * (1 - Phi(|ln(B/S)| / (sigma * sqrt(T)))). Capped at 1.
export function barrierTouchProbability(spot: number, barrier: number, dailyVol: number, hours: number): number {
  if (!(spot > 0) || !(barrier > 0) || hours <= 0) return 0;
  const sigma = dailyVol * FAT_TAIL * Math.sqrt(hours / 24);
  if (sigma <= 0) return 0;
  const d = Math.abs(Math.log(barrier / spot)) / sigma;
  return Math.min(1, 2 * (1 - normalCdf(d)));
}

export function computeLiquidationPrice(side: Side, entry: number, sizeUsd: number, equityUsd: number): number {
  const maintenance = sizeUsd / MAX_LEVERAGE;
  // fractional move that wipes the cushion; once fees and borrow have eaten past maintenance it is 0:
  // the position is liquidatable at entry, never "on the other side" of it
  const cushion = Math.max(0, (equityUsd - maintenance) / sizeUsd);
  const p = side === "LONG" ? entry * (1 - cushion) : entry * (1 + cushion);
  return Math.max(0, p);
}

export function assessPerpWickRisk(market: PerpMarket, input: PerpInput): PerpAssessment {
  const { side, collateralUsdc, leverage } = input;
  if (!(collateralUsdc > 0)) throw new Error("Collateral must be above 0.");
  if (!(leverage >= 1.1 && leverage <= 100)) throw new Error("Leverage must be between 1.1x and 100x on Jupiter Perps.");
  if (!(market.price > 0)) throw new Error("No live price.");

  const entry = market.price;
  const size = collateralUsdc * leverage;
  const fee = market.openFeePct / 100;
  const borrowH = market.borrowRatePctPerHour / 100;
  const open = size * fee;
  const close = size * fee;
  const borrowPerHour = size * borrowH;
  const equityAt = (h: number) => collateralUsdc - open - close - borrowPerHour * h;

  const liq = {
    now: computeLiquidationPrice(side, entry, size, equityAt(0)),
    h24: computeLiquidationPrice(side, entry, size, equityAt(24)),
    h72: computeLiquidationPrice(side, entry, size, equityAt(72)),
  };
  const dist = (p: number) => (side === "LONG" ? entry - p : p - entry) / entry; // signed toward the loss, never negative given the clamp
  const distance = { now: dist(liq.now), h24: dist(liq.h24), h72: dist(liq.h72) };

  const range = market.high24h > 0 && market.low24h > 0 ? (market.high24h - market.low24h) / entry : 0;
  const vol = computeParkinsonVol(market.high24h, market.low24h);
  const needed = SWING_MULTIPLE * range; // distance we want to keep at 72h

  // Top-up so that at 72h the cushion still covers 1.5x the 24h swing.
  const requiredEquity72 = size * (needed + 1 / MAX_LEVERAGE);
  const safeTopUpUsdc = Math.max(0, requiredEquity72 - equityAt(72));

  // Largest leverage whose per-unit cushion at 72h still covers 1.5x the swing.
  const perUnitCost = 2 * fee + borrowH * 72 + 1 / MAX_LEVERAGE;
  const capRaw = 1 / (needed + perUnitCost);
  const safeLeverageCap = Math.max(1, Math.min(100, Math.floor(capRaw * 10) / 10));

  const costs24 = (open + close + borrowPerHour * 24) / size;
  const allInBreakEven24h = side === "LONG" ? entry * (1 + costs24) : entry * (1 - costs24);

  const touch24 = barrierTouchProbability(entry, liq.h24, vol, 24);
  const touch72 = barrierTouchProbability(entry, liq.h72, vol, 72);
  const initialPriceBps = Math.round(Math.min(9500, Math.max(500, touch72 * 10_000)));

  const liquidityOk = market.availableLiquidityUsd === null || market.availableLiquidityUsd >= size;
  const bufferVsRange = range > 0 ? distance.h72 / range : Infinity;

  const reasons: string[] = [];
  let verdict: Verdict = "ALLOW";
  if (equityAt(72) <= size / MAX_LEVERAGE) {
    verdict = "TRAP";
    reasons.push("Fees and 72h of borrow eat the whole collateral.");
  }
  if (range > 0 && distance.h72 < range) {
    verdict = "TRAP";
    reasons.push(`Liquidation sits ${pct(distance.h72)} away after 72h of borrow, inside today's ${pct(range)} high-to-low swing.`);
  } else if (range > 0 && distance.h72 < needed) {
    if (verdict !== "TRAP") verdict = "CAUTION";
    reasons.push(`Buffer after 72h (${pct(distance.h72)}) is under 1.5x today's swing (${pct(needed)}).`);
  }
  if (!liquidityOk) {
    if (verdict === "ALLOW") verdict = "CAUTION";
    reasons.push(`Pool has $${Math.round(market.availableLiquidityUsd ?? 0).toLocaleString("en-US")} available, less than this $${Math.round(size).toLocaleString("en-US")} position.`);
  }
  if (distance.now - distance.h72 > 0.002) reasons.push(`Borrow fees pull liquidation ${pct(distance.now - distance.h72)} closer over 72h.`);
  if (verdict === "ALLOW") reasons.push(`Buffer clears 1.5x the 24h range even after 72h of borrow.`);

  const headline = verdict === "TRAP" ? "Liquidation trap." : verdict === "CAUTION" ? "Exposed to daily wicks." : "Buffer clears 24h range.";

  return {
    asset: market.asset,
    side,
    collateralUsdc,
    leverage,
    sizeUsd: size,
    entryPrice: entry,
    feesUsd: { open, close, borrowPerHour, borrow24h: borrowPerHour * 24, borrow72h: borrowPerHour * 72 },
    liqPrice: liq,
    distanceToLiqPct: distance,
    range24hPct: range,
    dailyVolPct: vol,
    bufferVsRange,
    allInBreakEven24h,
    safeTopUpUsdc,
    safeLeverageCap,
    liquidityOk,
    touchProbability: { h24: touch24, h72: touch72 },
    hedgeStrike: liq.h72,
    initialPriceBps,
    verdict,
    headline,
    reasons,
  };
}

function pct(x: number): string {
  return `${(x * 100).toFixed(2)}%`;
}

// "Will SOL fall below $118.40 by Dec 11?" — the binary that pays out when the position would be liquidated.
export function formatStrikeMarketName(asset: string, side: Side, strike: number, endTs: number): string {
  const day = new Date(endTs * 1000).toISOString().slice(5, 10);
  const dir = side === "LONG" ? "below" : "above";
  const s = strike >= 1000 ? Math.round(strike).toString() : strike.toFixed(2);
  return `${asset} ${dir} $${s} by ${day} UTC`.slice(0, 32); // pm-AMM market names are capped at 32 bytes
}

// Parse "SOL 15x long $500", "short btc 20x 1000", "eth long 10x $250"
export function parsePerpPrompt(text: string): PerpInput & { asset: string } | null {
  const t = text.toLowerCase();
  const asset = /\b(sol|solana)\b/.test(t) ? "SOL" : /\b(btc|bitcoin)\b/.test(t) ? "BTC" : /\b(eth|ether|ethereum)\b/.test(t) ? "ETH" : null;
  const side: Side | null = /\bshort\b/.test(t) ? "SHORT" : /\blong\b/.test(t) ? "LONG" : null;
  const lev = t.match(/(\d+(?:\.\d+)?)\s*x\b/);
  if (!asset || !side || !lev) return null;
  const rest = t.replace(lev[0], " ");
  const amt = rest.match(/\$?\s*(\d[\d,]*(?:\.\d+)?)/);
  const collateralUsdc = amt ? Number(amt[1]!.replace(/,/g, "")) : 100;
  return { asset, side, leverage: Number(lev[1]), collateralUsdc };
}
