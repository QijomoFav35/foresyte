// Predict pm-AMM (GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y) liquidation tail-hedge.
// Pricing: P = Phi((y - x) / L_eff), L_eff = L0 * sqrt(T - t) (Paradigm pm-AMM, Moallemi & Robinson 2024).
// Reserves are rescaled to `now` before quoting and the 2% swap fee comes off the USDC leg,
// otherwise the on-chain swap fails with SlippageExceeded (6007).

import { pmAmm, pmAmmMath, web3 } from "./solanaDeps.ts";
import { rpcUrl } from "./splGuard.ts";

export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const PM_AMM_USDC_DEVNET = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const PM_AMM_USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SWAP_FEE = 0.02;
export const MARKETS_TIMEOUT_MS = 2500;

// ---------- pure math (tested) ----------

export function effectiveLiquidity(lZero: number, endTs: number, nowTs: number): number {
  return lZero * Math.sqrt(Math.max(endTs - nowTs, 1));
}

export type PmQuote = {
  side: "yes" | "no";
  amountInUsdc: number;
  feeUsdc: number;
  priceBefore: number;
  priceAfter: number;
  sharesOut: number;
  avgPrice: number;
  payoutIfHit: number;
  payoutMultiple: number;
  minOutputRaw: string;
  slippageBps: number;
};

// Reserves and L0 in 6-decimal micro-units. amountInUsdc in human USDC.
// Stored reserves are as of the market's last accrual. The program rescales them to now before a swap:
// reserves * L_eff(now) / L_eff(lastAccrual) = reserves * sqrt((T - now) / (T - lastAccrual)). Price is unchanged.
export function rescaleReserves(reserveYes: number, reserveNo: number, endTs: number, lastAccrualTs: number, nowTs: number) {
  const r = Math.sqrt(Math.max(endTs - nowTs, 1) / Math.max(endTs - lastAccrualTs, 1));
  return { reserveYes: reserveYes * r, reserveNo: reserveNo * r, ratio: r };
}

export function quoteSwap(
  reserveYes: number,
  reserveNo: number,
  lZero: number,
  endTs: number,
  nowTs: number,
  amountInUsdc: number,
  side: "yes" | "no",
  slippageBps = 100,
  lastAccrualTs: number = nowTs,
): PmQuote {
  const m = pmAmmMath();
  const lEff = effectiveLiquidity(lZero, endTs, nowTs);
  ({ reserveYes, reserveNo } = rescaleReserves(reserveYes, reserveNo, endTs, lastAccrualTs, nowTs));
  const inRaw = amountInUsdc * 1e6;
  const net = inRaw * (1 - SWAP_FEE);
  const before = m.priceFromReserves(reserveYes, reserveNo, lEff);
  const est = m.estimateSwapOutput(reserveYes, reserveNo, lEff, net, side);
  const out = est.output / 1e6;
  const minOut = Math.floor(est.output * (1 - slippageBps / 10_000));
  return {
    side,
    amountInUsdc,
    feeUsdc: amountInUsdc * SWAP_FEE,
    priceBefore: side === "yes" ? before : 1 - before,
    priceAfter: side === "yes" ? est.priceAfter : 1 - est.priceAfter,
    sharesOut: out,
    avgPrice: out > 0 ? amountInUsdc / out : 0,
    payoutIfHit: out,
    payoutMultiple: amountInUsdc > 0 ? out / amountInUsdc : 0,
    minOutputRaw: String(Math.max(0, minOut)),
    slippageBps,
  };
}

// A fresh market seeded at `initialPriceBps` with `depositUsdc` of liquidity: reserves such that
// P = Phi((y - x)/L_eff) equals the seed and pool value V(P) = L_eff * phi(Phi^-1(P)) equals the deposit.
export function seededReserves(initialPriceBps: number, depositUsdc: number, durationSecs: number) {
  const m = pmAmmMath();
  const p = initialPriceBps / 10_000;
  const u = m.phiInv(p);
  const lEff = (depositUsdc * 1e6) / m.phi(u);
  const lZero = lEff / Math.sqrt(durationSecs);
  // Invariant on the curve: x = lEff*(u*Phi(u) + phi(u) - u), y = lEff*(u*Phi(u) + phi(u)) gives P = Phi(u)
  const y = lEff * (u * m.capitalPhi(u) + m.phi(u));
  const x = y - u * lEff;
  return { reserveYes: x, reserveNo: y, lZero, lEff };
}

