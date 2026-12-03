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
