import { test } from "node:test";
import assert from "node:assert/strict";
import { decideSettlement, parseBinanceKlines, parseCoinbaseCandles, touchedStrike, type Candle } from "../src/lib/settle.ts";

const S = 1_800_000_000; // window start
const E = S + 600; // 10 minutes
const flat = (low: number, high: number, n = 10, from = S): Candle[] => Array.from({ length: n }, (_, i) => ({ t: from + i * 60, low, high }));

test("touch: a long's hedge resolves YES only if a low reached the strike inside the window", () => {
  const c = flat(59, 60);
  c[4] = { t: S + 240, low: 55.2, high: 59.5 };
  assert.equal(touchedStrike("below", 55.3, c, S, E).touched, true);
  assert.equal(touchedStrike("below", 55.1, c, S, E).touched, false);
  // a wick before the window opened does not count
  assert.equal(touchedStrike("below", 55.3, [{ t: S - 600, low: 50, high: 60 }, ...flat(59, 60)], S, E).touched, false);
});

test("touch: a short's hedge resolves YES on a high", () => {
  const c = flat(59, 60);
  c[2] = { t: S + 120, low: 59, high: 64.2 };
  assert.equal(touchedStrike("above", 64.1, c, S, E).touched, true);
  assert.equal(touchedStrike("above", 64.3, c, S, E).touched, false);
});

test("settlement: both venues agree", () => {
  const b = flat(59, 60), c = flat(59.01, 60.01);
  assert.equal(decideSettlement("below", 55.3, b, c, S, E).outcome, "NO");
  b[3] = { t: S + 180, low: 55, high: 59 }; c[3] = { t: S + 180, low: 55.1, high: 59 };
  assert.equal(decideSettlement("below", 55.3, b, c, S, E).outcome, "YES");
});

test("settlement refuses when venues disagree", () => {
  const b = flat(59, 60), c = flat(59, 60);
  b[3] = { t: S + 180, low: 55, high: 59 }; // only Binance wicked
  const s = decideSettlement("below", 55.3, b, c, S, E);
  assert.equal(s.outcome, "REFUSE");
  assert.match((s as any).reason, /disagree/);
});

test("settlement refuses when a venue is missing most of the window", () => {
  const s = decideSettlement("below", 55.3, flat(59, 60), flat(59, 60, 3), S, E);
  assert.equal(s.outcome, "REFUSE");
  assert.match((s as any).reason, /not enough candles/);
});

test("candle parsers read Binance klines and Coinbase candles", () => {
  const b = parseBinanceKlines([[S * 1000, "59.1", "59.9", "58.8", "59.5", "100"], "junk"]);
  assert.deepEqual(b, [{ t: S, high: 59.9, low: 58.8 }]);
  const c = parseCoinbaseCandles([[S + 60, 58.7, 59.8, 59, 59.5, 10], [S, 58.8, 59.9, 59.1, 59.5, 10]]);
  assert.deepEqual(c.map((x) => x.t), [S, S + 60]);
  assert.equal(c[0]!.low, 58.8);
});
