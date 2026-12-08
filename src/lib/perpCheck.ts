// One call that ties the perp firewall together: live Jupiter market -> dual-venue guard -> risk ladder
// -> Polymarket CLOB hedge -> Predict pm-AMM hedge quote. Shared by the web server and the MCP tools.

import { Deadline } from "./http.ts";
import { fetchJupiterMarket, fetchJupiterWalletPositions, type WalletPosition } from "./jupiterPerps.ts";
import { fetchOracle, type OracleReading } from "./oracle.ts";
import { assessPerpWickRisk, formatStrikeMarketName, SWING_MULTIPLE, type PerpAssessment, type Side, type Verdict } from "./perpRisk.ts";
import { findCrossMarketHedge, type CrossHedge } from "./crossHedge.ts";
import { fullCoverHedge, PM_AMM_PROGRAM_ID, quoteProposedHedge } from "./pmAmmHedge.ts";

export type PerpCheck = {
  verdict: Verdict;
  headline: string;
  assessment: PerpAssessment;
  oracle: OracleReading;
  hedges: {
    polymarket: CrossHedge | null;
    pmAmm: ReturnType<typeof quoteProposedHedge> & { programId: string; marketName: string; strike: number; fullCover: ReturnType<typeof fullCoverHedge> };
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
      pmAmm: { ...pm, programId: PM_AMM_PROGRAM_ID, marketName: formatStrikeMarketName(asset, input.side, a.hedgeStrike, endTs), strike: a.hedgeStrike, fullCover: fullCoverHedge(a.initialPriceBps, a.collateralUsdc) },
    },
    source: { jupiter: "perps-api.jup.ag (Solana Mainnet)", venues: ["Binance book", "Coinbase spot"] },
    checkedAt: new Date().toISOString(),
  };
}

// Does the stop-loss trigger before liquidation? Long: liquidation < stop < price. Short: price < stop < liquidation.
export function stopBeforeLiquidation(side: Side, price: number, stop: number | null, liq: number | null): boolean {
  if (!stop || !liq) return false;
  return side === "LONG" ? liq < stop && stop < price : price < stop && stop < liq;
}

export type WalletScanRow = {
  position: Omit<WalletPosition, "raw">;
  verdict: Verdict;
  headline: string;
  distanceToLiqPct: number;
  distanceAfter72hPct: number;
  range24hPct: number;
  safeTopUpUsdc: number;
  stopLossFirst: boolean;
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
    const r = scoreLivePosition(p, market.price, a);
    const alert = watchAlert(r.distanceToLiqPct, r.distanceAfter72hPct, a.range24hPct, minBufferPct);
    const { raw: _raw, ...position } = p;
    rows.push({ position, verdict: r.verdict, headline: r.headline, distanceToLiqPct: r.distanceToLiqPct, distanceAfter72hPct: r.distanceAfter72hPct, range24hPct: a.range24hPct, safeTopUpUsdc: r.safeTopUpUsdc, stopLossFirst: r.stopLossFirst, alert });
  }
  return { wallet, count: positions.length, alerts: rows.filter((r) => r.alert).length, rows, checkedAt: new Date().toISOString() };
}

// Score an open position from Jupiter's own liquidation price. The model supplies only how far borrow creeps
// it over 72h and today's swing. Distance is signed toward the loss: 0 means at or past liquidation.
export function scoreLivePosition(p: WalletPosition, price: number, a: PerpAssessment) {
  const towardLoss = (liq: number) => Math.max(0, (p.side === "LONG" ? price - liq : liq - price) / price);
  const live = p.liquidationPrice ? towardLoss(p.liquidationPrice) : a.distanceToLiqPct.now;
  const creep = Math.max(0, a.distanceToLiqPct.now - a.distanceToLiqPct.h72);
  const after72 = Math.max(0, live - creep);
  const need = SWING_MULTIPLE * a.range24hPct;
  // one more USDC of collateral moves liquidation about 1/size of the price further away
  const safeTopUpUsdc = Math.max(0, (need - after72) * p.sizeUsd);
  const stopLossFirst = stopBeforeLiquidation(p.side, price, p.stopLossPrice, p.liquidationPrice);
  const verdict: Verdict = after72 < a.range24hPct ? "TRAP" : after72 < need ? "CAUTION" : "ALLOW";
  const headline = (verdict === "TRAP" ? "Liquidation trap." : verdict === "CAUTION" ? "Exposed to daily wicks." : "Buffer clears 24h range.") + (stopLossFirst ? ` Stop-loss at $${p.stopLossPrice} fires before liquidation.` : "");
  return { verdict, headline, distanceToLiqPct: live, distanceAfter72hPct: after72, safeTopUpUsdc, stopLossFirst };
}

// Alert when the live buffer is under the trader's floor, or when 72h of borrow puts liquidation inside today's range.
export function watchAlert(liveDistance: number, distance72h: number, range24h: number, minBufferPct: number): boolean {
  return liveDistance * 100 < minBufferPct || (range24h > 0 && distance72h < range24h);
}
