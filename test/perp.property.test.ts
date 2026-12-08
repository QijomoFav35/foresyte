// Property and invariant tests: thousands of random markets and trades, seeded so any failure replays exactly.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessPerpWickRisk, barrierTouchProbability, computeLiquidationPrice, MAX_LEVERAGE, SWING_MULTIPLE,
  type PerpMarket, type Side,
} from "../src/lib/perpRisk.ts";
import { evaluateOracleGuard, MAX_AGE_SECS, MAX_DIVERGENCE_BPS } from "../src/lib/oracle.ts";
import { decodeApproveCheckedData, encodeApproveChecked } from "../src/lib/splGuard.ts";
import { quoteSwap, rescaleReserves, seededReserves } from "../src/lib/pmAmmHedge.ts";
import { isLiquidHedge } from "../src/lib/crossHedge.ts";
import { watchAlert } from "../src/lib/perpCheck.ts";

// mulberry32: small seeded PRNG
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const RUNS = 3000;
const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();

function randomCase(r: () => number) {
  const price = between(r, 1, 120_000);
  const swing = between(r, 0.002, 0.25);
  const low = price * (1 - swing * between(r, 0.2, 0.8));
  const high = low + swing * price;
  const market: PerpMarket = {
    asset: "SOL", price, high24h: high, low24h: low,
    openFeePct: between(r, 0, 0.1), borrowRatePctPerHour: between(r, 0, 0.02),
    availableLiquidityUsd: r() < 0.1 ? between(r, 0, 1e5) : between(r, 1e6, 1e8),
  };
  const side: Side = r() < 0.5 ? "LONG" : "SHORT";
  return { market, input: { side, collateralUsdc: between(r, 5, 50_000), leverage: between(r, 1.1, 100) } };
}

test(`liquidation only creeps toward spot as borrow accrues (${RUNS} random trades)`, () => {
  const r = rng(1);
  for (let i = 0; i < RUNS; i++) {
    const { market, input } = randomCase(r);
    const a = assessPerpWickRisk(market, input);
    assert.ok(a.distanceToLiqPct.now >= a.distanceToLiqPct.h24 - 1e-12, `case ${i}`);
    assert.ok(a.distanceToLiqPct.h24 >= a.distanceToLiqPct.h72 - 1e-12, `case ${i}`);
    // liquidation never sits on the wrong side of entry, at any horizon
    for (const p of [a.liqPrice.now, a.liqPrice.h24, a.liqPrice.h72]) {
      if (input.side === "LONG") assert.ok(p <= market.price + 1e-9, `case ${i}`);
      else assert.ok(p >= market.price - 1e-9, `case ${i}`);
    }
    assert.ok(a.distanceToLiqPct.h72 >= 0, `case ${i}`);
  }
});

test(`the safe top-up always clears 1.5x the swing after 72h (${RUNS} random trades)`, () => {
  const r = rng(2);
  let checked = 0;
  for (let i = 0; i < RUNS; i++) {
    const { market, input } = randomCase(r);
    const a = assessPerpWickRisk(market, input);
    const size = input.collateralUsdc * input.leverage;
    const equity72 = input.collateralUsdc + a.safeTopUpUsdc - a.feesUsd.open - a.feesUsd.close - a.feesUsd.borrow72h;
    const dist = Math.abs(market.price - computeLiquidationPrice(input.side, market.price, size, equity72)) / market.price;
    // LONG liquidation is floored at $0, so a long can never be more than 100% away
    const target = input.side === "LONG" ? Math.min(SWING_MULTIPLE * a.range24hPct, 1) : SWING_MULTIPLE * a.range24hPct;
    assert.ok(dist >= target - 1e-9, `case ${i}: ${dist} < ${target}`);
    if (a.safeTopUpUsdc === 0) assert.ok(a.distanceToLiqPct.h72 >= target - 1e-9, `case ${i}`);
    checked++;
  }
  assert.equal(checked, RUNS);
});

test(`the safe leverage cap is never a TRAP on its own (${RUNS} random trades)`, () => {
  const r = rng(3);
  for (let i = 0; i < RUNS; i++) {
    const { market, input } = randomCase(r);
    const a = assessPerpWickRisk(market, input);
    if (a.safeLeverageCap < 1.1) continue;
    const capped = assessPerpWickRisk({ ...market, availableLiquidityUsd: null }, { ...input, leverage: a.safeLeverageCap });
    assert.notEqual(capped.verdict, "TRAP", `case ${i}: cap ${a.safeLeverageCap}`);
    // the cap is floored to 0.1x and clamped to 100x, so it may only sit at or below the exact bound
    if (a.safeLeverageCap < 100) assert.ok(capped.distanceToLiqPct.h72 >= SWING_MULTIPLE * capped.range24hPct - 1e-9, `case ${i}`);
  }
});

test(`verdicts follow the rules exactly (${RUNS} random trades)`, () => {
  const r = rng(4);
  for (let i = 0; i < RUNS; i++) {
    const { market, input } = randomCase(r);
    const a = assessPerpWickRisk(market, input);
    const size = input.collateralUsdc * input.leverage;
    const equity72 = input.collateralUsdc - a.feesUsd.open - a.feesUsd.close - a.feesUsd.borrow72h;
    const wiped = equity72 <= size / MAX_LEVERAGE;
    const inside = a.range24hPct > 0 && a.distanceToLiqPct.h72 < a.range24hPct;
    const short = a.range24hPct > 0 && a.distanceToLiqPct.h72 < SWING_MULTIPLE * a.range24hPct;
    const expected = wiped || inside ? "TRAP" : short || !a.liquidityOk ? "CAUTION" : "ALLOW";
    assert.equal(a.verdict, expected, `case ${i}`);
    assert.ok(a.reasons.length > 0);
    assert.ok(a.initialPriceBps >= 500 && a.initialPriceBps <= 9500);
    assert.ok(a.touchProbability.h24 >= 0 && a.touchProbability.h72 <= 1 && a.touchProbability.h24 <= a.touchProbability.h72 + 1e-12);
  }
});

