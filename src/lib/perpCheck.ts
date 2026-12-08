// One call that ties the perp firewall together: live Jupiter market -> dual-venue guard -> risk ladder
// -> Polymarket CLOB hedge -> Predict pm-AMM hedge quote. Shared by the web server and the MCP tools.

import { Deadline } from "./http.ts";
import { fetchJupiterMarket, fetchJupiterWalletPositions, type WalletPosition } from "./jupiterPerps.ts";
import { fetchOracle, type OracleReading } from "./oracle.ts";
import { assessPerpWickRisk, formatStrikeMarketName, type PerpAssessment, type Side, type Verdict } from "./perpRisk.ts";
import { findCrossMarketHedge, type CrossHedge } from "./crossHedge.ts";
import { PM_AMM_PROGRAM_ID, quoteProposedHedge } from "./pmAmmHedge.ts";

export type PerpCheck = {
  verdict: Verdict;
  headline: string;
  assessment: PerpAssessment;
  oracle: OracleReading;
  hedges: {
    polymarket: CrossHedge | null;
    pmAmm: ReturnType<typeof quoteProposedHedge> & { programId: string; marketName: string; strike: number };
  };
  source: { jupiter: string; venues: string[] };
  checkedAt: string;
};

export function hedgeStakeFor(a: PerpAssessment): number {
  // Size the tail hedge to roughly 10% of collateral, between $5 and $250
  return Math.round(Math.min(250, Math.max(5, a.collateralUsdc * 0.1)));
}

export async function runPerpCheck(input: { asset: string; side: Side; collateralUsdc: number; leverage: number }, deadline = new Deadline(9000)): Promise<PerpCheck> {
  const asset = input.asset.toUpperCase();
  const market = await fetchJupiterMarket(asset, input.side, deadline);
  const [oracle, a] = await Promise.all([fetchOracle(asset, market.price, deadline), Promise.resolve(assessPerpWickRisk(market, input))]);

  let verdict = a.verdict;
  let headline = a.headline;
  if (!oracle.guardPassed) {
    verdict = "TRAP";
    headline = "Price check failed, stand down.";
    a.reasons.unshift(`Fail-closed price guard: ${oracle.reason}`);
  }
  const stake = hedgeStakeFor(a);
  const polymarket = await findCrossMarketHedge(asset, input.side, a.liqPrice.h72, stake, deadline).catch(() => null);
  const endTs = Math.floor(Date.now() / 1000) + 72 * 3600;
  const pm = quoteProposedHedge(a.initialPriceBps, stake);
  return {
    verdict,
    headline,
    assessment: a,
    oracle,
    hedges: {
      polymarket,
      pmAmm: { ...pm, programId: PM_AMM_PROGRAM_ID, marketName: formatStrikeMarketName(asset, input.side, a.hedgeStrike, endTs), strike: a.hedgeStrike },
    },
    source: { jupiter: "perps-api.jup.ag (Solana Mainnet)", venues: ["Binance book", "Coinbase spot"] },
    checkedAt: new Date().toISOString(),
  };
}

export type WalletScanRow = {
  position: Omit<WalletPosition, "raw">;
  verdict: Verdict;
  headline: string;
  distanceToLiqPct: number;
  distanceAfter72hPct: number;
  range24hPct: number;
  safeTopUpUsdc: number;
  alert: boolean;
};

export async function scanWallet(wallet: string, minBufferPct = 8, deadline = new Deadline(9000)): Promise<{ wallet: string; count: number; alerts: number; rows: WalletScanRow[]; checkedAt: string }> {
  const positions = await fetchJupiterWalletPositions(wallet, deadline);
  const rows: WalletScanRow[] = [];
  for (const p of positions) {
    if (!deadline.hasTimeFor(800)) break;
    const market = await fetchJupiterMarket(p.asset, p.side, deadline);
    const lev = Math.min(100, Math.max(1.1, p.leverage));
    const a = assessPerpWickRisk(market, { side: p.side, collateralUsdc: p.collateralUsd, leverage: lev });
    // Prefer Jupiter's own liquidation price for the live distance when it returns one
    const liveDist = p.liquidationPrice ? Math.abs(market.price - p.liquidationPrice) / market.price : a.distanceToLiqPct.now;
    const alert = watchAlert(liveDist, a.distanceToLiqPct.h72, a.range24hPct, minBufferPct);
    const { raw: _raw, ...position } = p;
    rows.push({ position, verdict: a.verdict, headline: a.headline, distanceToLiqPct: liveDist, distanceAfter72hPct: a.distanceToLiqPct.h72, range24hPct: a.range24hPct, safeTopUpUsdc: a.safeTopUpUsdc, alert });
  }
  return { wallet, count: positions.length, alerts: rows.filter((r) => r.alert).length, rows, checkedAt: new Date().toISOString() };
}

// Alert when the live buffer is under the trader's floor, or when 72h of borrow puts liquidation inside today's range.
export function watchAlert(liveDistance: number, distance72h: number, range24h: number, minBufferPct: number): boolean {
  return liveDistance * 100 < minBufferPct || (range24h > 0 && distance72h < range24h);
}
