# Mainnet facts

Read-only from Solana mainnet over Solana's public RPC at `https://api.mainnet-beta.solana.com` (`getMultipleAccounts`, commitment finalized) by `programs/breaker/examples/mainnet_facts.rs`, decoded with the rise-public account decoders at `930d600`. Global configuration `2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ` at slot 477573984; perp asset map `2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC` and arena headers at slot 477573985. Read on 2026-12-05 00:24 UTC (Unix 1796430268). No transaction was sent.

## Arena accounts

| Group | Header | `num_arenas` |
|---|---|---|
| Global trader index | `HCrPXLByGqRh2szQi3gj7oRdRVBNi1gccAyn4CQCT3HK` | 1 |
| Active trader buffer | `2U32rSzzrQS3eVmGHsnbw5kcqKF3wQXpHGd3hMq5YJok` | 1 |

## Markets (115 perp asset map entries)

`risk_factors` = [maintenance, backstop, high risk] in basis points of initial margin (rise-public `rust/math/src/perp_metadata.rs` line 50). Max leverage is leverage tier 0.

| asset_id | Symbol | Tier-0 max leverage | risk_factors | isolated_only | On Breaker's allowlist |
|---|---|---|---|---|---|
| 0 | SOL | 25x | [5000, 2000, 1000] | 0 | yes |
| 1 | BTC | 40x | [5000, 2000, 1000] | 0 | yes |
| 2 | ETH | 25x | [5000, 2000, 1000] | 0 | yes |
| 3 | XRP | 15x | [5000, 2000, 1000] | 0 | no |
| 4 | HYPE | 10x | [5000, 2000, 1000] | 0 | no |
| 5 | SKR | 3x | [5000, 2000, 1000] | 1 | no |
| 6 | BNB | 10x | [5000, 2000, 1000] | 0 | no |
| 7 | DOGE | 10x | [5000, 2000, 1000] | 0 | no |
| 8 | AAVE | 10x | [5000, 2000, 1000] | 0 | no |
| 9 | SUI | 10x | [5000, 2000, 1000] | 0 | no |
| 10 | ZEC | 10x | [5000, 2000, 1000] | 0 | no |
| 11 | TAO | 5x | [5000, 2000, 1000] | 0 | no |
| 12 | LIT | 5x | [5000, 2000, 1000] | 0 | no |
| 13 | MON | 5x | [5000, 2000, 1000] | 0 | no |
| 14 | NEAR | 10x | [5000, 2000, 1000] | 0 | no |
| 15 | XPL | 10x | [5000, 2000, 1000] | 0 | no |
| 16 | FARTCOIN | 10x | [5000, 2000, 1000] | 0 | no |
| 17 | ENA | 10x | [5000, 2000, 1000] | 0 | no |
| 18 | CHIP | 5x | [5000, 2000, 1000] | 0 | no |
| 19 | MEGA | 5x | [5000, 2000, 1000] | 0 | no |
| 21 | WTIOIL | 20x | [5000, 2000, 1000] | 1 | no |
| 22 | JTO | 5x | [5000, 2000, 1000] | 0 | no |
| 24 | VVV | 5x | [5000, 2000, 1000] | 0 | no |
| 25 | JUP | 10x | [5000, 2000, 1000] | 0 | no |
| 26 | PUMP | 10x | [5000, 2000, 1000] | 0 | no |
| 29 | MET | 5x | [5000, 2000, 1000] | 0 | no |
| 30 | WLD | 10x | [5000, 2000, 1000] | 0 | no |
| 31 | ONDO | 10x | [5000, 2000, 1000] | 0 | no |
| 32 | RENDER | 5x | [5000, 2000, 1000] | 0 | no |
| 33 | VIRTUAL | 5x | [5000, 2000, 1000] | 0 | no |
| 34 | MORPHO | 5x | [5000, 2000, 1000] | 0 | no |
| 35 | FET | 5x | [5000, 2000, 1000] | 0 | no |
| 36 | ADA | 10x | [5000, 2000, 1000] | 0 | no |
| 37 | XLM | 5x | [5000, 2000, 1000] | 0 | no |
| 38 | TRX | 10x | [5000, 2000, 1000] | 0 | no |
| 39 | NVDA | 20x | [5000, 2000, 1000] | 0 | no |
| 40 | AAPL | 20x | [5000, 2000, 1000] | 0 | no |
| 41 | SPCX | 15x | [5000, 2000, 1000] | 0 | no |
| 42 | TSLA | 20x | [5000, 2000, 1000] | 0 | no |
| 43 | GOOGL | 20x | [5000, 2000, 1000] | 0 | no |
| 44 | MU | 15x | [5000, 2000, 1000] | 0 | no |
| 45 | AMD | 10x | [5000, 2000, 1000] | 0 | no |
| 46 | INTC | 10x | [5000, 2000, 1000] | 0 | no |
| 47 | CRWV | 10x | [5000, 2000, 1000] | 0 | no |
| 48 | MSFT | 20x | [5000, 2000, 1000] | 0 | no |
| 49 | META | 20x | [5000, 2000, 1000] | 0 | no |
| 50 | AMZN | 20x | [5000, 2000, 1000] | 0 | no |
| 51 | COIN | 10x | [5000, 2000, 1000] | 0 | no |
| 52 | CRCL | 10x | [5000, 2000, 1000] | 0 | no |
| 53 | HOOD | 10x | [5000, 2000, 1000] | 0 | no |
| 54 | MSTR | 10x | [5000, 2000, 1000] | 0 | no |
| 55 | ANSEM | 3x | [5000, 2000, 1000] | 1 | no |
| 56 | SKHY | 10x | [5000, 2000, 1000] | 0 | no |
| 57 | TSM | 10x | [5000, 2000, 1000] | 0 | no |
| 58 | ASML | 10x | [5000, 2000, 1000] | 0 | no |
| 59 | QCOM | 10x | [5000, 2000, 1000] | 0 | no |
| 60 | ARM | 10x | [5000, 2000, 1000] | 0 | no |
| 61 | CBRS | 10x | [5000, 2000, 1000] | 0 | no |
| 62 | AMAT | 10x | [5000, 2000, 1000] | 0 | no |
| 63 | NBIS | 10x | [5000, 2000, 1000] | 0 | no |
| 64 | PLTR | 10x | [5000, 2000, 1000] | 0 | no |
| 65 | BABA | 10x | [5000, 2000, 1000] | 0 | no |
| 66 | AVGO | 10x | [5000, 2000, 1000] | 0 | no |
| 67 | CRV | 10x | [5000, 2000, 1000] | 0 | no |
| 68 | LINK | 10x | [5000, 2000, 1000] | 0 | no |
| 69 | CRWD | 10x | [5000, 2000, 1000] | 0 | no |
| 70 | MRVL | 10x | [5000, 2000, 1000] | 0 | no |
| 71 | IREN | 10x | [5000, 2000, 1000] | 0 | no |
| 72 | NET | 10x | [5000, 2000, 1000] | 0 | no |
| 73 | NFLX | 10x | [5000, 2000, 1000] | 0 | no |
| 74 | MRNA | 10x | [5000, 2000, 1000] | 0 | no |
| 75 | LLY | 10x | [5000, 2000, 1000] | 0 | no |
| 76 | DELL | 10x | [5000, 2000, 1000] | 0 | no |
| 77 | ORCL | 10x | [5000, 2000, 1000] | 0 | no |
| 78 | SPY | 20x | [5000, 2000, 1000] | 0 | no |
| 79 | QQQ | 20x | [5000, 2000, 1000] | 0 | no |
| 80 | PONS | 3x | [5000, 2000, 1000] | 1 | no |
| 81 | STONK | 3x | [5000, 2000, 1000] | 1 | no |
| 82 | UNI | 10x | [5000, 2000, 1000] | 0 | no |
| 83 | AVAX | 10x | [5000, 2000, 1000] | 0 | no |
| 84 | ARB | 15x | [5000, 2000, 1000] | 0 | no |
| 85 | FIL | 5x | [5000, 2000, 1000] | 0 | no |
| 86 | LTC | 10x | [5000, 2000, 1000] | 0 | no |
| 87 | kBONK | 10x | [5000, 2000, 1000] | 0 | no |
| 88 | kSHIB | 10x | [5000, 2000, 1000] | 0 | no |
| 89 | kPEPE | 10x | [5000, 2000, 1000] | 0 | no |
| 90 | RAY | 5x | [5000, 2000, 1000] | 0 | no |
| 92 | ZRO | 5x | [5000, 2000, 1000] | 0 | no |
| 93 | OPEN | 5x | [5000, 2000, 1000] | 0 | no |
| 94 | TLT | 20x | [5000, 2000, 1000] | 0 | no |
| 95 | IBM | 10x | [5000, 2000, 1000] | 0 | no |
| 96 | ORCA | 5x | [5000, 2000, 1000] | 0 | no |
| 100 | KLAC | 5x | [5000, 2000, 1000] | 0 | no |
| 101 | AERO | 3x | [5000, 2000, 1000] | 0 | no |
| 102 | DRV | 3x | [5000, 2000, 1000] | 1 | no |
| 103 | ORE | 3x | [5000, 2000, 1000] | 1 | no |
| 104 | METADAO | 3x | [5000, 2000, 1000] | 1 | no |
| 108 | PANW | 10x | [5000, 2000, 1000] | 0 | no |
| 109 | CSCO | 5x | [5000, 2000, 1000] | 0 | no |
| 110 | ANT | 20x | [5000, 2000, 1000] | 0 | no |
| 111 | SHAZ | 10x | [5000, 2000, 1000] | 0 | no |
| 112 | CRDO | 10x | [5000, 2000, 1000] | 0 | no |
| 113 | CRM | 10x | [5000, 2000, 1000] | 0 | no |
| 114 | SNOW | 10x | [5000, 2000, 1000] | 0 | no |
| 115 | SOXL | 10x | [5000, 2000, 1000] | 0 | no |
| 65556 | GOLD | 25x | [5000, 2000, 1000] | 1 | no |
| 65627 | BP | 5x | [5000, 2000, 1000] | 1 | no |
| 65633 | TXN | 5x | [5000, 2000, 1000] | 0 | no |
| 65634 | PEARL | 3x | [5000, 2000, 1000] | 1 | no |
| 65641 | EURUSD | 100x | [5000, 2000, 1000] | 0 | no |
| 65642 | GBPUSD | 100x | [5000, 2000, 1000] | 0 | no |
| 65643 | USDJPY | 100x | [5000, 2000, 1000] | 0 | no |
| 131095 | SNDK | 15x | [5000, 2000, 1000] | 0 | no |
| 131099 | SILVER | 25x | [5000, 2000, 1000] | 1 | no |
| 131100 | COPPER | 20x | [5000, 2000, 1000] | 1 | no |

