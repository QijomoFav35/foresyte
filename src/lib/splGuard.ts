// Non-custodial margin reserve on the plain SPL Token program. No custom program, no custody.
//   ApproveChecked (opcode 13): lets the trader's own keeper/agent wallet move at most `cap` USDC
//     from the trader's USDC account, so it can top up margin before liquidation.
//   Revoke (opcode 5): removes that permission on-chain, even if Foresyte is offline.
// Instruction bytes are encoded here by hand and checked against @solana/spl-token in the tests.

import { web3 } from "./solanaDeps.ts";

export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ATA_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const USDC_DECIMALS = 6;
export const MAX_TX_BYTES = 1232;
export const OP_APPROVE_CHECKED = 13;
export const OP_REVOKE = 5;

export function usdcToRaw(usdc: number): bigint {
  if (!(usdc > 0) || usdc > 10_000_000) throw new Error("Cap must be between 0 and 10,000,000 USDC.");
  return BigInt(Math.round(usdc * 10 ** USDC_DECIMALS));
}

export function encodeApproveChecked(amountRaw: bigint, decimals = USDC_DECIMALS): Uint8Array {
  const data = new Uint8Array(10);
  data[0] = OP_APPROVE_CHECKED;
  new DataView(data.buffer).setBigUint64(1, amountRaw, true);
  data[9] = decimals;
  return data;
}

export function decodeApproveCheckedData(data: Uint8Array): { opcode: number; amountRaw: bigint; decimals: number } {
  if (data.length !== 10 || data[0] !== OP_APPROVE_CHECKED) throw new Error("Not an ApproveChecked instruction.");
  return { opcode: data[0]!, amountRaw: new DataView(data.buffer, data.byteOffset).getBigUint64(1, true), decimals: data[9]! };
}

export function encodeRevoke(): Uint8Array {
  return Uint8Array.of(OP_REVOKE);
}

export function associatedTokenAddress(owner: string, mint: string): string {
  const [ata] = web3.PublicKey.findProgramAddressSync(
    [new web3.PublicKey(owner).toBuffer(), new web3.PublicKey(TOKEN_PROGRAM_ID).toBuffer(), new web3.PublicKey(mint).toBuffer()],
    new web3.PublicKey(ATA_PROGRAM_ID),
  );
  return ata.toBase58();
}

export type GuardTx = {
  kind: "approveChecked" | "revoke";
  opcode: number;
  programId: string;
  dataHex: string;
  accounts: { name: string; pubkey: string; signer: boolean; writable: boolean }[];
  wireSizeBytes: number;
  maxTxBytes: number;
  txBase64: string;
};

export type GuardBundle = {
  network: "mainnet" | "devnet";
  owner: string;
  delegate: string;
  mint: string;
  ownerUsdcAta: string;
  capUsdc: number;
  capRawUnits: string;
  recentBlockhash: string;
  approve: GuardTx;
  revoke: GuardTx;
  note: string;
};

export function buildSplGuardTransactions(args: {
  owner: string;
  delegate: string;
  capUsdc: number;
  network?: "mainnet" | "devnet";
  recentBlockhash: string;
  mint?: string; // override, e.g. a Devnet test USDC for the on-chain proof script
}): GuardBundle {
  const network = args.network ?? "mainnet";
  const mint = args.mint ?? (network === "mainnet" ? USDC_MAINNET : USDC_DEVNET);
  let ownerPk: any, delegatePk: any;
  try { ownerPk = new web3.PublicKey(args.owner); } catch { throw new Error("Owner is not a Solana address."); }
  try { delegatePk = new web3.PublicKey(args.delegate); } catch { throw new Error("Delegate is not a Solana address."); }
  if (ownerPk.equals(delegatePk)) throw new Error("The delegate must be a different wallet from the owner (your keeper or agent wallet).");
  const capRaw = usdcToRaw(args.capUsdc);
  const ata = associatedTokenAddress(args.owner, mint);
  const tokenProgram = new web3.PublicKey(TOKEN_PROGRAM_ID);
  const ataPk = new web3.PublicKey(ata);
  const mintPk = new web3.PublicKey(mint);

  const approveIx = new web3.TransactionInstruction({
    programId: tokenProgram,
    keys: [
      { pubkey: ataPk, isSigner: false, isWritable: true },
      { pubkey: mintPk, isSigner: false, isWritable: false },
      { pubkey: delegatePk, isSigner: false, isWritable: false },
      { pubkey: ownerPk, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(encodeApproveChecked(capRaw)),
  });
  const revokeIx = new web3.TransactionInstruction({
    programId: tokenProgram,
    keys: [
      { pubkey: ataPk, isSigner: false, isWritable: true },
      { pubkey: ownerPk, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(encodeRevoke()),
  });

  // Create the owner's token account if it does not exist yet (ATA program, CreateIdempotent = 1), so a wallet
  // that never held this USDC can still sign the guard. A no-op when the account already exists.
  const createAtaIx = new web3.TransactionInstruction({
    programId: new web3.PublicKey(ATA_PROGRAM_ID),
    keys: [
      { pubkey: ownerPk, isSigner: true, isWritable: true },
      { pubkey: ataPk, isSigner: false, isWritable: true },
      { pubkey: ownerPk, isSigner: false, isWritable: false },
      { pubkey: mintPk, isSigner: false, isWritable: false },
      { pubkey: web3.SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });

  const pack = (kind: GuardTx["kind"], ix: any): GuardTx => {
    const tx = new web3.Transaction({ feePayer: ownerPk, recentBlockhash: args.recentBlockhash });
    if (kind === "approveChecked") tx.add(createAtaIx);
    tx.add(ix);
    const wire = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
    return {
      kind,
      opcode: ix.data[0],
      programId: TOKEN_PROGRAM_ID,
      dataHex: Buffer.from(ix.data).toString("hex"),
      accounts: ix.keys.map((k: any, i: number) => ({
        name: kind === "approveChecked" ? ["source (your USDC account)", "mint (USDC)", "delegate", "owner"][i] : ["source (your USDC account)", "owner"][i],
        pubkey: k.pubkey.toBase58(),
        signer: k.isSigner,
        writable: k.isWritable,
      })),
      wireSizeBytes: wire.length,
      maxTxBytes: MAX_TX_BYTES,
      txBase64: wire.toString("base64"),
    };
  };

  return {
    network,
    owner: args.owner,
    delegate: args.delegate,
    mint,
    ownerUsdcAta: ata,
    capUsdc: args.capUsdc,
    capRawUnits: capRaw.toString(),
    recentBlockhash: args.recentBlockhash,
    approve: pack("approveChecked", approveIx),
    revoke: pack("revoke", revokeIx),
    note: "Unsigned. Your wallet signs and sends. Foresyte never holds keys or funds. The delegate can move at most the cap, only from your USDC account, until you revoke.",
  };
}

const RPC: Record<string, string> = {
  mainnet: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
  devnet: process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com",
};
export function rpcUrl(network: "mainnet" | "devnet"): string { return RPC[network]!; }

export async function latestBlockhash(network: "mainnet" | "devnet"): Promise<string> {
  const conn = new web3.Connection(rpcUrl(network), "confirmed");
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Solana RPC did not answer in 4 s.")), 4000));
  const { blockhash } = (await Promise.race([conn.getLatestBlockhash("confirmed"), timeout])) as { blockhash: string };
  return blockhash;
}
