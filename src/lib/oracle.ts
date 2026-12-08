// Dual-venue price check. Two independent venues (Binance book, Coinbase spot) must agree with each other
// and with Jupiter's price, or the verdict fails closed. Pyth Hermes needs a paid key, so it is not used.

import { Deadline, getJson } from "./http.ts";

export const MAX_DIVERGENCE_BPS = 100; // 1.0%
export const MAX_AGE_SECS = 60;

export type OracleReading = {
  asset: string;
  binanceMid: number | null;
  coinbaseSpot: number | null;
  mid: number | null;
  confBps: number | null; // max(half-spread, venue gap) / mid
  vsJupiterBps: number | null;
  ageSecs: number;
  guardPassed: boolean;
  reason: string;
};

const BINANCE: Record<string, string> = { SOL: "SOLUSDT", BTC: "BTCUSDT", ETH: "ETHUSDT" };
const COINBASE: Record<string, string> = { SOL: "SOL-USD", BTC: "BTC-USD", ETH: "ETH-USD" };

export function evaluateOracleGuard(
  asset: string,
  binance: { bid: number; ask: number } | null,
  coinbase: number | null,
  jupiterPrice: number | null,
  fetchedAtMs: number,
  nowMs: number = Date.now(),
): OracleReading {
  const ageSecs = Math.max(0, (nowMs - fetchedAtMs) / 1000);
  const binanceMid = binance && binance.bid > 0 && binance.ask >= binance.bid ? (binance.bid + binance.ask) / 2 : null;
  const coinbaseSpot = coinbase && coinbase > 0 ? coinbase : null;
  const base = { asset, binanceMid, coinbaseSpot, ageSecs };
  if (binanceMid === null || coinbaseSpot === null) {
    return { ...base, mid: binanceMid ?? coinbaseSpot, confBps: null, vsJupiterBps: null, guardPassed: false, reason: "One price venue did not answer, so the check fails closed." };
  }
  const mid = (binanceMid + coinbaseSpot) / 2;
  const halfSpread = (binance!.ask - binance!.bid) / 2;
  const conf = Math.max(halfSpread, Math.abs(binanceMid - coinbaseSpot));
  const confBps = (conf / mid) * 10_000;
  const vsJupiterBps = jupiterPrice && jupiterPrice > 0 ? (Math.abs(jupiterPrice - mid) / mid) * 10_000 : null;
  let guardPassed = true;
  let reason = `Binance and Coinbase agree within ${confBps.toFixed(1)} bps.`;
  if (ageSecs > MAX_AGE_SECS) { guardPassed = false; reason = `Prices are ${Math.round(ageSecs)}s old (limit ${MAX_AGE_SECS}s).`; }
  else if (confBps > MAX_DIVERGENCE_BPS) { guardPassed = false; reason = `Venues disagree by ${confBps.toFixed(0)} bps (limit ${MAX_DIVERGENCE_BPS}).`; }
  else if (vsJupiterBps !== null && vsJupiterBps > MAX_DIVERGENCE_BPS) { guardPassed = false; reason = `Jupiter's price is ${vsJupiterBps.toFixed(0)} bps off the venue mid (limit ${MAX_DIVERGENCE_BPS}).`; }
  return { ...base, mid, confBps, vsJupiterBps, guardPassed, reason };
}

// api.binance.com refuses US-hosted servers (HTTP 451). data-api.binance.vision is Binance's public
// market-data host and is not geo-blocked; the others are fallbacks.
const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com", "https://api.binance.us"];
async function binanceBook(symbol: string, deadline: Deadline): Promise<unknown> {
  let last: unknown;
  for (const host of BINANCE_HOSTS) {
    if (!deadline.hasTimeFor(400)) break;
    try { return await getJson(`${host}/api/v3/ticker/bookTicker?symbol=${symbol}`, deadline); } catch (e) { last = e; }
  }
  throw last ?? new Error("Binance did not answer.");
}

export async function fetchOracle(asset: string, jupiterPrice: number | null, deadline: Deadline): Promise<OracleReading> {
  const at = Date.now();
  const [b, c] = await Promise.allSettled([
    binanceBook(BINANCE[asset]!, deadline),
    getJson(`https://api.coinbase.com/v2/prices/${COINBASE[asset]}/spot`, deadline),
  ]);
  const bj = b.status === "fulfilled" ? (b.value as { bidPrice?: string; askPrice?: string }) : null;
  const cj = c.status === "fulfilled" ? (c.value as { data?: { amount?: string } }) : null;
  const binance = bj && Number(bj.bidPrice) > 0 ? { bid: Number(bj.bidPrice), ask: Number(bj.askPrice) } : null;
  const coinbase = cj?.data?.amount ? Number(cj.data.amount) : null;
  return evaluateOracleGuard(asset, binance, coinbase, jupiterPrice, at);
}