// Quote a hedge on a market that does not exist yet, seeded from Foresyte's liquidation probability.
export function quoteProposedHedge(initialPriceBps: number, hedgeUsdc: number, depositUsdc = 250, durationSecs = 72 * 3600): PmQuote & { seedPriceBps: number; depositUsdc: number; durationSecs: number } {
  const r = seededReserves(initialPriceBps, depositUsdc, durationSecs);
  const now = 1_000_000;
  const q = quoteSwap(r.reserveYes, r.reserveNo, r.lZero, now + durationSecs, now, hedgeUsdc, "yes");
  return { ...q, seedPriceBps: initialPriceBps, depositUsdc, durationSecs };
}

// Full cover: the USDC to spend so the YES payout equals what a liquidation loses (the collateral).
// Each YES pays $1 if the level is hit, so the target is `coverUsdc` YES shares. Binary search on the curve,
// 2% fee included. The pool is assumed to hold `depositUsdc` of liquidity (default: twice the cover).
export function fullCoverHedge(initialPriceBps: number, coverUsdc: number, depositUsdc = Math.max(250, coverUsdc * 2), durationSecs = 72 * 3600) {
  if (!(coverUsdc > 0)) throw new Error("cover must be positive");
  const quote = (usdc: number) => quoteProposedHedge(initialPriceBps, usdc, depositUsdc, durationSecs);
  let lo = 0, hi = coverUsdc; // spending the whole cover always buys at least that many shares at any price below $1
  if (quote(hi).sharesOut < coverUsdc) return { reachable: false as const, coverUsdc, depositUsdc, maxSharesForCover: quote(hi).sharesOut };
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (quote(mid).sharesOut >= coverUsdc) hi = mid; else lo = mid;
  }
  const q = quote(hi);
  return { reachable: true as const, coverUsdc, depositUsdc, costUsdc: hi, sharesOut: q.sharesOut, avgPrice: q.avgPrice, costPctOfCover: hi / coverUsdc, priceBefore: q.priceBefore, priceAfter: q.priceAfter };
}

// ---------- chain (devnet by default; same program id on mainnet) ----------

function client(network: "devnet" | "mainnet") {
  const { PmAmmClient } = pmAmm();
  const conn = new web3.Connection(rpcUrl(network), "confirmed");
  return PmAmmClient.readOnly(conn, new web3.PublicKey(PM_AMM_PROGRAM_ID), new web3.PublicKey(network === "devnet" ? PM_AMM_USDC_DEVNET : PM_AMM_USDC_MAINNET));
}

const toNum = (v: any): number => {
  const m = pmAmmMath();
  try { return m.i80f48ToNumber(v); } catch { return Number(v?.toString?.() ?? v); }
};

export type LiveMarket = { pubkey: string; name: string; endTs: number; priceYes: number; resolved: boolean; reserveYes: number; reserveNo: number; lZero: number };

function decodeName(n: number[] | string): string {
  if (typeof n === "string") return n;
  return Buffer.from(n.filter((b) => b !== 0)).toString("utf8");
}

// Markets created by scripts/devnet-hedge-market.ts, fetched by address and shown first.
export const FEATURED_MARKETS = (process.env.PM_AMM_FEATURED || "6eWT2hS14GxHzhvx5y8yo7RdaTJjptZ7dRtZ1E3B7vvX").split(",").map((x) => x.trim()).filter(Boolean);

export async function fetchFeaturedMarkets(network: "devnet" | "mainnet" = "devnet"): Promise<(LiveMarket & { featured: true })[]> {
  const c = client(network);
  const now = Math.floor(Date.now() / 1000);
  const m = pmAmmMath();
  const out: (LiveMarket & { featured: true })[] = [];
  for (const addr of FEATURED_MARKETS) {
    const timeout = new Promise<null>((res) => setTimeout(() => res(null), MARKETS_TIMEOUT_MS));
    const a: any = await Promise.race([c.fetchMarket(new web3.PublicKey(addr)).catch(() => null), timeout]);
    if (!a) continue;
    const endTs = Number(a.endTs.toString());
    if (a.resolved || endTs <= now) continue;
    const lZero = toNum(a.lZero);
    const { reserveYes, reserveNo } = rescaleReserves(toNum(a.reserveYes), toNum(a.reserveNo), endTs, Number(a.lastAccrualTs.toString()), now);
    const lEff = effectiveLiquidity(lZero, endTs, now);
    out.push({ pubkey: addr, name: decodeName(a.name), endTs, resolved: false, reserveYes, reserveNo, lZero, priceYes: lEff > 0 ? m.priceFromReserves(reserveYes, reserveNo, lEff) : 0.5, featured: true });
  }
  return out;
}

