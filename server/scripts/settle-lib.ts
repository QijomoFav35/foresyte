// Settle, resolve and claim one Foresyte hedge market. Shared by hedge-lifecycle.ts and settle-market.ts.
import { decideSettlement, fetchWindowCandles } from "../../src/lib/settle.ts";

export async function settleAndClaim(o: {
  client: any; conn: any; kp: any; spl: any; mint: any; market: any;
  startTs: number; endTs: number; strike: number; direction: "below" | "above"; strikeLabel: string; asset: string;
  before: bigint | null;
  log: (step: string, detail: string, sig?: string) => void;
  save: (extra: Record<string, unknown>) => void;
}): Promise<void> {
  const { client, conn, kp, spl, mint, market } = o;
  const candles = await fetchWindowCandles(o.asset, o.startTs, o.endTs);
  const decision = decideSettlement(o.direction, o.strike, candles.binance, candles.coinbase, o.startTs, o.endTs);
  if (decision.outcome === "REFUSE") {
    o.log("4. Settle", `REFUSED: ${decision.reason}. The market is left unresolved.`);
    o.save({ decision });
    process.exit(1);
  }
  const word = o.direction === "below" ? "lowest" : "highest";
  o.log("4. Settle", `${decision.outcome}: Binance ${word} $${decision.binance.extreme} over ${decision.binance.candles} candles, Coinbase ${word} $${decision.coinbase.extreme} over ${decision.coinbase.candles} candles, strike $${o.strikeLabel}; both venues agree`);
  const acct = await client.fetchMarket(market);
  if (!acct.resolved) {
    const sig = await client.send.resolveMarket(market, decision.outcome === "YES" ? "yes" : "no");
    o.log("5. Resolve", `market resolved ${decision.outcome} on chain by its authority`, sig);
  } else {
    o.log("5. Resolve", `already resolved on chain (winning side ${acct.winningSide})`);
  }
  const ownerAta = spl.getAssociatedTokenAddressSync(mint, kp.publicKey);
  try {
    const sig = await client.send.claimWinnings(market);
    const after = (await spl.getAccount(conn, ownerAta)).amount as bigint;
    o.log("6. Claim winnings", decision.outcome === "YES" ? `YES paid out${o.before !== null ? `; test USDC ${(Number(after - o.before) / 1e6).toFixed(2)} vs before the trade` : ""}` : "claimed; YES lost, so nothing paid for YES", sig);
  } catch (e: any) {
    o.log("6. Claim winnings", decision.outcome === "YES" ? `claim failed: ${(e.message || "").split("\n")[0]}` : "nothing to claim: price never reached the strike, so the hedge expired worthless");
  }
  try {
    const sig = await client.send.claimLpResiduals(market);
    o.log("7. Claim LP residuals", "liquidity and fees returned to the operator", sig);
  } catch (e: any) { o.log("7. Claim LP residuals", `not claimed: ${(e.message || "").split("\n")[0]}`); }
  o.save({ decision });
  console.log(`\nSettled and resolved ${decision.outcome}. Receipts in server/lifecycle-devnet.json`);
}