test(`more leverage never gives a safer verdict (${RUNS} random pairs)`, () => {
  const r = rng(5);
  const rank = { ALLOW: 0, CAUTION: 1, TRAP: 2 } as const;
  for (let i = 0; i < RUNS; i++) {
    const { market, input } = randomCase(r);
    const lo = Math.max(1.1, input.leverage * 0.5);
    const a = assessPerpWickRisk({ ...market, availableLiquidityUsd: null }, { ...input, leverage: lo });
    const b = assessPerpWickRisk({ ...market, availableLiquidityUsd: null }, { ...input, leverage: input.leverage });
    assert.ok(rank[b.verdict] >= rank[a.verdict], `case ${i}`);
    assert.ok(b.distanceToLiqPct.h72 <= a.distanceToLiqPct.h72 + 1e-12, `case ${i}`);
  }
});

test(`barrier touch odds stay in [0, 1] and grow with time and volatility (${RUNS} draws)`, () => {
  const r = rng(6);
  for (let i = 0; i < RUNS; i++) {
    const s = between(r, 1, 1e5), b = s * between(r, 0.5, 1.5), v = between(r, 0.001, 0.3), h = between(r, 1, 200);
    const p = barrierTouchProbability(s, b, v, h);
    assert.ok(p >= 0 && p <= 1);
    assert.ok(barrierTouchProbability(s, b, v, h * 2) >= p - 1e-12);
    assert.ok(barrierTouchProbability(s, b, v * 2, h) >= p - 1e-12);
  }
});

test(`price guard passes only when fresh, tight and in line with Jupiter (${RUNS} draws)`, () => {
  const r = rng(7);
  for (let i = 0; i < RUNS; i++) {
    const mid = between(r, 1, 1e5);
    const bid = mid * (1 - between(r, 0, 0.004)), ask = mid * (1 + between(r, 0, 0.004));
    const cb = mid * (1 + between(r, -0.03, 0.03)), jup = mid * (1 + between(r, -0.03, 0.03));
    const age = between(r, 0, 120) * 1000;
    const g = evaluateOracleGuard("SOL", { bid, ask }, cb, jup, 0, age);
    const bm = (bid + ask) / 2, m = (bm + cb) / 2;
    const conf = Math.max((ask - bid) / 2, Math.abs(bm - cb)) / m * 1e4;
    const drift = Math.abs(jup - m) / m * 1e4;
    const expected = age / 1000 <= MAX_AGE_SECS && conf <= MAX_DIVERGENCE_BPS && drift <= MAX_DIVERGENCE_BPS;
    assert.equal(g.guardPassed, expected, `case ${i}`);
  }
});

test(`ApproveChecked data round-trips any u64 cap (${RUNS} draws)`, () => {
  const r = rng(8);
  const values = [0n, 1n, 2n ** 64n - 1n];
  for (let i = 0; i < RUNS; i++) values.push(BigInt(Math.floor(r() * 2 ** 32)) * BigInt(Math.floor(r() * 2 ** 32)));
  for (const v of values) {
    const d = encodeApproveChecked(v);
    assert.equal(d.length, 10);
    assert.deepEqual(decodeApproveCheckedData(d), { opcode: 13, amountRaw: v, decimals: 6 });
  }
});

test(`pm-AMM quotes: fee always costs, bigger buys pay worse, price moves up (500 random markets)`, () => {
  const r = rng(9);
  for (let i = 0; i < 500; i++) {
    const bps = Math.round(between(r, 500, 9500));
    const dur = Math.round(between(r, 3600, 30 * 86400));
    const m = seededReserves(bps, between(r, 50, 5000), dur);
    const T = 2_000_000, now = T - Math.round(between(r, 60, dur));
    const small = quoteSwap(m.reserveYes, m.reserveNo, m.lZero, T, now, between(r, 1, 20), "yes", 100, T - dur);
    const big = quoteSwap(m.reserveYes, m.reserveNo, m.lZero, T, now, small.amountInUsdc * 5, "yes", 100, T - dur);
    assert.ok(small.priceAfter > small.priceBefore, `case ${i}`);
    assert.ok(big.avgPrice >= small.avgPrice - 1e-9, `case ${i}`);
    assert.ok(Number(small.minOutputRaw) <= small.sharesOut * 1e6, `case ${i}`);
    // each YES pays at most $1, so after the 2% fee the payout can never beat 0.98 / starting price
    assert.ok(small.sharesOut * small.priceBefore <= small.amountInUsdc * 0.98 + 1e-6, `case ${i}`);
    const resc = rescaleReserves(m.reserveYes, m.reserveNo, T, T - dur, now);
    assert.ok(resc.ratio > 0 && resc.ratio <= 1);
  }
});

test(`hedge filter and watch alert agree with their thresholds (${RUNS} draws)`, () => {
  const r = rng(10);
  for (let i = 0; i < RUNS; i++) {
    const best = between(r, 0.001, 0.99), fill = best * (1 + between(r, 0, 0.6));
    assert.equal(isLiquidHedge(fill, best), fill >= 0.02 && (fill - best) / best <= 0.25);
    const live = between(r, 0, 0.3), d72 = live * between(r, 0.5, 1), range = between(r, 0, 0.2), floor = between(r, 1, 20);
    assert.equal(watchAlert(live, d72, range, floor), live * 100 < floor || (range > 0 && d72 < range));
  }
});
