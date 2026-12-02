// Wallet Standard discovery and signing, without a wallet adapter library.
// The wallet signs and sends; the app only builds the unsigned transaction.
// Not exercised in this repo's tests: signing is tested by the owner.

import { getBase58Decoder } from "@solana/kit";

export interface WalletAccount {
  address: string;
  publicKey: Uint8Array;
  chains: readonly string[];
  features: readonly string[];
}

interface StandardWallet {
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

export function initWallets(): void {
  window.addEventListener("wallet-standard:register-wallet", (event) => {
    (event as CustomEvent<(api: { register: typeof register }) => void>).detail({ register });
  });
  window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register } }));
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

export async function connectWallet(wallet: StandardWallet): Promise<Connected> {
  const result = await (wallet.features["standard:connect"] as Connect).connect();
  const account = result.accounts[0] ?? wallet.accounts[0];
  if (!account) throw new Error(`${wallet.name} returned no account.`);
  return { name: wallet.name, wallet, account };
}

export async function signAndSend(connected: Connected, transaction: Uint8Array): Promise<string> {
  const feature = connected.wallet.features["solana:signAndSendTransaction"] as SignAndSend;
  const [out] = await feature.signAndSendTransaction({ account: connected.account, transaction, chain: CHAIN });
  if (!out) throw new Error("The wallet returned no signature.");
  return getBase58Decoder().decode(out.signature);
}
