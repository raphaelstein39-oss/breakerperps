// Copied unchanged from Documents/Breaker/wallet-test-2026-12-05/fakewallet.js (the owner's browser test of
// 5 December, REVIEW-app-keeper-3.md Nachtrag 25). Used only by scripts/wallet-check.mjs; never part of the app.
// Fake Wallet Standard wallet "Testwallet" for UI wiring tests. Holds no key, signs nothing.
// Control from the test via window.__tw:
//   __tw.calls[i]            every connect() call: {i, t, wallet, settled, how, address}
//   __tw.resolve(i, address) answer call i with that address (wallet then holds that account)
//   __tw.reject(i, what)     reject call i; what: string -> Error(what); {raw: v} -> reject(v) as-is
//   __tw.auto = [...]        optional plan for the NEXT calls: {kind:'hang'} | {kind:'resolve', after, address} | {kind:'reject', after, message}
//   __tw.lock()              drop all accounts (as after locking), emits change
//   __tw.signCalls           every signAndSendTransaction call
//   __tw.signMode            'reject' (default) | 'resolve'
//   __tw.registerLate(name)  register another wallet now (tests app-ready-before-register order)
(() => {
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function b58decode(s) {
    let n = 0n;
    for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
    const out = [];
    while (n > 0n) { out.unshift(Number(n & 0xffn)); n >>= 8n; }
    for (const c of s) { if (c === "1") out.unshift(0); else break; }
    while (out.length < 32) out.unshift(0);
    return new Uint8Array(out);
  }
  const tw = (window.__tw = {
    calls: [], signCalls: [], auto: [], pending: {}, unhandled: [], wallets: [], signMode: "reject",
    registered: [], log: [],
  });
  window.addEventListener("unhandledrejection", (e) => {
    tw.unhandled.push(String(e.reason && e.reason.stack ? e.reason.stack : e.reason));
  });
  const ICON = "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');

  function makeWallet(name) {
    const listeners = { change: [] };
    const w = {
      version: "1.0.0",
      name,
      icon: ICON,
      chains: ["solana:mainnet", "solana:devnet"],
      accounts: [],
      features: {},
    };
    const account = (address) =>
      Object.freeze({
        address,
        publicKey: b58decode(address),
        chains: ["solana:mainnet"],
        features: ["solana:signAndSendTransaction"],
        __made: performance.now(),
      });
    const setAccounts = (list) => {
      w.accounts = list;
      for (const l of listeners.change) l({ accounts: list });
    };
    w.__setAccounts = setAccounts;
    w.features["standard:connect"] = {
      version: "1.0.0",
      connect: (input) => {
        const i = tw.calls.length;
        const rec = { i, t: Date.now(), wallet: name, settled: false, how: null, address: null, input: input ?? null };
        tw.calls.push(rec);
        return new Promise((resolve, reject) => {
          tw.pending[i] = {
            resolve: (address) => {
              if (rec.settled) return;
              rec.settled = true; rec.how = "resolved"; rec.address = address;
              const acc = account(address);
              setAccounts([acc]);
              resolve({ accounts: [acc] });
            },
            reject: (what) => {
              if (rec.settled) return;
              rec.settled = true; rec.how = "rejected";
              if (what && typeof what === "object" && "raw" in what) reject(what.raw);
              else reject(new Error(what ?? "Rejected by Testwallet"));
            },
          };
          const plan = tw.auto.shift();
          if (plan && plan.kind === "resolve") setTimeout(() => tw.pending[i].resolve(plan.address), plan.after ?? 0);
          if (plan && plan.kind === "reject") setTimeout(() => tw.pending[i].reject(plan.message), plan.after ?? 0);
        });
      },
    };
    w.features["standard:events"] = {
      version: "1.0.0",
      on: (ev, fn) => {
        (listeners[ev] ||= []).push(fn);
        return () => { listeners[ev] = listeners[ev].filter((f) => f !== fn); };
      },
    };
    w.features["solana:signAndSendTransaction"] = {
      version: "1.0.0",
      supportedTransactionVersions: ["legacy", 0],
      signAndSendTransaction: async (...inputs) => {
        const inp = inputs[0];
        tw.signCalls.push({
          t: Date.now(),
          address: inp.account && inp.account.address,
          chain: inp.chain,
          accountIsCurrent: w.accounts.includes(inp.account),
          accountMade: inp.account && inp.account.__made,
          bytes: inp.transaction ? inp.transaction.length : null,
        });
        if (tw.signMode === "resolve") return [{ signature: new Uint8Array(64).fill(7) }];
        throw new Error("Testwallet refused to sign (test stop).");
      },
    };
    return w;
  }

  function register(w) {
    // Order A: app is already listening -> it answers this event.
    window.dispatchEvent(
      new CustomEvent("wallet-standard:register-wallet", {
        detail: (api) => { tw.registered.push(w.name + ":register-event"); api.register(w); },
      }),
    );
    // Order B: app becomes ready later -> it dispatches app-ready with register.
    window.addEventListener("wallet-standard:app-ready", (e) => {
      tw.registered.push(w.name + ":app-ready");
      e.detail.register(w);
    });
  }
  tw.makeWallet = makeWallet;
  tw.registerLate = (name) => { const w = makeWallet(name); tw.wallets.push(w); register(w); return w.name; };
  tw.resolve = (i, a) => tw.pending[i].resolve(a);
  tw.reject = (i, what) => tw.pending[i].reject(what);
  tw.lock = (name) => { for (const w of tw.wallets) if (!name || w.name === name) w.__setAccounts([]); };
  tw.accounts = (name) => tw.wallets.filter((w) => !name || w.name === name).map((w) => w.accounts.map((a) => a.address));

  const names = (window.__twNames && window.__twNames.length) ? window.__twNames : ["Testwallet"];
  if (!window.__twSkipInitial) for (const n of names) tw.registerLate(n);
})();
