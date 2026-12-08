// foresyte: the perp firewall from the command line, for traders, bots and agents.
//   npx tsx src/cli.ts check SOL 25x long 500 [--json]
//   npx tsx src/cli.ts wallet <solana wallet> [--floor 8] [--json]
//   npx tsx src/cli.ts guard <owner> <delegate> <capUsdc> [--devnet] [--json]
//   npx tsx src/cli.ts quote <seedBps> <usdc> [--json]
// Exit code: 0 ALLOW / OK, 1 CAUTION, 2 TRAP / ALERT, 64 bad input, 69 a live source did not answer.

import { Deadline } from "./lib/http.ts";
import { parsePerpPrompt, type Verdict } from "./lib/perpRisk.ts";

export type Command =
  | { kind: "check"; asset: string; side: "LONG" | "SHORT"; leverage: number; collateralUsdc: number; json: boolean }
  | { kind: "wallet"; wallet: string; floor: number; json: boolean }
  | { kind: "guard"; owner: string; delegate: string; capUsdc: number; network: "mainnet" | "devnet"; json: boolean }
  | { kind: "quote"; seedBps: number; usdc: number; json: boolean }
  | { kind: "help" };

export class UsageError extends Error {}

const SOL_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function parseArgs(argv: string[]): Command {
  const json = argv.includes("--json");
  const flag = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const rest = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1] === "--floor"));
  const [cmd, ...args] = rest;
  switch (cmd) {
    case "check": {
      const p = parsePerpPrompt(args.join(" "));
      if (!p) throw new UsageError('check needs an asset (SOL, BTC or ETH), a leverage like 25x, long or short, and collateral, e.g. "check SOL 25x long 500"');
      if (!(p.leverage >= 1.1 && p.leverage <= 100)) throw new UsageError("leverage must be between 1.1x and 100x");
      if (!(p.collateralUsdc > 0 && p.collateralUsdc <= 1_000_000)) throw new UsageError("collateral must be between 0 and 1,000,000 USDC");
      return { kind: "check", asset: p.asset, side: p.side, leverage: p.leverage, collateralUsdc: p.collateralUsdc, json };
    }
    case "wallet": {
      const wallet = args[0] ?? "";
      if (!SOL_ADDR.test(wallet)) throw new UsageError("wallet needs a Solana wallet address");
      const floor = Number(flag("--floor") ?? 8);
      if (!(floor > 0 && floor <= 50)) throw new UsageError("--floor must be between 0 and 50 (percent)");
      return { kind: "wallet", wallet, floor, json };
    }
    case "guard": {
      const [owner = "", delegate = "", cap = ""] = args;
      if (!SOL_ADDR.test(owner) || !SOL_ADDR.test(delegate)) throw new UsageError("guard needs <owner wallet> <delegate wallet> <cap in USDC>");
      const capUsdc = Number(cap);
      if (!(capUsdc > 0)) throw new UsageError("cap must be a positive USDC amount");
      return { kind: "guard", owner, delegate, capUsdc, network: argv.includes("--devnet") ? "devnet" : "mainnet", json };
    }
    case "quote": {
      const seedBps = Number(args[0]), usdc = Number(args[1]);
      if (!(seedBps >= 100 && seedBps <= 9900)) throw new UsageError("quote needs a seed between 100 and 9900 bps");
      if (!(usdc > 0 && usdc <= 10_000)) throw new UsageError("quote needs an amount between 0 and 10,000 USDC");
      return { kind: "quote", seedBps, usdc, json };
    }
    default:
      return { kind: "help" };
  }
}

export function exitCodeFor(verdict: Verdict | "OK" | "ALERT"): number {
  return verdict === "ALLOW" || verdict === "OK" ? 0 : verdict === "CAUTION" ? 1 : 2;
}