## Allowlist check

`ALLOWED_ASSET_IDS` = [0, 1, 2].

- 0: SOL, 25x, maintenance factor 5000, isolated_only 0
- 1: BTC, 40x, maintenance factor 5000, isolated_only 0
- 2: ETH, 25x, maintenance factor 5000, isolated_only 0

## Liquidation fee

Global configuration at slot 477573984, perp asset map at slot 477573985 (the same reads as above). Fields as rise-public `930d600` names them: `rust/accounts/src/global_config.rs` line 249 and the accessor after it, `rust/accounts/src/perp_asset_map/metadata.rs` lines 75, 76 and 125. A market's `liquidation_fee_bps` applies only if its `has_liquidation_fee_override` flag is set; otherwise the global default applies.

- `global_liquidation_fee_bps`: 0
- `liquidation_fee_exchange_portion_bps`: 0 (the share of each liquidation fee routed to the exchange fee pool)

| Symbol | asset_id | has_liquidation_fee_override | liquidation_fee_bps | Effective rate (bps) |
|---|---|---|---|---|
| SOL | 0 | false | 0 | 0 |
| BTC | 1 | false | 0 | 0 |
| ETH | 2 | false | 0 | 0 |
| NVDA | 39 | false | 0 | 0 |

## Transfer fee tiers

Perp asset map at slot 477573985. Field `transfer_fee_tiers` as rise-public `930d600` names it: `rust/accounts/src/perp_asset_map/metadata.rs` lines 57-61 and 69, four tiers of (`position_size_limit` in base lots, `fee_rate` in basis points). The rate is the haircut on a transfer of a position to Phoenix's backstop. What the rate is applied to is not stated in rise-public; see `review/REPORT-LIQUIDATION.md`.

| Symbol | asset_id | Tier 1 | Tier 2 | Tier 3 | Tier 4 | Lowest rate (bps) | Highest rate (bps) |
|---|---|---|---|---|---|---|---|
| SOL | 0 | 100000: 100 | 500000: 200 | 1000000: 300 | 10000000: 400 | 100 | 400 |
| BTC | 1 | 100000: 100 | 500000: 200 | 1000000: 300 | 10000000: 400 | 100 | 400 |
| ETH | 2 | 100000: 100 | 500000: 200 | 1000000: 300 | 10000000: 400 | 100 | 400 |
| NVDA | 39 | 100000: 100 | 500000: 200 | 1000000: 300 | 10000000: 400 | 100 | 400 |
