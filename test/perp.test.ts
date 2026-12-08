import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessPerpWickRisk, barrierTouchProbability, computeLiquidationPrice, computeParkinsonVol, formatStrikeMarketName,
  normalCdf, parsePerpPrompt, MAX_LEVERAGE, type PerpMarket,
} from "../src/lib/perpRisk.ts";
import { evaluateOracleGuard } from "../src/lib/oracle.ts";
import { normalizeJupiterMarket, normalizeWalletPosition, MINTS } from "../src/lib/jupiterPerps.ts";
import { classifyBarrierMarket, isLiquidHedge, parseDollarStrike } from "../src/lib/crossHedge.ts";
import { watchAlert, hedgeStakeFor, scoreLivePosition, stopBeforeLiquidation } from "../src/lib/perpCheck.ts";
import { readFileSync } from "node:fs";

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

const SOL: PerpMarket = { asset: "SOL", price: 140, high24h: 146, low24h: 134, openFeePct: 0.06, borrowRatePctPerHour: 0.008, availableLiquidityUsd: 5_000_000 };

test("normalCdf matches known values", () => {
  close(normalCdf(0), 0.5, 1e-7);
  close(normalCdf(1.959964), 0.975, 1e-5);
  close(normalCdf(-1), 0.158655, 1e-5);
});

test("Parkinson vol is zero for a flat day and grows with the range", () => {
  assert.equal(computeParkinsonVol(100, 100), 0);
  assert.equal(computeParkinsonVol(0, 100), 0);
  close(computeParkinsonVol(110, 100), Math.log(1.1) / Math.sqrt(4 * Math.LN2));
  assert.ok(computeParkinsonVol(120, 100) > computeParkinsonVol(110, 100));
});

test("liquidation price for long sits below entry, short above", () => {
  const long = computeLiquidationPrice("LONG", 100, 1000, 100);
  const short = computeLiquidationPrice("SHORT", 100, 1000, 100);
  close(long, 100 * (1 - (100 - 1000 / MAX_LEVERAGE) / 1000));
  close(short, 100 * (1 + (100 - 1000 / MAX_LEVERAGE) / 1000));
});

test("borrow fees creep liquidation toward spot: now -> 24h -> 72h", () => {
  const a = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 15 });
  assert.ok(a.liqPrice.now < a.liqPrice.h24 && a.liqPrice.h24 < a.liqPrice.h72);
  assert.ok(a.distanceToLiqPct.now > a.distanceToLiqPct.h72);
  close(a.feesUsd.borrow72h, 500 * 15 * 0.00008 * 72);
  const s = assessPerpWickRisk(SOL, { side: "SHORT", collateralUsdc: 500, leverage: 15 });
  assert.ok(s.liqPrice.now > s.liqPrice.h24 && s.liqPrice.h24 > s.liqPrice.h72);
});

test("15x long inside the daily swing is a TRAP, 2x long is ALLOW", () => {
  assert.equal(assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 15 }).verdict, "TRAP");
  const safe = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 2 });
  assert.equal(safe.verdict, "ALLOW");
  assert.equal(safe.safeTopUpUsdc, 0);
});

test("safe top-up actually clears 1.5x the range at 72h", () => {
  const a = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 15 });
  assert.ok(a.safeTopUpUsdc > 0);
  const size = 500 * 15;
  const equity72 = 500 + a.safeTopUpUsdc - a.feesUsd.open - a.feesUsd.close - a.feesUsd.borrow72h;
  const dist = Math.abs(140 - computeLiquidationPrice("LONG", 140, size, equity72)) / 140;
  close(dist, 1.5 * a.range24hPct, 1e-9);
});

test("safe leverage cap passes its own test", () => {
  const a = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 15 });
  const b = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: a.safeLeverageCap });
  assert.notEqual(b.verdict, "TRAP");
  assert.ok(b.distanceToLiqPct.h72 >= 1.5 * b.range24hPct - 1e-9);
});

test("break-even moves against the trader by fees", () => {
  const l = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 100, leverage: 5 });
  const s = assessPerpWickRisk(SOL, { side: "SHORT", collateralUsdc: 100, leverage: 5 });
  assert.ok(l.allInBreakEven24h > 140 && s.allInBreakEven24h < 140);
});

test("thin pool liquidity downgrades ALLOW to CAUTION", () => {
  const a = assessPerpWickRisk({ ...SOL, availableLiquidityUsd: 100 }, { side: "LONG", collateralUsdc: 500, leverage: 2 });
  assert.equal(a.verdict, "CAUTION");
  assert.equal(a.liquidityOk, false);
});

test("rejects bad leverage and collateral", () => {
  assert.throws(() => assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 0, leverage: 5 }));
  assert.throws(() => assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 10, leverage: 250 }));
});

