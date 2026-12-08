// Foresyte: tells you if a Polymarket market or a Solana perp trade is a trap before you place it.
// Each tool lives in src/tools; all math lives in src/lib (pure, unit-tested).

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { registerTrapCheck } from "./tools/trapCheck.ts";
import { registerTrapWatch } from "./tools/trapWatch.ts";
import { registerCheckUnclaimed } from "./tools/unclaimed.ts";
import { registerProposeClaim } from "./tools/proposeClaim.ts";
import { registerPatternSummary } from "./tools/patternSummary.ts";
import { registerDeepScan } from "./tools/deepScan.ts";
import { registerPerpTools } from "./tools/perps.ts";

// How agents should use Foresyte (PayBox starter 1.0.4 shows tools instructions here)
const INSTRUCTIONS = [
  "Foresyte checks Polymarket markets for traps. It reads public data only and never places, blocks or signs a trade.",
  "Before someone buys: call trap_check with the market link, the outcome and their amount. While they hold: call trap_watch with their wallet. For their history: pattern_summary.",
  "If they paste a Foresyte code (FSY-XXXXXX) or ask for a deep scan or full audit: call deep_scan. It costs 0.10 USDC, paid on Solana by default; use payWith base only if they ask or have no USDC on Solana. The payment finishes after the user approves: call get_request with the returned request id until it is complete (do not rerun deep_scan), then show the report text exactly as written.",
  "For Solana perps (Jupiter Perps SOL, BTC, ETH): before someone opens a position call perp_trap_check; for a wallet's open positions call perp_wallet_watch (arm=true to register an alert); to set up a margin top-up allowance call build_spl_guard; for a Predict pm-AMM liquidation hedge (quote, full cover, live markets, unsigned swap) call pm_amm_hedge; autonomous bots pay for perp_deep_audit over x402.",
  "Show the person Foresyte's text as written. Never round, change or invent a number. Lead with the worst case. This is information, not financial advice.",
].join(" ");

serveStdio(() => {
  const server = new McpServer(
    { name: "foresyte", version: "1.2.1" },
    {
      supportedProtocolVersions: ["2026-07-28"],
      instructions: INSTRUCTIONS,
    },
  );
  registerTrapCheck(server);
  registerTrapWatch(server);
  registerCheckUnclaimed(server);
  registerProposeClaim(server);
  registerPatternSummary(server);
  registerDeepScan(server);
  registerPerpTools(server);
  return server;
}, { legacy: "reject" });
