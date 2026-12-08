# Foresyte

Know if a trade is a trap before you place it.

Live: **[foresyte.onrender.com](https://foresyte.onrender.com)** · Solana Perps & Prediction Markets Hackathon entry (Main Track + Best use of the pm-AMM by PREDICT) · 135 tests (unit, property, route and MCP)

Foresyte is a pre-trade firewall for Solana perps on Jupiter and for Polymarket. Type `SOL 15x long $500`, paste a Solana wallet, or paste a Polymarket link. Foresyte reads live data and answers ALLOW, CAUTION or TRAP, with the dollar fix. A trader can then sign a non-custodial SPL margin guard or a Predict pm-AMM hedge from Solflare or Phantom, and an agent can watch the wallet and get an ALERT before liquidation creeps in.

Analysis, not financial advice. Foresyte never holds keys or funds. Every transaction it builds is unsigned and the user's wallet signs it.

| Transaction Foresyte builds | Program | Instructions | Size |
| :--- | :--- | :---: | :---: |
| Margin guard: create token account if missing + `ApproveChecked` (opcode 13) | SPL Token | 2 | 353 / 1,232 bytes |
| Kill switch: `Revoke` (opcode 5) | SPL Token | 1 | 204 / 1,232 bytes |
| Liquidation hedge: compute budget + 4 idempotent token accounts + `swap` | Predict pm-AMM `GV1FM…N16y` | 6 | 702 / 1,232 bytes |

## On-chain receipts (Solana Devnet)

Recorded Dec 8, 2026 by `cd server && npm run prove`, which exits non-zero if any step fails. Receipts are also in [`server/proof-devnet.json`](server/proof-devnet.json) and on the site under Proof.

| Step | What happened on chain | Transaction |
| :--- | :--- | :--- |
| 1. `ApproveChecked`, cap 5 test USDC | The delegate holds an allowance of exactly 5.000000 | [3o1RbN…Arcw](https://explorer.solana.com/tx/3o1RbNrEw2bLLm1pFs8pGSPFEbvWGx29s75PsXXaF7vEt1rFS2SJFgec8Yze91ExcUZPjMyQmByLSeGvxaV6Arcw?cluster=devnet) |
| 2. Delegate pulls 1 test USDC | Allowed, inside the cap | [2dy7or…ZuD](https://explorer.solana.com/tx/2dy7ornRJxiUvwhk9wteoTLgprDb39fPXW7Cb4xKxjhHmujcgecE2Wjisc37N5Xos3EAPrTzSqrRbsUQqQp7ZDuD?cluster=devnet) |
| 3. `Revoke` | The delegate is removed from the token account | [5zdzzX…zt](https://explorer.solana.com/tx/5zdzzXziU7M9rWH9h4Mhp8AQBaqoWqW7HHUt2yuAJAKDYbAth4QAzpFpgsDv6Khf1FhLzY3ahVtMyHSgmhRBPEzt?cluster=devnet) |
| 4. The revoked delegate tries again | **Refused** by the token program: `owner does not match` | no transaction lands, by design |
| 5. Predict pm-AMM swap, $5 YES | 20.17 YES bought at 23.2% on Foresyte's hedge market | [385KrX…kJYb](https://explorer.solana.com/tx/385KrXaTZae5LwfC4VZmk9CTgjjeeA8yPbrMYkgCGEDhR3N2EZvzaj8eGLDVZpAKRqc8AqFo3Ut3uFW9HvyhkJYb?cluster=devnet) |

The hedge market is [`6eWT2h…7vvX`](https://explorer.solana.com/address/6eWT2hS14GxHzhvx5y8yo7RdaTJjptZ7dRtZ1E3B7vvX?cluster=devnet), "SOL below $55.30 by 12-11 UTC". `server/scripts/devnet-hedge-market.ts` created it from a live Jupiter read: SOL at $58.98, a 15x long with $500 liquidates at $55.30 after 72h of borrow, with 23.2% odds of touching that level in 72h. The market was seeded at exactly those odds.

## A hedge, start to finish (Solana Devnet)

`npm run lifecycle` prices, creates, enters, settles and resolves a short pm-AMM liquidation hedge; `npm run settle` finishes one that has ended. The run below, recorded Dec 8, 2026:

| Step | What happened | Transaction |
| :--- | :--- | :--- |
| Price | Jupiter SOL $60.0732; a 100x long with $500 liquidates at $59.66; 3.2% odds of touching it in 15 minutes, so seeded at the 5% floor | |
| Create | "SOL below $59.66 in 15m", 100 test USDC of liquidity | [j1kGH1…Qm2Y](https://explorer.solana.com/tx/j1kGH198sHcJDurKP4KUXYXtdjMwonGiSr2PxoD16F8M5MF7nJHERSVfJy8Ahr6fcCFWL9ZrTrQDU5XiJsFQm2Y?cluster=devnet) |
| Enter | 45.34 YES for $5 against a 45.32 quote, priced on the chain's clock | [2G7hac…i5Gzk](https://explorer.solana.com/tx/2G7hacBKb6hykg6MKbiAGaGryEdnR1sUnD4fZu3XWN9SjxeK1twFGb2QuMt7nUCtC8ah7vZnyCRfUQZm7dAi5Gzk?cluster=devnet) |
| Settle | NO: Binance low $60.07 and Coinbase low $60.02 over 14 one-minute candles each, both above the strike. If they had disagreed, Foresyte would have refused to resolve | |
| Resolve | Resolved NO on chain by the market authority | [49SdHq…1FCx](https://explorer.solana.com/tx/49SdHq4Qr5ws33zqafT31ZKDTbk3MLPpnkPfwW13dXHxqG6TTcUoBd67phdjc5UKT2vHLuHs47WAvD5MBUrH1FCx?cluster=devnet) |
| Claim | YES paid nothing, as it should; liquidity and fees came back to the LP | [4BJVyv…Fr2n](https://explorer.solana.com/tx/4BJVyvnB4gDGmAmNLSJN8tvF8BGRbaLyT72dFaZ2oSoqxSNPCHogvDusRai2MjAz4mxTnu9B7K3cYdeMECwFDr2n?cluster=devnet), [2w7Zig…G37P](https://explorer.solana.com/tx/2w7ZighSfzU8AXWJBve2xx7qZVgNj5ffZqhRxX7Tx6FjDAEuKJjffEoVwkPKbPXfqnBAv2htDYBxsgZ23bMGG37P?cluster=devnet) |

A second, longer run the same afternoon: "SOL below $60.23 in 60m", seeded at 28.1% from a live Jupiter read at $60.6437, bought 16.23 YES for $5 against a 16.23 quote. It also resolved NO, by about 0.2%: the low over the hour was $60.36 on Binance and $60.33 on Coinbase across 59 candles each. Transactions: [create](https://explorer.solana.com/tx/5pVgZH6yp5xeLkK3hXUrLrXW7jwqjPdJHRYn6vneZeADG3e4ttqpP1QSafeaVRAiCNtx63iMtxjPihTUbxN88GRL?cluster=devnet), [enter](https://explorer.solana.com/tx/3nqyuzxnBfgmrhuKBH7CJHhPZrRYf4HWcNfj163Aw7yCaFTFAmd2hZtqcpo8LNtG7YhB8Vo72B6hwHS6qcFmutGM?cluster=devnet), [resolve NO](https://explorer.solana.com/tx/4kDucvEGMU1emk3sbiLmzxDMCAcieEKwAVT53g8XKsixuc3o1zqhZQdrEJFgRnXXfL8A8gynn3mafzkACb5N4Pf5?cluster=devnet), [claim](https://explorer.solana.com/tx/3oGxe61jHdY2TuWZfrLQitPxgPR7kBUfGBJKJFqte6Wmr8TvCrYie6n4p9ikh1YtEsFQtEAuUF9GjNTnyTExxbt7?cluster=devnet), [LP residuals](https://explorer.solana.com/tx/4kpypNbZLtQGmqX5g6udVBY9RH6dsBKrh2qqMPcJv4HrBZCK18E1bHvFaw5MJkd92bqnhi1QUynzudGWWFo5qZJu?cluster=devnet). A YES payout has not yet been exercised on chain.

Two things this run fixed before it passed: the first try hit `SlippageExceeded` because liquidity in a minutes-long market moves with √(time left) and the quote used this machine's clock, so quotes now use the chain's clock; and the first candle download timed out, so settlement downloads now retry with backup hosts.

## Try it in two minutes

| Step | Do this on [foresyte.onrender.com](https://foresyte.onrender.com) | You should see |
| :--- | :--- | :--- |
| 1 | Tap **SOL 25x long $500** | A verdict from Jupiter's live price: liquidation now, after 24h and after 72h, against today's swing, with the USDC top-up or leverage cap that fixes it |
| 2 | Type `DOGE 10x long $500` | A refusal: Jupiter Perps lists SOL, BTC and ETH |
| 3 | In the verdict, tap **Inspect bytes, no wallet** | The real unsigned `ApproveChecked` and `Revoke` on a live blockhash, opcode, accounts and byte size |
| 4 | Paste any Solana wallet into the watchlist and tap **Arm alert** | ALERT / OK check URL; with a webhook, Foresyte pings it every 5 minutes while a position is at risk |
| 5 | With Phantom or Solflare on Devnet, tap **Find a live pm-AMM market on Devnet**, then **Foresyte hedge** | A real swap on Predict's program, signed in your wallet |

## Built during this hackathon vs built before

Judges: only the first table is new work.

**Built during the Solana Perps & Prediction Markets Hackathon (Dec 2026)**

| Part | Files | Proof |
| --- | --- | --- |
| Jupiter Perps risk engine: liquidation price now, after 24h and after 72h of borrow fees; 24h swing stress; Parkinson volatility; barrier-touch odds; safe USDC top-up; safe leverage cap; 24h all-in break-even | `src/lib/perpRisk.ts`, `src/lib/jupiterPerps.ts` | `test/perp.test.ts` |
| Fail-closed price guard: Binance book and Coinbase spot must agree with each other and with Jupiter within 100 bps, and be under 60 s old, or the verdict is TRAP | `src/lib/oracle.ts` | `test/perp.test.ts` |
| SPL margin guard: `ApproveChecked` (opcode 13, USDC 6 decimals, exact u64 cap) lets the user's own keeper or agent wallet move at most the cap; `Revoke` (opcode 5) removes it on-chain. Plain SPL Token program, no custom program | `src/lib/splGuard.ts` | `test/solana.test.ts` checks the bytes against `@solana/spl-token` |
| Predict pm-AMM hedge (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`): a binary seeded at Foresyte's liquidation odds (`initialPriceBps`), quoted with `L_eff = L0·sqrt(T−t)` and the 2% fee on the USDC leg; unsigned `ix.swap` with idempotent YES and NO ATAs for Solflare or Phantom | `src/lib/pmAmmHedge.ts` | `test/solana.test.ts` checks the quote against `@pm-amm/sdk/math` |
| Full-cover hedge sizing: the USDC to spend on the pm-AMM so the YES payout repays the collateral a liquidation would take, found by binary search on the curve with the 2% fee; above 50% of collateral, Foresyte says insuring the trade costs more than half of what it risks | `src/lib/pmAmmHedge.ts` (`fullCoverHedge`) | `test/solana.test.ts` |
| Polymarket barrier hedge: finds a live crypto price-barrier market near the liquidation price and walks its real CLOB book with the existing `walkAsks` engine; returns nothing when no market matches | `src/lib/crossHedge.ts` | `test/perp.test.ts` |
| Web routes: `/api/perp-check`, `/api/perp-wallet/:address`, `/api/perp-guard-tx`, `/api/pm-amm/quote`, `/api/pm-amm/markets`, `/api/pm-amm/build-swap`, `/api/watch`, `/api/watch/:id/check`, and the paid `/api/perp-audit` (x402, $0.10 USDC on Solana) | `server/perp.ts` | `server/scripts/verify-all.ts` |
| Agent watchlist: register a wallet and a buffer floor; the server checks every armed wallet every 5 minutes and POSTs to its https webhook on ALERT; the check URL also answers ALERT or OK | `server/perp.ts`, `server/store.ts` | `test/perp.test.ts` (alert math) |
| Devnet hedge market: creates a test USDC and a pm-AMM market named after the 72h liquidation price and seeded at Foresyte's live odds | `server/scripts/devnet-hedge-market.ts` | market `6eWT2h…7vvX` on Devnet |
| On-chain proof: approve, delegate pull, revoke, refused pull, pm-AMM swap; exits non-zero on any failure | `server/scripts/prove-devnet.ts` | the receipts table above |
| Hedge settlement: two venues' 1-minute candles (Binance, Coinbase) decide whether price touched the strike; they must agree and cover the window, or Foresyte refuses to resolve; then resolve and claim on the pm-AMM | `src/lib/settle.ts`, `server/scripts/hedge-lifecycle.ts`, `server/scripts/settle-market.ts` | `test/settle.test.ts`, the lifecycle receipts above |
| CLI for traders and bots: `check`, `wallet`, `guard`, `quote`, `--json`, exit code 0 ALLOW, 1 CAUTION, 2 TRAP | `src/cli.ts` (`pnpm foresyte check SOL 25x long 500`) | `test/cli.test.ts` |
| Live verdict feed: every check is recorded, and the server self-checks SOL, BTC and ETH every 10 minutes so the site always shows current verdicts, each labeled visitor or self-check | `server/perp.ts`, `server/store.ts`, `GET /api/feed` | `test/server.perp.test.ts` |
| MCP tools: `perp_trap_check`, `perp_wallet_watch`, `build_spl_guard`, `perp_deep_audit`, `pm_amm_hedge` (quote, full cover, live markets, unsigned swap) | `src/tools/perps.ts`, `src/plugin.ts` | `pnpm typecheck`, `pnpm build` |
| Site: perp chat, Solflare-first wallet connect (Phantom fallback), SPL guard signing with a raw instruction inspector, pm-AMM Devnet swap, watchlist button, agents section, this truth table | `server/page.ts`, `server/web/wallet.ts` | live site |

**Built before (PayBox × MoonPay hackathon, Nov 2026)**

The Polymarket trap check, the $0.10 deep scan over x402, the request codes, the paid-scan log and the six PayBox tools listed further down. 61 of the 135 tests cover this part.

## What works today and what is not claimed

| What has been observed | Where the boundary is |
| :--- | :--- |
| Live Jupiter Perps, Binance and Coinbase reads on Solana Mainnet data, from the hosted server and from West Africa | The wallet scan is tested against one real open position (a $144,591 SOL short with a stop-loss, saved in `test/fixtures/`); that first real response exposed a bug, fixed before submission: amounts were read from the 6-decimal integers and came out a million times too big |
| The price guard failing closed when one venue did not answer (Binance refuses US servers), then passing once Binance's market-data host was used | Two venues, not an oracle network; Pyth's free endpoint needs a key |
| `ApproveChecked`, a delegate pull, `Revoke` and the refused pull, all on Devnet | Run with Foresyte's own Devnet test USDC; on the site the same guard can be signed against Mainnet USDC |
| A real swap on Predict's pm-AMM, on a market Foresyte seeded from live liquidation odds | Devnet with test USDC. Foresyte has not traded the pm-AMM on Mainnet |
| The x402 402 challenge on `/api/perp-audit`, 0.10 USDC on Solana Mainnet | |

Not claimed: Foresyte does not open, close or top up a perp position for you, and it does not run a keeper. The SPL guard gives that permission to a wallet you choose. The Polymarket hedge appears only when a liquid barrier market matches; books with fills under 2 cents or more than 25% slippage are skipped.

## Why Solana

The firewall reads Jupiter Perps on Solana Mainnet. The guard is one SPL Token instruction your wallet signs, in a 353-byte transaction that also creates the token account if it is missing (Revoke is 204 bytes, both well under the 1,232-byte limit). The hedge settles on Predict's pm-AMM program on Solana. Agents pay for the paid verdict in USDC on Solana over x402.

## Verify it yourself

```
pnpm install && (cd server && npm install)
node --test test/*.test.ts          # 135 tests: unit, property (thousands of random trades), route integration, MCP smoke (run pnpm build first)
cd server && npm run prove          # 5 on-chain steps on Devnet (needs the operator wallet from scripts/devnet-hedge-market.ts)
cd server && npx tsx scripts/verify-all.ts https://foresyte.onrender.com
```

`verify-all.ts` runs five checks: a live Jupiter Perps read, the live Binance and Coinbase guard, the SPL `ApproveChecked` and `Revoke` wire bytes on a fresh mainnet blockhash, a pm-AMM quote plus the open Devnet markets, and the HTTP 402 challenge on `/api/perp-audit`.

Free perp check from the command line:

```
curl "https://foresyte.onrender.com/api/perp-check?asset=SOL&side=LONG&collateral=500&leverage=15"
```

## Tests

| Layer | File | What it proves |
| :--- | :--- | :--- |
| Unit | `test/perp.test.ts`, `test/solana.test.ts` | Liquidation creep, the price guard, strike parsing, ATA and SPL instruction bytes against `@solana/spl-token`, pm-AMM quotes against `@pm-amm/sdk/math` |
| Property | `test/perp.property.test.ts` | Seeded random runs, 500 to 3,000 cases each: liquidation never crosses entry, the safe top-up always clears 1.5x the swing after 72h, the safe leverage cap is never a TRAP, more leverage never gets a safer verdict, the guard passes only when fresh and in line, every u64 cap round-trips, pm-AMM payouts never beat $1 per share after the fee |
| Route integration | `test/server.perp.test.ts` | The real Express routes with Jupiter, Binance, Coinbase and Polymarket faked: TRAP and ALLOW verdicts, fail-closed when Binance refuses or venues disagree, refusals before the x402 paywall, the wallet scan, the watchlist webhook, and refused private webhooks |
| Settlement | `test/settle.test.ts` | A long's hedge resolves on a low, a short's on a high, wicks outside the window do not count, and settlement refuses when venues disagree or a venue is missing most of the window |
| MCP | `test/mcp.smoke.test.ts` | The built plugin answers `tools/list` over stdio in MCP 2026-07-28 with the five perp tools, and refuses an unsupported asset by schema |
| On chain | `server/scripts/prove-devnet.ts` | The five Devnet receipts above, with bytes and compute units |

The property tests found a real bug on their first run: when fees and borrow passed the maintenance margin before 72 hours, the liquidation price landed on the wrong side of entry and the distance read as "7.9% away" for a position that would already be liquidated. The liquidation price is now clamped at entry, with a regression test.

## How the perp check decides

Size is collateral times leverage. Equity after `h` hours is collateral minus the open fee, the close fee and `h` hours of Jupiter's hourly borrow rate on the size. Liquidation is where equity falls to the maintenance margin (size / 500). Foresyte computes that price now, after 24h and after 72h, and compares the 72h distance with today's high-to-low range from Jupiter's market stats.

- TRAP: the 72h distance is inside today's range, fees eat the collateral, or the price guard fails.
- CAUTION: the 72h distance is under 1.5 times the range, or the pool can't take the size.
- ALLOW: the 72h distance clears 1.5 times the range.

The safe top-up is the USDC that brings the 72h distance to 1.5 times the range. The safe leverage cap is the highest leverage that meets the same bar.

---

## The Polymarket trap check (built before this hackathon)

## Proof it works

| What | Where |
| --- | --- |
| Live site with the free check and the Full Audit | [foresyte.onrender.com](https://foresyte.onrender.com) |
| Every paid Full Audit, with its onchain payment (Solscan or BaseScan) | the **Log** on the site, or [`/api/proof`](https://foresyte.onrender.com/api/proof) |
| The paywall answers with a real x402 challenge (Solana first, Base second, 0.10 USDC) | `curl -i "https://foresyte.onrender.com/api/deep-scan?market=<polymarket link>"` |
| No charge when a scan can't run: the server returns an error and the payment is never settled | [`server/index.ts`](server/index.ts), the guard before the paywall and the paid handler |
| The trap math, on saved order books and rules | `pnpm unit` (135 tests, 61 for this part) |

## The two traps

**You can't get out.** Your portfolio shows a position value, but position value is not cash out. If there are no bids near the price, you can't sell, or you take heavy slippage selling into the bids.

**You can be right and still lose.** In May 2026, Strategy sold 32 BTC before the market's May 31 deadline, but the filing came out on Monday, June 1. A clarification added to the market rules said late confirmation didn't count, and Yes went from 81% to almost zero. One trader reports losing $500K ([The Block](https://theblock.co/post/403312/polymarket-faces-backlash-strategy-bitcoin-sale)).

More cases, each with its source, are on the site under **Previously Recorded Traps**.

## How it works

1. **Free check.** Paste a link with an amount and a side ("$50 on Yes"). Foresyte gives the verdict (*Looks safe at this size*, *Be careful* or *This is a trap*) and names the risks it found.
2. **Full Audit, $0.10.** Click Unlock. The site gives a code and a short prompt, plus a choice of Solana or Base. Paste the prompt in the AI chat that has PayBox connected (ChatGPT, Claude or Grok), approve 0.10 USDC in PayBox, comment done and the report comes back in the chat.
3. **Agents pay directly.** Any agent with an x402 wallet can call `/api/deep-scan` and pay for itself.

The prompt the site hands out:

```
@PayBox run the Foresyte plugin's deep_scan with code FSY-XXXXXX. Show me the 0.10 USDC payment on Solana to approve. When I say done, call get_request until it finishes and show the report exactly as written.
```

### What the Full Audit adds

- **Exit ladder:** buy $10, $50, $100, $250, $1,000, $5,000, $25,000 and sell straight back into the bids. What you'd receive at each size.
- **Largest size that can still exit**, losing at most 10% on the way out.
- **Deadline window:** the day the last 3 days begin, when bids tend to dry up and the resolution rules decide the outcome.
- **The other side:** the opposite outcome, checked the same way.
- **Risk read:** a short numbered summary in plain English.

## PayBox plugin tools

| Tool | What it does | Cost |
| --- | --- | --- |
| `trap_check` | Is this contract a trap at this size? Exit liquidity, fill price, spread, and how the market resolves | free |
| `deep_scan` | The Full Audit above, paid over x402 through PayBox | $0.10 |
| `trap_watch` | For positions you hold: what selling now returns, bids thinning out, the deadline window | free |
| `pattern_summary` | A wallet's history: where it loses, judged against the implied probability it paid, and habits like bigger buys after losses | free |
| `check_unclaimed` | Winning shares never redeemed, with links | free |
| `propose_claim` | Prepares a redemption for PayBox approval when the winning shares sit in the PayBox wallet | free |

## How a verdict is decided

Any trap-level finding makes the verdict *This is a trap*; otherwise any warning makes it *Be careful*; otherwise *Looks safe at this size*. Thresholds live in [`src/lib/traps.ts`](src/lib/traps.ts), [`src/lib/book.ts`](src/lib/book.ts) and [`src/lib/rules.ts`](src/lib/rules.ts).

| Check | Rule | Level |
| --- | --- | --- |
| Can't fill | not enough asks to fill this size | trap |
| No bids | the order book has no bids | trap |
| Exit thinner than the size | bids within 5¢ of the best bid total less than the amount checked | trap |
| Deadline window | a risky market inside its last 3 days | trap |
| Reporting deadline near a weekend or holiday | the market pays on what is reported by a deadline that falls on a Friday to Sunday or next to a US market holiday (New York time) | trap |
| Exit thin | bids near the price total less than 2× the amount | warning |
| Slippage | the average fill is more than 5% worse than the shown price | warning |
| Wide spread | bid-ask spread wider than 5¢ | warning |
| Resolves on reporting | the same reporting rule on an ordinary weekday | warning |
| Clarification added | the market rules carry a clarification or additional context | warning |
| Vague wording | discretion, ambiguous, unclear, subjective, interpretation | warning |

The resolution rules check follows the split Galaxy Research proposed after the Strategy dispute: is a market **event-based** (pays on what happens) or **confirmation-based** (pays on what is reported by a deadline)? Sports results and price-feed markets are event-based and aren't flagged.

## Where every number comes from

| Figure | Source |
| --- | --- |
| Question, rules, end date, outcomes, prices | Gamma API, `gamma-api.polymarket.com` |
| Bids and asks at every price | CLOB API, `clob.polymarket.com/book` |
| Positions, closed positions, trades | Data API, `data-api.polymarket.com` |

Fetched live on every call. Nothing is estimated: if Polymarket doesn't answer in time, Foresyte says so instead of guessing. The free check on the site reuses an answer for at most 20 seconds.

## Payments

- x402 v2 with `@x402/express`, the `exact` scheme and the PayAI facilitator
- USDC on Solana (default) and Base, $0.10 per Full Audit
- The server never holds keys or funds. Payment is settled only after the scan succeeds, so a scan that fails costs nothing
- Request codes (`FSY-XXXXXX`) expire after 24 hours. The paid scan also accepts the market link directly

## Security and privacy

- No accounts, no cookies, no trackers
- Security headers (CSP, HSTS, nosniff, frame blocking), per-visitor rate limits on free and paid routes, request size limits
- Links are only ever looked up on Polymarket's own APIs
- The Log shows the market, the verdict and the public onchain payment, with the wallet shortened

**Known issue:** `npm audit` reports a high-severity advisory in `zod` ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)), pulled in by the `@x402/*` packages, with no upstream fix yet. Exposure is low here: the only input it validates is the payment header, which Node caps at 16 KB. It will be updated when the x402 packages ship the fix.

## Run it

Node.js 24 and pnpm 11.11.0 (Windows: WSL2).

```bash
pnpm install --frozen-lockfile
pnpm unit        # unit tests on saved data, no network
pnpm test        # typecheck, build, PayBox conformance; writes dist/plugin.mjs
```

Upload `dist/plugin.mjs` in the PayBox developer portal and allow these hosts: `gamma-api.polymarket.com`, `clob.polymarket.com`, `data-api.polymarket.com`, `foresyte.onrender.com`.

The web service (in `server/`) deploys to Render from `render.yaml`:

```bash
cd server && npm install
PAY_TO_SOLANA=<your Solana address> PUBLIC_URL=http://localhost:3000 npm start
npm run smoke -- http://localhost:3000 "<a live Polymarket link>"   # page, free check, codes, the 402; nothing is paid
```

Optional: `PAY_TO_BASE` to accept Base, and `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` so codes and the Log survive redeploys.

```
src/plugin.ts          the PayBox plugin: six tools
src/tools/             one file per tool
src/lib/               order-book math, rules, traps, the Full Audit, wallet history
server/                the website, the free API and the x402 paywall
test/                  unit tests and saved Polymarket data
```

## How this was built

Designed and built by emelu for the PayBox × MoonPay Hackathon.

Foresyte is analysis only, not financial advice.
