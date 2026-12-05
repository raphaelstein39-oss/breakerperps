// Wallet Standard discovery and signing, without a wallet adapter library.
// The wallet signs and sends; the app only builds the unsigned transaction.
// Unit-tested with a fake wallet (app/test/wallet.test.ts); signing with a
// real wallet is tested by the owner.

import { getBase58Decoder } from "@solana/kit";

export interface WalletAccount {
  address: string;
  publicKey: Uint8Array;
  chains: readonly string[];
  features: readonly string[];
}

export interface StandardWallet {
  name: string;
  icon: string;
  chains: readonly string[];
  accounts: readonly WalletAccount[];
  features: Record<string, unknown>;
}

type Connect = { connect(): Promise<{ accounts: readonly WalletAccount[] }> };
type SignAndSend = {
  signAndSendTransaction(input: { account: WalletAccount; transaction: Uint8Array; chain: string }): Promise<{ signature: Uint8Array }[]>;
};

const CHAIN = "solana:mainnet";
const found: StandardWallet[] = [];

function register(...wallets: StandardWallet[]): () => void {
  for (const w of wallets) if (!found.includes(w)) found.push(w);
  return () => undefined;
}

export function initWallets(target: EventTarget = window): void {
  target.addEventListener("wallet-standard:register-wallet", (event) => {
    (event as CustomEvent<(api: { register: typeof register }) => void>).detail({ register });
  });
  target.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register } }));
}

export function solanaWallets(): StandardWallet[] {
  return found.filter(
    (w) => w.chains.includes(CHAIN) && "standard:connect" in w.features && "solana:signAndSendTransaction" in w.features,
  );
}

export interface Connected {
  name: string;
  wallet: StandardWallet;
  account: WalletAccount;
}

/** Connects and picks the account that owns the loaded Phoenix account, if the wallet has it. */
export async function connectWallet(wallet: StandardWallet, preferAddress?: string): Promise<Connected> {
  const result = await (wallet.features["standard:connect"] as Connect).connect();
  const accounts = result.accounts.length ? result.accounts : wallet.accounts;
  const account = accounts.find((a) => a.address === preferAddress) ?? accounts[0];
  if (!account) throw new Error(`${wallet.name} returned no account.`);
  return { name: wallet.name, wallet, account };
}

export async function signAndSend(connected: Connected, transaction: Uint8Array): Promise<string> {
  // H91: a wallet that locked since connect drops its account, and after unlocking holds a new account
  // object; sign with the wallet's current object for the same address, connecting again if it has none.
  const address = connected.account.address;
  let account = connected.wallet.accounts.find((a) => a.address === address);
  if (!account) {
    const result = await (connected.wallet.features["standard:connect"] as Connect).connect();
    account = result.accounts.find((a) => a.address === address);
  }
  if (!account) throw new Error(`${connected.name} is not connected to ${address}. Nothing was signed.`);
  const feature = connected.wallet.features["solana:signAndSendTransaction"] as SignAndSend;
  const [out] = await feature.signAndSendTransaction({ account, transaction, chain: CHAIN });
  if (!out) throw new Error("The wallet returned no signature.");
  return getBase58Decoder().decode(out.signature);
}
