// Live Jupiter Perps (Solana Mainnet) client. Public API, no key.

import { Deadline, getJson } from "./http.ts";
import type { PerpMarket, Side } from "./perpRisk.ts";

export const JUP = "https://perps-api.jup.ag/v1";
export const MINTS: Record<string, string> = {
  SOL: "So11111111111111111111111111111111111111112",
  BTC: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
  ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
};
const ASSET_BY_MINT = Object.fromEntries(Object.entries(MINTS).map(([k, v]) => [v, k]));

const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : NaN;
};

export function normalizeJupiterMarket(asset: string, side: Side, stats: any, pool: any): PerpMarket {
  const price = num(stats?.price);
  const high = num(stats?.priceHigh24H);
  const low = num(stats?.priceLow24H);
  const long = side === "LONG";
  const borrow = num(long ? pool?.longBorrowRatePercent : pool?.shortBorrowRatePercent);
  const liq = num(long ? pool?.longAvailableLiquidity : pool?.shortAvailableLiquidity);
  const fee = num(pool?.openFeePercent);
  if (!(price > 0)) throw new Error(`Jupiter Perps returned no price for ${asset}.`);
  return {
    asset,
    price,
    high24h: high > 0 ? high : price,
    low24h: low > 0 ? low : price,
    openFeePct: fee >= 0 ? fee : 0.06,
    borrowRatePctPerHour: borrow >= 0 ? borrow : 0,
    availableLiquidityUsd: liq >= 0 ? liq : null,
  };
}

export async function fetchJupiterMarket(asset: string, side: Side, deadline: Deadline): Promise<PerpMarket> {
  const mint = MINTS[asset];
  if (!mint) throw new Error(`Jupiter Perps lists SOL, BTC and ETH. "${asset}" is not one of them.`);
  const [stats, pool] = await Promise.all([
    getJson(`${JUP}/market-stats?mint=${mint}`, deadline),
    getJson(`${JUP}/pool-info?mint=${mint}`, deadline),
  ]);
  return normalizeJupiterMarket(asset, side, stats, pool);
}

export type WalletPosition = {
  asset: string;
  side: Side;
  sizeUsd: number;
  collateralUsd: number;
  leverage: number;
  entryPrice: number;
  liquidationPrice: number | null;
  markPrice: number | null;
  stopLossPrice: number | null;
  borrowFeesUsd: number | null;
  raw: Record<string, unknown>;
};

const pick = (o: any, keys: string[]) => {
  for (const k of keys) { const n = num(o?.[k]); if (Number.isFinite(n)) return n; }
  return NaN;
};

export function normalizeWalletPosition(p: any): WalletPosition | null {
  const mint = p?.marketMint ?? p?.custody ?? p?.mint ?? "";
  const asset = ASSET_BY_MINT[mint] ?? String(p?.asset ?? p?.symbol ?? p?.marketSymbol ?? "").toUpperCase().replace(/-.*$/, "");
  const sideRaw = String(p?.side ?? "").toLowerCase();
  const side: Side | null = sideRaw.includes("short") ? "SHORT" : sideRaw.includes("long") ? "LONG" : null;
  // Jupiter sends each amount twice: a decimal string ("size": "144591.66") and a 6-decimal integer
  // ("sizeUsdDelta": "144591663325"). Prefer the decimal; fall back to the integer divided by 1e6.
  const human = (dec: string[], micro: string[]) => { const d = pick(p, dec); if (d > 0) return d; const m = pick(p, micro); return m > 0 ? m / 1e6 : NaN; };
  const sizeUsd = human(["size", "sizeUsdFormatted"], ["sizeUsdDelta", "sizeUsd"]);
  const collateralUsd = human(["collateral"], ["collateralUsd", "collateralUsdDelta"]);
  const entryPrice = pick(p, ["entryPrice", "price", "averagePrice"]);
  if (!side || !["SOL", "BTC", "ETH"].includes(asset) || !(sizeUsd > 0) || !(collateralUsd > 0)) return null;
  const lev = pick(p, ["leverage"]);
  const liq = pick(p, ["liquidationPrice", "liqPrice"]);
  const mark = pick(p, ["markPrice"]);
  const sl = (Array.isArray(p?.tpslRequests) ? p.tpslRequests : []).find((r: any) => String(r?.requestType).toLowerCase() === "sl");
  const slPrice = sl ? (num(sl.triggerPriceUsd) > 0 ? num(sl.triggerPriceUsd) : num(sl.triggerPrice) / 1e6) : NaN;
  const borrow = pick(p, ["borrowFeesUsd"]);
  return {
    asset,
    side,
    sizeUsd,
    collateralUsd,
    leverage: lev > 0 ? lev : sizeUsd / collateralUsd,
    entryPrice: entryPrice > 0 ? entryPrice : NaN,
    liquidationPrice: liq > 0 ? liq : null,
    markPrice: mark > 0 ? mark : null,
    stopLossPrice: slPrice > 0 ? slPrice : null,
    borrowFeesUsd: borrow >= 0 ? borrow : null,
    raw: p,
  };
}

export async function fetchJupiterWalletPositions(wallet: string, deadline: Deadline): Promise<WalletPosition[]> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) throw new Error("That is not a Solana wallet address.");
  const body = (await getJson(`${JUP}/positions?walletAddress=${wallet}`, deadline)) as { dataList?: unknown[] };
  return (body?.dataList ?? []).map(normalizeWalletPosition).filter((x): x is WalletPosition => x !== null);
}
