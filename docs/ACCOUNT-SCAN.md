# Count of the largest Phoenix accounts

Read 2026-12-04T15:36:10.798Z to 2026-12-04T15:38:02.713Z (UTC), 112 s, 102 requests, 0 answered 429. Method at commit `c1c65483c47c336163fac81e7c03a05faab18e43`. No address and no single account's value is in this file.

## Selection

`/v1/exchange/leaderboard` returns all 19762 accounts in one response (anchor time 1796397000). The API sorts only by `pnl1d`, `pnl7d`, `pnl30d` and `pnl_lifetime`, none of them a size. By the owner's choice the accounts are sorted here by `currentAccountValue`, largest first, and the first 100 are taken.

## Method

- Per account `/v1/trader/state/{authority}`: only trader PDA index 0 and its subaccount 0 (the cross account); isolated subaccounts do not count. Positions and stop-loss triggers (also conditional ones) as the app reads them; take-profit is not a stop.
- Effective collateral and maintenance margin come from that subaccount's margin in the API. The stress page reads them from Hawkeye over RPC; that both agree is not verified.
- Class: `classifyAccount` (`packages/core/src/account-class.ts`) reads the stress test's own finding (`stressFinding`) in the scenario a real account opens on: every market moves alike, in the direction that lowers the buffer more, up to the page's slider end, at most 50%. The run stops if a class disagrees with the finding's sentence.
- liquidationFirst (K): the liquidation level is reached first. noStop (K0): the account has no stop. stopsBeyond (K1): it has stops, none reached before liquidation (further away, or on the far side of the move). stopFirst (S): a stop level is reached at or before liquidation. notReached (C): liquidation is not reached within 50%, or the buffer rises.
- Outside N: one market only; no position; no cross account or trader PDA index other than 0; a market missing from `/v1/view/exchange/markets`; maintenance margin of zero.
- At most one request per second; a 429 waits for Retry-After and tries again; after three failed attempts the account counts as failed.

## Numbers

| | Count |
|---|---|
| Selected | 100 |
| read | 100 |
| failed | 0 |
| open (position in the cross account) | 54 |
| multi, N (two or more markets) | 31 |
| liquidationFirst, K | 13 |
| of which noStop, K0 | 12 |
| of which stopsBeyond, K1 | 1 |
| stopFirst, S | 1 |
| notReached, C | 17 |

Added on 7 December 2026 from the same read, without a new request: of the 31 accounts with two or more markets, 28 have no stop-loss trigger on any position and 3 have at least one. This count needs no model.

N = K + S + C and K = K0 + K1 hold (the script stops otherwise).

Outside N: one market 23, no position 46, no cross account 0, trader PDA index not 0 0, market not modelled 0, maintenance margin zero 0.

Opening scenario of the N accounts: Markets rise 22, Markets fall 9. Stop statuses seen: active 18.

These numbers are not on the page and not in the SPEC. One sentence from them is in the hackathon submission: 31 of the 100 largest accounts held two or more markets in one cross-margin account, and 28 of those had no stop-loss on Phoenix.
