// MCP smoke test: start the built plugin (dist/plugin.mjs) and speak MCP 2026-07-28 to it over stdio,
// the way PayBox and other clients do. Checks the perp tools are listed with valid input schemas, and that a
// tool call with bad input is refused by the schema without touching the network.
// Needs `pnpm build` first; skipped when the bundle is missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";

const BUNDLE = new URL("../dist/plugin.mjs", import.meta.url).pathname;
const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "foresyte-smoke", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };

async function rpc(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const child = spawn(process.execPath, [BUNDLE], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, FORESYTE_URL: "http://127.0.0.1:9" } });
  const lines = createInterface({ input: child.stdout! });
  child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id: 7, method, params: { ...params, _meta: meta } }) + "\n");
  try {
    for await (const line of lines) {
      const msg = JSON.parse(line);
      if (msg.id === 7) return msg;
    }
  } finally { child.kill(); }
  throw new Error("no response");
}

const skip = !existsSync(BUNDLE) && "run pnpm build first";

test("tools/list includes the four perp tools with object input schemas", { skip }, async () => {
  const res = await rpc("tools/list");
  assert.ok(res.result, JSON.stringify(res.error));
  const tools = res.result.tools as { name: string; inputSchema: { type: string; properties: Record<string, unknown> } }[];
  const names = tools.map((t) => t.name);
  for (const n of ["perp_trap_check", "perp_wallet_watch", "build_spl_guard", "perp_deep_audit", "pm_amm_hedge", "trap_check", "deep_scan"]) assert.ok(names.includes(n), n);
  const perp = tools.find((t) => t.name === "perp_trap_check")!;
  assert.equal(perp.inputSchema.type, "object");
  for (const k of ["asset", "side", "collateralUsdc", "leverage"]) assert.ok(k in perp.inputSchema.properties, k);
  const guard = tools.find((t) => t.name === "build_spl_guard")!;
  assert.ok("delegateWallet" in guard.inputSchema.properties);
});

test("a perp tool call with an unsupported asset is refused by the schema", { skip }, async () => {
  const res = await rpc("tools/call", { name: "perp_trap_check", arguments: { asset: "DOGE", side: "LONG", collateralUsdc: 500, leverage: 10 } });
  const refused = !!res.error || res.result?.isError === true;
  assert.ok(refused, JSON.stringify(res).slice(0, 300));
});

test("pm_amm_hedge refuses an out-of-range seed by schema", { skip }, async () => {
  const res = await rpc("tools/call", { name: "pm_amm_hedge", arguments: { action: "quote", seedBps: 50 } });
  assert.ok(!!res.error || res.result?.isError === true, JSON.stringify(res).slice(0, 300));
});
