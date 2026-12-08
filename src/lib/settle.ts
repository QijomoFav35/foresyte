// Settling a liquidation hedge: did price touch the strike during the market window?
// Two venues' 1-minute candles must agree, the same fail-closed rule as the pre-trade price guard.
// A long's hedge ("SOL below $X") resolves YES if any candle's low reached X; a short's ("above $X") if any high did.


export type Candle = { t: number; low: number; high: number }; // t = candle open, unix seconds
export type Touch = { touched: boolean; extreme: number | null; candles: number };
export type Settlement =
  | { outcome: "YES" | "NO"; binance: Touch; coinbase: Touch }
  | { outcome: "REFUSE"; reason: string; binance: Touch | null; coinbase: Touch | null };

export function touchedStrike(direction: "below" | "above", strike: number, candles: Candle[], startTs: number, endTs: number): Touch {
  const inWindow = candles.filter((c) => c.t + 60 > startTs && c.t < endTs && c.low > 0 && c.high >= c.low);
  if (inWindow.length === 0) return { touched: false, extreme: null, candles: 0 };
  const extreme = direction === "below" ? Math.min(...inWindow.map((c) => c.low)) : Math.max(...inWindow.map((c) => c.high));
  return { touched: direction === "below" ? extreme <= strike : extreme >= strike, extreme, candles: inWindow.length };
}

// Both venues must cover most of the window and agree on the outcome; anything else refuses to resolve.
export function decideSettlement(direction: "below" | "above", strike: number, binance: Candle[], coinbase: Candle[], startTs: number, endTs: number): Settlement {
  const minutes = Math.max(1, Math.ceil((endTs - startTs) / 60));
  const need = Math.max(1, Math.floor(minutes * 0.8));
  const b = touchedStrike(direction, strike, binance, startTs, endTs);
  const c = touchedStrike(direction, strike, coinbase, startTs, endTs);
  if (b.candles < need || c.candles < need) return { outcome: "REFUSE", reason: `not enough candles to cover the window (Binance ${b.candles}, Coinbase ${c.candles}, need ${need})`, binance: b, coinbase: c };
  if (b.touched !== c.touched) return { outcome: "REFUSE", reason: `venues disagree: Binance ${b.touched ? "touched" : "did not touch"}, Coinbase ${c.touched ? "touched" : "did not touch"} $${strike}`, binance: b, coinbase: c };
  return { outcome: b.touched ? "YES" : "NO", binance: b, coinbase: c };
}

export function parseBinanceKlines(raw: unknown): Candle[] {
  return (Array.isArray(raw) ? raw : []).flatMap((k: any) => (Array.isArray(k) ? [{ t: Math.floor(Number(k[0]) / 1000), high: Number(k[2]), low: Number(k[3]) }] : []))
    .filter((c) => Number.isFinite(c.t) && c.low > 0 && c.high > 0);
}

export function parseCoinbaseCandles(raw: unknown): Candle[] {
  // Coinbase Exchange: [time, low, high, open, close, volume], newest first
  return (Array.isArray(raw) ? raw : []).flatMap((k: any) => (Array.isArray(k) ? [{ t: Number(k[0]), low: Number(k[1]), high: Number(k[2]) }] : []))
    .filter((c) => Number.isFinite(c.t) && c.low > 0 && c.high > 0)
    .sort((a, b) => a.t - b.t);
}

const PAIRS: Record<string, { binance: string; coinbase: string }> = {
  SOL: { binance: "SOLUSDT", coinbase: "SOL-USD" },
  BTC: { binance: "BTCUSDT", coinbase: "BTC-USD" },
  ETH: { binance: "ETHUSDT", coinbase: "ETH-USD" },
};

// Candle downloads get their own patience: 10 s per try, three tries, Binance's backup hosts.
async function fetchJsonPatient(urls: string[], tries = 3): Promise<unknown> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    for (const url of urls) {
      try {
        const r = await fetch(url, { headers: { accept: "application/json", "user-agent": "foresyte-settle" }, signal: AbortSignal.timeout(10_000) });
        if (r.ok) return await r.json();
        last = new Error(`${new URL(url).host} answered HTTP ${r.status}`);
      } catch (e) { last = e; }
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  throw last instanceof Error ? last : new Error("candle source did not answer");
}

export async function fetchWindowCandles(asset: string, startTs: number, endTs: number) {
  const p = PAIRS[asset];
  if (!p) throw new Error(`no candle source for ${asset}`);
  const q = `symbol=${p.binance}&interval=1m&startTime=${(startTs - 60) * 1000}&endTime=${endTs * 1000}&limit=1000`;
  const [b, c] = await Promise.all([
    fetchJsonPatient(["https://data-api.binance.vision", "https://api.binance.com", "https://api.binance.us"].map((h) => `${h}/api/v3/klines?${q}`)),
    fetchJsonPatient([`https://api.exchange.coinbase.com/products/${p.coinbase}/candles?granularity=60&start=${new Date((startTs - 60) * 1000).toISOString()}&end=${new Date(endTs * 1000).toISOString()}`]),
  ]);
  return { binance: parseBinanceKlines(b), coinbase: parseCoinbaseCandles(c) };
}
