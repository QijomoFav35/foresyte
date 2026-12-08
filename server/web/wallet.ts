// Browser wallet bridge for Phantom, Solflare and Backpack (their injected Solana providers).
// Built into server/public/wallet.js with esbuild. The page picks the wallet; nothing connects on its own
// except a silent reconnect to the wallet used last, which only answers if that wallet already trusts this site.
import { Buffer } from "buffer";
import { Transaction, Connection } from "@solana/web3.js";

type Provider = {
  publicKey?: { toString(): string } | null;
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<unknown>;
  disconnect?(): Promise<void>;
  signAndSendTransaction?(tx: Transaction): Promise<{ signature: string } | string>;
  signTransaction?(tx: Transaction): Promise<Transaction>;
};

type WalletInfo = { id: "phantom" | "solflare" | "backpack"; name: string; url: string; detected: boolean };

const KNOWN: { id: WalletInfo["id"]; name: string; url: string; find(): Provider | null }[] = [
  { id: "phantom", name: "Phantom", url: "https://phantom.com/download", find: () => { const w = window as any; return w.phantom?.solana?.isPhantom ? w.phantom.solana : w.solana?.isPhantom ? w.solana : null; } },
  { id: "solflare", name: "Solflare", url: "https://solflare.com/download", find: () => (window as any).solflare ?? null },
  { id: "backpack", name: "Backpack", url: "https://backpack.app/download", find: () => (window as any).backpack ?? null },
];
const LAST = "foresyte:wallet";

let current: { id: WalletInfo["id"]; name: string; p: Provider } | null = null;

function list(): WalletInfo[] {
  return KNOWN.map((k) => ({ id: k.id, name: k.name, url: k.url, detected: !!k.find() }));
}

function remember(id: string | null) {
  try { if (id) localStorage.setItem(LAST, id); else localStorage.removeItem(LAST); } catch {}
}

async function connect(id: WalletInfo["id"]): Promise<{ name: string; publicKey: string }> {
  const k = KNOWN.find((x) => x.id === id);
  const p = k?.find();
  if (!k || !p) throw new Error(`${k?.name ?? "That wallet"} is not installed in this browser.`);
  await p.connect();
  const pk = p.publicKey?.toString();
  if (!pk) throw new Error(`${k.name} did not share an address.`);
  current = { id: k.id, name: k.name, p };
  remember(k.id);
  return { name: k.name, publicKey: pk };
}

// After a reload: reconnect only to the wallet used last, and only if it already trusts this site (no popup).
async function reconnect(): Promise<{ name: string; publicKey: string } | null> {
  let id: string | null = null;
  try { id = localStorage.getItem(LAST); } catch {}
  const k = KNOWN.find((x) => x.id === id);
  const p = k?.find();
  if (!k || !p) return null;
  try {
    await p.connect({ onlyIfTrusted: true });
    const pk = p.publicKey?.toString();
    if (!pk) return null;
    current = { id: k.id, name: k.name, p };
    return { name: k.name, publicKey: pk };
  } catch { return null; }
}

// Disconnect in the wallet itself, and forget it so a reload does not reconnect.
async function disconnect(): Promise<void> {
  const c = current;
  current = null;
  remember(null);
  try { await c?.p.disconnect?.(); } catch {}
}

async function signAndSend(txBase64: string, rpc: string): Promise<string> {
  if (!current) throw new Error("Connect a wallet first.");
  const tx = Transaction.from(Buffer.from(txBase64, "base64"));
  const p = current.p;
  if (p.signAndSendTransaction) {
    const r = await p.signAndSendTransaction(tx);
    return typeof r === "string" ? r : r.signature;
  }
  if (!p.signTransaction) throw new Error("This wallet cannot sign transactions.");
  const signed = await p.signTransaction(tx);
  return new Connection(rpc, "confirmed").sendRawTransaction(signed.serialize());
}

(window as any).FsWallet = { list, connect, reconnect, disconnect, signAndSend, version: 3 };
