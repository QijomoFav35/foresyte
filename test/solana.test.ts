import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  buildSplGuardTransactions, decodeApproveCheckedData, encodeApproveChecked, encodeRevoke, associatedTokenAddress, usdcToRaw,
  TOKEN_PROGRAM_ID, USDC_MAINNET, MAX_TX_BYTES, OP_APPROVE_CHECKED, OP_REVOKE,
} from "../src/lib/splGuard.ts";
import { effectiveLiquidity, fullCoverHedge, quoteProposedHedge, quoteSwap, rescaleReserves, seededReserves, SWAP_FEE } from "../src/lib/pmAmmHedge.ts";
import { pmAmmMath, web3 } from "../src/lib/solanaDeps.ts";

const require = createRequire(new URL("../server/package.json", import.meta.url));
const spl = require("@solana/spl-token");
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const DELEGATE = "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph";
const HASH = "11111111111111111111111111111111";

test("ApproveChecked bytes: opcode 13, u64 little-endian amount, 6 decimals", () => {
  const d = encodeApproveChecked(123_450_000n);
  assert.deepEqual([...d], [13, 0x90, 0xb2, 0x5b, 0x07, 0, 0, 0, 0, 6]);
  assert.deepEqual(decodeApproveCheckedData(d), { opcode: OP_APPROVE_CHECKED, amountRaw: 123_450_000n, decimals: 6 });
  assert.throws(() => decodeApproveCheckedData(encodeRevoke()));
});

test("hand-encoded instructions match @solana/spl-token byte for byte", () => {
  const ata = new web3.PublicKey(associatedTokenAddress(OWNER, USDC_MAINNET));
  const ref = spl.createApproveCheckedInstruction(ata, new web3.PublicKey(USDC_MAINNET), new web3.PublicKey(DELEGATE), new web3.PublicKey(OWNER), 50_000_000n, 6);
  assert.deepEqual([...ref.data], [...encodeApproveChecked(50_000_000n)]);
  const rev = spl.createRevokeInstruction(ata, new web3.PublicKey(OWNER));
  assert.deepEqual([...rev.data], [OP_REVOKE]);
  assert.equal(ref.programId.toBase58(), TOKEN_PROGRAM_ID);
});

test("ATA derivation matches spl-token", () => {
  const ours = associatedTokenAddress(OWNER, USDC_MAINNET);
  const theirs = spl.getAssociatedTokenAddressSync(new web3.PublicKey(USDC_MAINNET), new web3.PublicKey(OWNER)).toBase58();
  assert.equal(ours, theirs);
});

test("guard bundle: real wire transactions under the 1232-byte limit, cap exact, owner signs", () => {
  const b = buildSplGuardTransactions({ owner: OWNER, delegate: DELEGATE, capUsdc: 87.5, recentBlockhash: HASH });
  assert.equal(b.capRawUnits, "87500000");
  assert.equal(b.approve.opcode, 13);
  assert.equal(b.revoke.opcode, 5);
  assert.ok(b.approve.wireSizeBytes < MAX_TX_BYTES && b.revoke.wireSizeBytes < b.approve.wireSizeBytes);
  const tx = web3.Transaction.from(Buffer.from(b.approve.txBase64, "base64"));
  assert.equal(tx.feePayer?.toBase58(), OWNER);
  assert.equal(tx.instructions.length, 2);
  const ataRef = spl.createAssociatedTokenAccountIdempotentInstruction(new web3.PublicKey(OWNER), new web3.PublicKey(b.ownerUsdcAta), new web3.PublicKey(OWNER), new web3.PublicKey(USDC_MAINNET));
  assert.deepEqual([...tx.instructions[0].data], [...ataRef.data]);
  assert.deepEqual(tx.instructions[0].keys.map((k: any) => k.pubkey.toBase58()), ataRef.keys.map((k: any) => k.pubkey.toBase58()));
  const ap = tx.instructions[1];
  assert.equal(ap.programId.toBase58(), TOKEN_PROGRAM_ID);
  assert.equal(decodeApproveCheckedData(ap.data).amountRaw, 87_500_000n);
  assert.equal(ap.keys[2].pubkey.toBase58(), DELEGATE);
  assert.equal(ap.keys[3].isSigner, true);
  const rtx = web3.Transaction.from(Buffer.from(b.revoke.txBase64, "base64"));
  assert.deepEqual([...rtx.instructions[0].data], [5]);
});

