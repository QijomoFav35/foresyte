// Browser wallet bridge: Solflare first, Phantom second. Built into server/public/wallet.js with esbuild.
import { Buffer } from "buffer";
import { Transaction, Connection } from "@solana/web3.js";

type Provider = { publicKey?: { toString(): string }; isConnected?: boolean; connect(): Promise<unknown>; disconnect?(): Promise<void>;
  signAndSendTransaction?(tx: Transaction): Promise<{ signature: string } | string>; signTransaction?(tx: Transaction): Promise<Transaction> };

function pick(): { name: string; p: Provider } | null {
  const w = window as any;
  if (w.solflare?.isSolflare || w.solflare) return { name: "Solflare", p: w.solflare };
  if (w.phantom?.solana?.isPhantom) return { name: "Phantom", p: w.phantom.solana };
  if (w.solana?.isPhantom) return { name: "Phantom", p: w.solana };
  return null;
}

let current: { name: string; p: Provider } | null = null;

async function connect(): Promise<{ name: string; publicKey: string }> {
  current = pick();
  if (!current) throw new Error("No Solana wallet found. Install Solflare or Phantom, then reload.");
  await current.p.connect();
  const pk = current.p.publicKey?.toString();
  if (!pk) throw new Error(`${current.name} did not share an address.`);
  return { name: current.name, publicKey: pk };
}

// Silent reconnect after a page reload: the wallet only answers if it already trusts this site, so no popup.
async function reconnect(): Promise<{ name: string; publicKey: string } | null> {
  const found = pick();
  if (!found) return null;
  try {
    await (found.p as any).connect({ onlyIfTrusted: true });
    const pk = found.p.publicKey?.toString();
    if (!pk) return null;
    current = found;
    return { name: found.name, publicKey: pk };
  } catch { return null; }
}

async function disconnect(): Promise<void> {
  try { await current?.p.disconnect?.(); } catch {}
  current = null;
}

async function signAndSend(txBase64: string, rpc: string): Promise<string> {
  if (!current) await connect();
  const tx = Transaction.from(Buffer.from(txBase64, "base64"));
  const p = current!.p;
  if (p.signAndSendTransaction) {
    const r = await p.signAndSendTransaction(tx);
    return typeof r === "string" ? r : r.signature;
  }
  if (!p.signTransaction) throw new Error("This wallet cannot sign transactions.");
  const signed = await p.signTransaction(tx);
  return new Connection(rpc, "confirmed").sendRawTransaction(signed.serialize());
}

(window as any).FsWallet = { connect, reconnect, disconnect, signAndSend, available: () => pick()?.name ?? null };