test("barrier touch probability is monotone: closer barrier, longer horizon, higher vol", () => {
  const near = barrierTouchProbability(100, 97, 0.04, 24);
  const far = barrierTouchProbability(100, 90, 0.04, 24);
  assert.ok(near > far);
  assert.ok(barrierTouchProbability(100, 95, 0.04, 72) > barrierTouchProbability(100, 95, 0.04, 24));
  assert.ok(barrierTouchProbability(100, 95, 0.08, 24) > barrierTouchProbability(100, 95, 0.04, 24));
  assert.equal(barrierTouchProbability(100, 95, 0, 24), 0);
  assert.ok(barrierTouchProbability(100, 100, 0.04, 24) <= 1);
});

test("initialPriceBps is clamped to [500, 9500]", () => {
  const trap = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 50 });
  const safe = assessPerpWickRisk({ ...SOL, high24h: 140.5, low24h: 139.5 }, { side: "LONG", collateralUsdc: 500, leverage: 1.5 });
  assert.ok(trap.initialPriceBps <= 9500 && trap.initialPriceBps >= 500);
  assert.equal(safe.initialPriceBps, 500);
});

test("parsePerpPrompt reads chat prompts", () => {
  assert.deepEqual(parsePerpPrompt("SOL 15x long $500"), { asset: "SOL", side: "LONG", leverage: 15, collateralUsdc: 500 });
  assert.deepEqual(parsePerpPrompt("short btc 20x 1,000"), { asset: "BTC", side: "SHORT", leverage: 20, collateralUsdc: 1000 });
  assert.equal(parsePerpPrompt("https://polymarket.com/event/x"), null);
});

test("strike market name fits the 32-byte pm-AMM limit", () => {
  const n = formatStrikeMarketName("BTC", "LONG", 91234.5, 1_800_000_000);
  assert.ok(Buffer.byteLength(n) <= 32);
  assert.match(n, /^BTC below \$91235/);
});

test("oracle guard passes when venues agree", () => {
  const r = evaluateOracleGuard("SOL", { bid: 139.99, ask: 140.01 }, 140.02, 140.0, 0, 5_000);
  assert.equal(r.guardPassed, true);
  close(r.mid!, (140 + 140.02) / 2);
});

test("oracle guard fails closed on stale data, divergence, missing venue, or Jupiter drift", () => {
  assert.equal(evaluateOracleGuard("SOL", { bid: 139.99, ask: 140.01 }, 140, 140, 0, 61_000).guardPassed, false);
  assert.equal(evaluateOracleGuard("SOL", { bid: 139.99, ask: 140.01 }, 142.0, 140, 0, 1000).guardPassed, false);
  assert.equal(evaluateOracleGuard("SOL", null, 140, 140, 0, 1000).guardPassed, false);
  assert.equal(evaluateOracleGuard("SOL", { bid: 139.99, ask: 140.01 }, 140, 143, 0, 1000).guardPassed, false);
});

test("Jupiter market normalization reads numeric strings and picks the side's borrow rate", () => {
  const stats = { price: "140.5", priceHigh24H: "146", priceLow24H: "134", priceChange24H: "1.2", volume: "1" };
  const pool = { longBorrowRatePercent: "0.0081", shortBorrowRatePercent: "0.0123", openFeePercent: "0.06", longAvailableLiquidity: "5000000", shortAvailableLiquidity: "300" };
  const l = normalizeJupiterMarket("SOL", "LONG", stats, pool);
  const s = normalizeJupiterMarket("SOL", "SHORT", stats, pool);
  assert.equal(l.price, 140.5);
  assert.equal(l.borrowRatePctPerHour, 0.0081);
  assert.equal(s.borrowRatePctPerHour, 0.0123);
  assert.equal(s.availableLiquidityUsd, 300);
  assert.throws(() => normalizeJupiterMarket("SOL", "LONG", {}, pool));
});

test("wallet position normalization maps mint to asset and drops junk", () => {
  const p = normalizeWalletPosition({ marketMint: MINTS.SOL, side: "long", size: "1500", collateral: "100", entryPrice: "140", liquidationPrice: "131.2" });
  assert.equal(p?.asset, "SOL");
  assert.equal(p?.side, "LONG");
  close(p!.leverage, 15);
  assert.equal(normalizeWalletPosition({ side: "long" }), null);
});

test("Polymarket dollar strikes and barrier direction", () => {
  assert.equal(parseDollarStrike("Will Solana dip to $120 in December?"), 120);
  assert.equal(parseDollarStrike("Will Bitcoin reach $150k by Dec 31?"), 150_000);
  assert.equal(parseDollarStrike("Will ETH hit $3,250.50?"), 3250.5);
  assert.equal(parseDollarStrike("Will SOL flip ETH?"), null);
  assert.equal(classifyBarrierMarket("Will Solana dip to $120 in December?"), "down");
  assert.equal(classifyBarrierMarket("Will Bitcoin reach $150k by Dec 31?"), "up");
  assert.equal(classifyBarrierMarket("Who wins the election?"), null);
});

test("watchlist alert triggers on a thin buffer or a 72h buffer inside the daily range", () => {
  assert.equal(watchAlert(0.05, 0.05, 0.03, 8), true);
  assert.equal(watchAlert(0.12, 0.05, 0.08, 8), true);
  assert.equal(watchAlert(0.12, 0.11, 0.08, 8), false);
});