test("guard refuses self-delegation, bad addresses and bad caps", () => {
  assert.throws(() => buildSplGuardTransactions({ owner: OWNER, delegate: OWNER, capUsdc: 10, recentBlockhash: HASH }));
  assert.throws(() => buildSplGuardTransactions({ owner: "nope", delegate: DELEGATE, capUsdc: 10, recentBlockhash: HASH }));
  assert.throws(() => usdcToRaw(0));
  assert.throws(() => usdcToRaw(-5));
});

test("pm-AMM L_eff = L0 * sqrt(T - t), never below L0 at expiry", () => {
  close(effectiveLiquidity(10, 1000 + 3600, 1000), 10 * 60);
  close(effectiveLiquidity(10, 1000, 5000), 10);
});

test("seeded market prices at the seed and holds exactly the deposit", () => {
  const m = pmAmmMath();
  for (const bps of [500, 2500, 5000, 8000, 9500]) {
    const r = seededReserves(bps, 250, 72 * 3600);
    close(m.priceFromReserves(r.reserveYes, r.reserveNo, r.lEff), bps / 10_000, 1e-6);
    close(m.poolValue(bps / 10_000, r.lEff) / 1e6, 250, 1e-6);
  }
});

test("pm-AMM quote takes the 2% fee off the USDC leg before the curve", () => {
  const m = pmAmmMath();
  const r = seededReserves(3000, 250, 72 * 3600);
  const q = quoteSwap(r.reserveYes, r.reserveNo, r.lZero, 1000 + 72 * 3600, 1000, 25, "yes", 100);
  const noFee = m.estimateSwapOutput(r.reserveYes, r.reserveNo, r.lEff, 25e6, "yes").output / 1e6;
  const withFee = m.estimateSwapOutput(r.reserveYes, r.reserveNo, r.lEff, 25e6 * (1 - SWAP_FEE), "yes").output / 1e6;
  close(q.sharesOut, withFee, 1e-6);
  assert.ok(q.sharesOut < noFee);
  close(q.feeUsdc, 0.5);
  assert.equal(Number(q.minOutputRaw), Math.floor(withFee * 1e6 * 0.99));
  assert.ok(q.priceAfter > q.priceBefore);
});

test("cheaper seed (rarer liquidation) means a bigger payout multiple", () => {
  assert.ok(quoteProposedHedge(800, 25).payoutMultiple > quoteProposedHedge(5000, 25).payoutMultiple);
  assert.ok(quoteProposedHedge(5000, 25).payoutMultiple > 1);
});

test("reserves are rescaled from the last accrual to now, price unchanged, quote shrinks", () => {
  const m = pmAmmMath();
  const T = 1_000_000, last = T - 72 * 3600, now = T - 36 * 3600;
  const r = seededReserves(3000, 250, 72 * 3600);
  const s = rescaleReserves(r.reserveYes, r.reserveNo, T, last, now);
  close(s.ratio, Math.sqrt(0.5));
  const lNow = effectiveLiquidity(r.lZero, T, now);
  close(m.priceFromReserves(s.reserveYes, s.reserveNo, lNow), 0.3, 1e-6);
  const stale = quoteSwap(r.reserveYes, r.reserveNo, r.lZero, T, now, 25, "yes", 100, now);
  const fresh = quoteSwap(r.reserveYes, r.reserveNo, r.lZero, T, now, 25, "yes", 100, last);
  assert.ok(fresh.sharesOut < stale.sharesOut);
  close(fresh.priceBefore, 0.3, 1e-6);
  assert.equal(rescaleReserves(10, 20, T, now, now).ratio, 1);
});

test("full cover buys exactly enough YES to pay back the collateral, and costs more than the seed price", () => {
  for (const bps of [500, 2320, 5000, 8000]) {
    const f = fullCoverHedge(bps, 500);
    assert.ok(f.reachable);
    if (!f.reachable) continue;
    assert.ok(f.sharesOut >= 500 && f.sharesOut < 500.01, `${bps}: ${f.sharesOut}`);
    // fee plus price impact: always dearer than buying at the seed probability
    assert.ok(f.costPctOfCover > bps / 10_000, `${bps}`);
    assert.ok(f.costUsdc < 500);
  }
  // rarer liquidation, cheaper cover
  const rare = fullCoverHedge(800, 500), common = fullCoverHedge(6000, 500);
  assert.ok(rare.reachable && common.reachable && rare.costUsdc < common.costUsdc);
});