export async function listOpenMarkets(network: "devnet" | "mainnet" = "devnet"): Promise<LiveMarket[]> {
  const c = client(network);
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("pm-AMM markets did not load in 2.5 s.")), MARKETS_TIMEOUT_MS));
  const all = (await Promise.race([c.fetchAllMarkets(443), timeout])) as { publicKey: any; account: any }[];
  const now = Math.floor(Date.now() / 1000);
  const m = pmAmmMath();
  return all
    .map(({ publicKey, account: a }) => {
      const endTs = Number(a.endTs.toString());
      const lZero = toNum(a.lZero);
      const { reserveYes, reserveNo } = rescaleReserves(toNum(a.reserveYes), toNum(a.reserveNo), endTs, Number(a.lastAccrualTs.toString()), now);
      const lEff = effectiveLiquidity(lZero, endTs, now);
      return { pubkey: publicKey.toBase58(), name: decodeName(a.name), endTs, resolved: !!a.resolved, reserveYes, reserveNo, lZero, priceYes: lEff > 0 ? m.priceFromReserves(reserveYes, reserveNo, lEff) : 0.5 };
    })
    .filter((x) => !x.resolved && x.endTs > now);
}

// The chain's clock, which the program uses to rescale liquidity. It can differ from this machine's clock by tens
// of seconds; in a market lasting minutes that is enough to trip SlippageExceeded.
export async function chainNow(connection: any): Promise<number> {
  const slot = await connection.getSlot("confirmed");
  const t = await connection.getBlockTime(slot);
  if (typeof t !== "number") throw new Error("no block time");
  return t;
}

export async function buildSwapTransaction(args: {
  user: string;
  market: string;
  side: "yes" | "no";
  amountUsdc: number;
  slippageBps?: number;
  network?: "devnet" | "mainnet";
  nowTs?: number; // quote time; pass the chain's clock for short markets (see chainNow)
}) {
  const network = args.network ?? "devnet";
  const sdk = pmAmm();
  const spl = (await import("./solanaDeps.ts")).splToken();
  const c = client(network);
  const user = new web3.PublicKey(args.user);
  const market = new web3.PublicKey(args.market);
  const m = await c.fetchMarket(market);
  if (!m) throw new Error("That pm-AMM market was not found.");
  const now = args.nowTs ?? (await chainNow(c.connection).catch(() => Math.floor(Date.now() / 1000)));
  const endTs = Number(m.endTs.toString());
  if (m.resolved || endTs <= now) throw new Error("That market is closed.");
  const q = quoteSwap(toNum(m.reserveYes), toNum(m.reserveNo), toNum(m.lZero), endTs, now, args.amountUsdc, args.side, args.slippageBps ?? 100, Number(m.lastAccrualTs.toString()));

  const mint = m.collateralMint;
  const ata = (owner: any, mintPk: any, offCurve = false) => spl.getAssociatedTokenAddressSync(mintPk, owner, offCurve);
  const idem = (owner: any, mintPk: any, offCurve = false) =>
    spl.createAssociatedTokenAccountIdempotentInstruction(user, ata(owner, mintPk, offCurve), owner, mintPk);

  const pre = [
    web3.ComputeBudgetProgram.setComputeUnitLimit({ units: sdk.CU?.HEAVY ?? 1_400_000 }),
    idem(user, c.yesMint(market)), // ix.swap needs BOTH outcome ATAs to exist
    idem(user, c.noMint(market)),
    idem(user, mint),
    idem(new web3.PublicKey(sdk.PROTOCOL_DAO?.toString?.() ?? sdk.PROTOCOL_DAO), mint, true),
  ];
  if (!m.authority.equals(user)) pre.push(idem(m.authority, mint, true));
  const ix = await c.ix.swap({
    signer: user,
    market,
    direction: args.side === "yes" ? "usdcToYes" : "usdcToNo",
    amountIn: Math.round(args.amountUsdc * 1e6),
    minOutput: Number(q.minOutputRaw),
    creatorAuthority: m.authority,
    collateralMint: mint,
  });
  const { blockhash } = await c.connection.getLatestBlockhash("confirmed");
  const tx = new web3.Transaction({ feePayer: user, recentBlockhash: blockhash }).add(...pre, ix);
  const wire = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  return { network, market: args.market, quote: q, instructions: tx.instructions.length, wireSizeBytes: wire.length, maxTxBytes: 1232, txBase64: wire.toString("base64") };
}
