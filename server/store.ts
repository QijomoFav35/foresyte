// Request codes (24 hours) and the public log of paid scans.
// With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set (free Upstash database, as TrueBill uses),
// both survive restarts and redeploys. Without them they live in memory, which is fine for local testing.
// If a code is lost, nothing breaks: the paid scan also accepts the market link directly.

import { newCode, type ScanRequest } from "../src/lib/codes.ts";

const DAY_S = 86_400;
const LOG_KEY = "foresyte:paid";
const LOG_MAX = 200;

const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "";
export const STORE_KIND = REDIS_URL && REDIS_TOKEN ? "upstash" : "memory";

async function redis(command: Array<string | number>): Promise<unknown> {
  const res = await fetch(REDIS_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${REDIS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(3000),
  });
  const body = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
  if (!res.ok || body.error) throw new Error(`Upstash: ${body.error ?? res.status}`);
  return body.result;
}

// ---- memory fallback ----
const memCodes = new Map<string, ScanRequest & { createdAt: number }>();
const memPaid: PaidScan[] = [];

export type PaidScan = { at: string; market: string; verdict: string; txHash: string | null; payer: string | null; network: string | null };

export async function saveRequest(req: ScanRequest): Promise<string> {
  const code = newCode();
  if (STORE_KIND === "upstash") {
    await redis(["SET", `foresyte:code:${code}`, JSON.stringify(req), "EX", DAY_S]);
  } else {
    memCodes.set(code, { ...req, createdAt: Date.now() });
    if (memCodes.size > 50_000) for (const [k, v] of memCodes) if (Date.now() - v.createdAt > DAY_S * 1000) memCodes.delete(k);
  }
  return code;
}

export async function getRequest(code: string): Promise<ScanRequest | null> {
  if (STORE_KIND === "upstash") {
    const raw = await redis(["GET", `foresyte:code:${code}`]).catch(() => null);
    try { return typeof raw === "string" ? (JSON.parse(raw) as ScanRequest) : null; } catch { return null; }
  }
  const r = memCodes.get(code);
  if (!r) return null;
  if (Date.now() - r.createdAt > DAY_S * 1000) { memCodes.delete(code); return null; }
  return r;
}

export async function recordPaid(entry: PaidScan): Promise<void> {
  if (STORE_KIND === "upstash") {
    await redis(["LPUSH", LOG_KEY, JSON.stringify(entry)]);
    await redis(["LTRIM", LOG_KEY, 0, LOG_MAX - 1]);
    return;
  }
  memPaid.unshift(entry);
  if (memPaid.length > LOG_MAX) memPaid.pop();
}

export async function paidScans(): Promise<PaidScan[]> {
  if (STORE_KIND === "upstash") {
    const raw = await redis(["LRANGE", LOG_KEY, 0, LOG_MAX - 1]).catch(() => []);
    return (Array.isArray(raw) ? raw : []).flatMap((s) => { try { return [JSON.parse(String(s)) as PaidScan]; } catch { return []; } });
  }
  return memPaid;
}

// ---- Agent watchlist: a Solana wallet + the buffer floor that should trigger an alert (30 days) ----
export type Watch = { id: string; wallet: string; minBufferPct: number; webhookUrl: string | null; createdAt: string; lastStatus?: string; lastCheckedAt?: string; lastAlertAt?: string; lastWebhook?: string | null };
const memWatch = new Map<string, Watch>();
const WATCH_TTL_S = 30 * DAY_S;

export async function saveWatch(w: Watch): Promise<void> {
  if (STORE_KIND === "upstash") {
    await redis(["SET", `foresyte:watch:${w.id}`, JSON.stringify(w), "EX", WATCH_TTL_S]);
    await redis(["SADD", "foresyte:watches", w.id]);
    return;
  }
  memWatch.set(w.id, w);
  if (memWatch.size > 20_000) memWatch.delete(memWatch.keys().next().value!);
}

export async function getWatch(id: string): Promise<Watch | null> {
  if (STORE_KIND === "upstash") {
    const raw = await redis(["GET", `foresyte:watch:${id}`]).catch(() => null);
    try { return typeof raw === "string" ? (JSON.parse(raw) as Watch) : null; } catch { return null; }
  }
  return memWatch.get(id) ?? null;
}

// Every armed watch, for the background checker. Expired ids are dropped from the set as they are found.
export async function listWatches(): Promise<Watch[]> {
  if (STORE_KIND === "upstash") {
    const ids = (await redis(["SMEMBERS", "foresyte:watches"]).catch(() => [])) as string[];
    const out: Watch[] = [];
    for (const id of (ids ?? []).slice(0, 200)) {
      const w = await getWatch(id);
      if (w) out.push(w); else await redis(["SREM", "foresyte:watches", id]).catch(() => {});
    }
    return out;
  }
  return [...memWatch.values()];
}

// ---- Live verdict feed: the latest perp checks, from visitors, agents and the server's own self-check ----
export type FeedItem = { at: string; source: "visitor" | "self-check" | "paid"; asset: string; side: string; leverage: number; collateralUsdc: number; verdict: string; headline: string; price: number; distance72hPct: number; range24hPct: number; guardPassed: boolean };
const FEED_KEY = "foresyte:feed";
const FEED_MAX = 40;
const memFeed: FeedItem[] = [];

export async function pushFeed(item: FeedItem): Promise<void> {
  if (STORE_KIND === "upstash") {
    await redis(["LPUSH", FEED_KEY, JSON.stringify(item)]);
    await redis(["LTRIM", FEED_KEY, 0, FEED_MAX - 1]);
    return;
  }
  memFeed.unshift(item);
  if (memFeed.length > FEED_MAX) memFeed.pop();
}

export async function readFeed(): Promise<FeedItem[]> {
  if (STORE_KIND === "upstash") {
    const raw = await redis(["LRANGE", FEED_KEY, 0, FEED_MAX - 1]).catch(() => []);
    return (Array.isArray(raw) ? raw : []).flatMap((s) => { try { return [JSON.parse(String(s)) as FeedItem]; } catch { return []; } });
  }
  return memFeed;
}