const HELP = `foresyte: know if a trade is a trap before you place it

  check SOL 25x long 500      live Jupiter Perps verdict, liquidation after 24h/72h of borrow, fixes, hedges
  wallet <address> [--floor 8] scan a wallet's open Jupiter Perps positions
  guard <owner> <delegate> <cap> [--devnet]   unsigned SPL ApproveChecked + Revoke, with bytes
  quote <seedBps> <usdc>       Predict pm-AMM hedge quote on a market seeded at that probability

  --json  machine-readable output
  exit code: 0 ALLOW/OK, 1 CAUTION, 2 TRAP/ALERT, 64 bad input, 69 a live source did not answer`;

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const usd = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export async function run(cmd: Command, out: (s: string) => void = console.log): Promise<number> {
  if (cmd.kind === "help") { out(HELP); return 0; }
  if (cmd.kind === "quote") {
    const { quoteProposedHedge, PM_AMM_PROGRAM_ID } = await import("./lib/pmAmmHedge.ts");
    const q = quoteProposedHedge(cmd.seedBps, cmd.usdc);
    out(cmd.json ? JSON.stringify({ programId: PM_AMM_PROGRAM_ID, ...q }, null, 2)
      : `pm-AMM ${PM_AMM_PROGRAM_ID}\nseed ${(cmd.seedBps / 100).toFixed(1)}%: ${usd(cmd.usdc)} buys ${q.sharesOut.toFixed(2)} YES at ${q.avgPrice.toFixed(4)} avg, pays ${q.payoutMultiple.toFixed(2)}x if hit, fee ${usd(q.feeUsdc)}, min out ${q.minOutputRaw} raw`);
    return 0;
  }
  if (cmd.kind === "guard") {
    const { buildSplGuardTransactions, latestBlockhash } = await import("./lib/splGuard.ts");
    const hash = await latestBlockhash(cmd.network);
    const g = buildSplGuardTransactions({ owner: cmd.owner, delegate: cmd.delegate, capUsdc: cmd.capUsdc, network: cmd.network, recentBlockhash: hash });
    out(cmd.json ? JSON.stringify(g, null, 2)
      : `SPL guard on ${cmd.network}, cap ${usd(cmd.capUsdc)} (${g.capRawUnits} raw)\n` +
        `ApproveChecked opcode ${g.approve.opcode}, data ${g.approve.dataHex}, ${g.approve.wireSizeBytes}/${g.approve.maxTxBytes} bytes\n` +
        `Revoke opcode ${g.revoke.opcode}, ${g.revoke.wireSizeBytes}/${g.revoke.maxTxBytes} bytes\n` +
        `unsigned approve tx (base64): ${g.approve.txBase64}`);
    return 0;
  }
  if (cmd.kind === "wallet") {
    const { scanWallet } = await import("./lib/perpCheck.ts");
    const s = await scanWallet(cmd.wallet, cmd.floor, new Deadline(15000));
    const status = s.alerts > 0 ? "ALERT" : "OK";
    out(cmd.json ? JSON.stringify({ status, ...s }, null, 2)
      : s.count === 0 ? `OK: no open Jupiter Perps positions for ${cmd.wallet}`
      : [`${status}: ${s.alerts} of ${s.count} positions need attention`, ...s.rows.map((r) => `  ${r.alert ? "ALERT" : "ok   "} ${r.position.asset} ${r.position.side} ${r.position.leverage.toFixed(1)}x ${usd(r.position.sizeUsd)}: ${pct(r.distanceToLiqPct)} to liquidation, ${pct(r.distanceAfter72hPct)} after 72h, swing ${pct(r.range24hPct)}${r.stopLossFirst ? `, stop-loss $${r.position.stopLossPrice} fires first` : ""}`)].join("\n"));
    return exitCodeFor(status);
  }
  const { runPerpCheck } = await import("./lib/perpCheck.ts");
  const r = await runPerpCheck({ asset: cmd.asset, side: cmd.side, collateralUsdc: cmd.collateralUsdc, leverage: cmd.leverage }, new Deadline(15000));
  const a = r.assessment;
  out(cmd.json ? JSON.stringify(r, null, 2) : [
    `${r.verdict}: ${r.headline}`,
    ...a.reasons.map((x) => `  - ${x}`),
    `  Jupiter ${a.asset} ${usd(a.entryPrice)}, size ${usd(a.sizeUsd)}`,
    `  liquidation ${usd(a.liqPrice.now)} now, ${usd(a.liqPrice.h24)} after 24h, ${usd(a.liqPrice.h72)} after 72h (${pct(a.distanceToLiqPct.h72)} away)`,
    `  today's swing ${pct(a.range24hPct)}, touch odds within 72h ${pct(a.touchProbability.h72)}`,
    `  fix: top up ${usd(a.safeTopUpUsdc)} or cap leverage at ${a.safeLeverageCap}x; 24h break-even ${usd(a.allInBreakEven24h)}`,
    `  price guard: ${r.oracle.reason}`,
  ].join("\n"));
  return exitCodeFor(r.verdict);
}

const isMain = process.argv[1] && import.meta.url === new URL(process.argv[1], "file://").href;
if (isMain) {
  let cmd: Command;
  try { cmd = parseArgs(process.argv.slice(2)); }
  catch (e) { console.error(e instanceof Error ? e.message : String(e)); process.exit(64); }
  run(cmd).then((code) => process.exit(code)).catch((e) => { console.error(`A live source did not answer: ${e instanceof Error ? e.message : e}`); process.exit(69); });
}
