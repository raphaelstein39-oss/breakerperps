import { expect, test } from "bun:test";
import { getBase58Encoder } from "@solana/kit";
import { connectWallet, initWallets, signAndSend, solanaWallets, type WalletAccount } from "../src/wallet";

const account = (address: string): WalletAccount => ({ address, publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: [] });

function fakeWallet(name: string, opts: { chains?: string[]; features?: string[]; accounts?: WalletAccount[] } = {}) {
  const calls: unknown[] = [];
  const accounts = opts.accounts ?? [account("Acc1111111111111111111111111111111111111111")];
  const features: Record<string, unknown> = {};
  for (const f of opts.features ?? ["standard:connect", "solana:signAndSendTransaction"]) features[f] = {};
  if ("standard:connect" in features) features["standard:connect"] = { connect: async () => ({ accounts }) };
  if ("solana:signAndSendTransaction" in features)
    features["solana:signAndSendTransaction"] = {
      signAndSendTransaction: async (input: unknown) => {
        calls.push(input);
        return [{ signature: new Uint8Array(64).fill(7) }];
      },
    };
  return { wallet: { name, icon: "", chains: opts.chains ?? ["solana:mainnet"], accounts, features }, calls };
}

test("wallets registered before and after app-ready are found; only mainnet wallets that can sign and send are offered", () => {
  const target = new EventTarget();
  const early = fakeWallet("Early");
  // A wallet that loaded first listens for app-ready.
  target.addEventListener("wallet-standard:app-ready", (e) => (e as CustomEvent).detail.register(early.wallet));
  initWallets(target);
  const late = fakeWallet("Late");
  const devnetOnly = fakeWallet("Devnet", { chains: ["solana:devnet"] });
  const cannotSend = fakeWallet("SignOnly", { features: ["standard:connect"] });
  for (const w of [late, devnetOnly, cannotSend])
    target.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: ({ register }: { register: (w: unknown) => void }) => register(w.wallet) }));
  expect(solanaWallets().map((w) => w.name)).toEqual(["Early", "Late"]);
});

test("connect picks the account that owns the loaded Phoenix account", async () => {
  const owner = "Own1111111111111111111111111111111111111111";
  const w = fakeWallet("Multi", { accounts: [account("Other111111111111111111111111111111111111111"), account(owner)] });
  expect((await connectWallet(w.wallet as never, owner)).account.address).toBe(owner);
  expect((await connectWallet(w.wallet as never, "Unknown")).account.address).toBe("Other111111111111111111111111111111111111111");
});

test("signAndSend asks for solana:mainnet with the connected account and returns the base58 signature", async () => {
  const w = fakeWallet("One");
  const connected = await connectWallet(w.wallet as never);
  const tx = new Uint8Array([1, 2, 3]);
  const sig = await signAndSend(connected, tx);
  expect(w.calls).toEqual([{ account: connected.account, transaction: tx, chain: "solana:mainnet" }]);
  expect(getBase58Encoder().encode(sig)).toEqual(new Uint8Array(64).fill(7));
});

// H91 (owner, 5 December): with Phantom locked a click opened nothing. Hypothesis from code: the app keeps
// the account object it got at connect; a Wallet Standard wallet that locks drops its account (reference
// wallet anza-xyz/wallet-standard packages/wallets/ghost/src/wallet.ts, #disconnected), signAndSend then
// throws "not connected" (line 195) without opening the wallet, and after unlocking it holds a new account
// object, so the old one fails its identity check "invalid account" (line 202). This fake wallet behaves
// like that reference.
function lockingWallet(address: string) {
  let current: WalletAccount | null = account(address);
  const calls: { connect: number; signed: WalletAccount[] } = { connect: 0, signed: [] };
  const wallet = {
    name: "Locking",
    icon: "",
    chains: ["solana:mainnet"],
    get accounts() {
      return current ? [current] : [];
    },
    features: {
      "standard:connect": {
        connect: async () => {
          calls.connect++;
          if (!current) current = account(address); // unlocking: a new account object
          return { accounts: [current] };
        },
      },
      "solana:signAndSendTransaction": {
        signAndSendTransaction: async (input: { account: WalletAccount }) => {
          if (!current) throw new Error("not connected");
          if (input.account !== current) throw new Error("invalid account");
          calls.signed.push(input.account);
          return [{ signature: new Uint8Array(64).fill(7) }];
        },
      },
    },
  };
  return { wallet, calls, lock: () => (current = null) };
}

test("H91: after the wallet locked, signing asks the wallet to connect again and signs with its current account", async () => {
  const addr = "Own1111111111111111111111111111111111111111";
  const w = lockingWallet(addr);
  const connected = await connectWallet(w.wallet as never, addr);
  w.lock();
  await signAndSend(connected, new Uint8Array([1, 2, 3]));
  expect(w.calls.connect).toBe(2);
  expect(w.calls.signed.length).toBe(1);
  expect(w.calls.signed[0]!.address).toBe(addr);
});

test("H91: a wallet that stays connected is not asked to connect again", async () => {
  const addr = "Own1111111111111111111111111111111111111111";
  const w = lockingWallet(addr);
  const connected = await connectWallet(w.wallet as never, addr);
  await signAndSend(connected, new Uint8Array([1]));
  expect(w.calls.connect).toBe(1);
});

test("H91: if the wallet comes back with a different account, nothing is signed", async () => {
  const w = lockingWallet("Own1111111111111111111111111111111111111111");
  const connected = await connectWallet(w.wallet as never, "Own1111111111111111111111111111111111111111");
  const other = { ...connected, account: account("Other111111111111111111111111111111111111111") };
  await expect(signAndSend(other, new Uint8Array([1]))).rejects.toThrow("Locking is not connected to Other111111111111111111111111111111111111111. Nothing was signed.");
  expect(w.calls.signed.length).toBe(0);
});
