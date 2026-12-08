import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { exitCodeFor, parseArgs, run, UsageError } from "../src/cli.ts";

test("cli parses a perp check the way a trader types it", () => {
  assert.deepEqual(parseArgs(["check", "SOL", "25x", "long", "500"]), { kind: "check", asset: "SOL", side: "LONG", leverage: 25, collateralUsdc: 500, json: false });
  assert.deepEqual(parseArgs(["check", "btc", "short", "20x", "$1,000", "--json"]), { kind: "check", asset: "BTC", side: "SHORT", leverage: 20, collateralUsdc: 1000, json: true });
});

test("cli refuses bad input with a usage error", () => {
  assert.throws(() => parseArgs(["check", "DOGE", "10x", "long", "500"]), UsageError);
  assert.throws(() => parseArgs(["check", "SOL", "500x", "long", "500"]), UsageError);
  assert.throws(() => parseArgs(["wallet", "nope"]), UsageError);
  assert.throws(() => parseArgs(["wallet", "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "--floor", "80"]), UsageError);
  assert.throws(() => parseArgs(["guard", "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "x", "5"]), UsageError);
  assert.throws(() => parseArgs(["quote", "50", "25"]), UsageError);
});

test("cli parses wallet, guard and quote", () => {
  assert.deepEqual(parseArgs(["wallet", "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "--floor", "5"]), { kind: "wallet", wallet: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", floor: 5, json: false });
  const g = parseArgs(["guard", "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph", "50", "--devnet"]);
  assert.equal(g.kind === "guard" && g.network, "devnet");
  assert.deepEqual(parseArgs(["quote", "2320", "5"]), { kind: "quote", seedBps: 2320, usdc: 5, json: false });
  assert.equal(parseArgs([]).kind, "help");
});

test("exit codes let a bot branch on the verdict", () => {
  assert.equal(exitCodeFor("ALLOW"), 0);
  assert.equal(exitCodeFor("OK"), 0);
  assert.equal(exitCodeFor("CAUTION"), 1);
  assert.equal(exitCodeFor("TRAP"), 2);
  assert.equal(exitCodeFor("ALERT"), 2);
});

test("cli quote runs offline and prints the pm-AMM program", async () => {
  const lines: string[] = [];
  const code = await run({ kind: "quote", seedBps: 2320, usdc: 5, json: true }, (s) => lines.push(s));
  assert.equal(code, 0);
  const q = JSON.parse(lines.join("\n"));
  assert.equal(q.programId, "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
  assert.ok(q.sharesOut > 5);
});

test("cli process: bad input exits 64, help exits 0", () => {
  const cli = new URL("../src/cli.ts", import.meta.url).pathname;
  const bad = spawnSync(process.execPath, [cli, "check", "DOGE", "10x", "long", "500"], { encoding: "utf8" });
  assert.equal(bad.status, 64);
  assert.match(bad.stderr, /SOL, BTC or ETH/);
  const help = spawnSync(process.execPath, [cli], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /know if a trade is a trap/);
});