test("hedge stake is 10% of collateral, between $5 and $250", () => {
  const a = assessPerpWickRisk(SOL, { side: "LONG", collateralUsdc: 500, leverage: 15 });
  assert.equal(hedgeStakeFor(a), 50);
  assert.equal(hedgeStakeFor({ ...a, collateralUsdc: 10 }), 5);
  assert.equal(hedgeStakeFor({ ...a, collateralUsdc: 1e6 }), 250);
});

test("dust books and heavy slippage are not offered as hedges", () => {
  assert.equal(isLiquidHedge(0.002, 0.0012), false); // 0.2 cent fill
  assert.equal(isLiquidHedge(0.30, 0.20), false); // 50% slippage
  assert.equal(isLiquidHedge(null, 0.2), false);
  assert.equal(isLiquidHedge(0.22, 0.20), true); // 10% slippage at 22 cents
});

test("a position eaten by fees is liquidatable at entry, not on the other side of it (property-test regression)", () => {
  // found by test/perp.property.test.ts: 99x short where 72h of borrow passes maintenance
  const m: PerpMarket = { asset: "BTC", price: 75249.25, high24h: 76000, low24h: 74000, openFeePct: 0.06, borrowRatePctPerHour: 0.015, availableLiquidityUsd: null };
  const a = assessPerpWickRisk(m, { side: "SHORT", collateralUsdc: 21292.72, leverage: 99.49 });
  assert.equal(a.liqPrice.h72, 75249.25);
  assert.equal(a.distanceToLiqPct.h72, 0);
  assert.equal(a.verdict, "TRAP");
  assert.ok(a.touchProbability.h72 > 0.9999);
});

// A real Jupiter Perps response (Solana Mainnet, Dec 8 2026): a $144,591 SOL short with a stop-loss.
const REAL = JSON.parse(readFileSync(new URL("./fixtures/jupiter-position-short.json", import.meta.url), "utf8"));

test("real Jupiter position: dollar amounts come from the decimals, not the 6-decimal integers", () => {
  const p = normalizeWalletPosition(REAL.dataList[0])!;
  assert.equal(p.asset, "SOL");
  assert.equal(p.side, "SHORT");
  assert.equal(p.sizeUsd, 144591.66);
  assert.equal(p.collateralUsd, 9286.47);
  assert.equal(p.leverage, 15.57);
  assert.equal(p.liquidationPrice, 64.1);
  assert.equal(p.markPrice, 59.64);
  assert.equal(p.stopLossPrice, 60.2);
  assert.equal(p.borrowFeesUsd, 4.1);
});

test("real Jupiter position: integer-only amounts are divided by 1e6", () => {
  const raw = { ...REAL.dataList[0] };
  delete raw.size; delete raw.collateral;
  const p = normalizeWalletPosition(raw)!;
  close(p.sizeUsd, 144591.663325);
  close(p.collateralUsd, 9286.46862);
});

test("real Jupiter position: scored from Jupiter's own liquidation price, stop-loss noticed", () => {
  const p = normalizeWalletPosition(REAL.dataList[0])!;
  const market: PerpMarket = { asset: "SOL", price: 59.64, high24h: 61.6, low24h: 58.5, openFeePct: 0.06, borrowRatePctPerHour: 0.0014, availableLiquidityUsd: null };
  const a = assessPerpWickRisk(market, { side: "SHORT", collateralUsdc: p.collateralUsd, leverage: p.leverage });
  const r = scoreLivePosition(p, 59.64, a);
  close(r.distanceToLiqPct, (64.1 - 59.64) / 59.64);
  assert.ok(r.distanceAfter72hPct <= r.distanceToLiqPct);
  assert.equal(r.stopLossFirst, true);
  assert.match(r.headline, /Stop-loss at \$60.2 fires before liquidation/);
  // safe top-up is sized in real dollars for a $144k position, not billions
  assert.ok(r.safeTopUpUsdc < 100_000);
});

test("stop-loss ordering for longs and shorts", () => {
  assert.equal(stopBeforeLiquidation("SHORT", 59.64, 60.2, 64.1), true);
  assert.equal(stopBeforeLiquidation("SHORT", 59.64, 65, 64.1), false);
  assert.equal(stopBeforeLiquidation("LONG", 60, 57, 55), true);
  assert.equal(stopBeforeLiquidation("LONG", 60, 54, 55), false);
  assert.equal(stopBeforeLiquidation("LONG", 60, null, 55), false);
});

test("a position already past Jupiter's liquidation price reads 0% away, not a positive buffer", () => {
  const p = normalizeWalletPosition({ ...REAL.dataList[0], liquidationPrice: "59.00" })!;
  const market: PerpMarket = { asset: "SOL", price: 59.64, high24h: 61.6, low24h: 58.5, openFeePct: 0.06, borrowRatePctPerHour: 0.0014, availableLiquidityUsd: null };
  const a = assessPerpWickRisk(market, { side: "SHORT", collateralUsdc: p.collateralUsd, leverage: p.leverage });
  const r = scoreLivePosition(p, 59.64, a);
  assert.equal(r.distanceToLiqPct, 0);
  assert.equal(r.verdict, "TRAP");
});
