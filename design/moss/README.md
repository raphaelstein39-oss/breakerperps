# Moss Light preview

Saved on 3 December 2026 from ChatGPT's interactive preview. It shows how the app should look. `SPEC.md` says how it behaves; where the two differ, `SPEC.md` wins.

## Files

| File | Use |
|---|---|
| `Breaker-Moss-Light-Desktop-Mobile.html` | The preview as saved. Open it in a browser. It has a desktop/phone switch and four start views. Two lines hold embedded fonts and are about 150,000 characters long; do not read this file line by line. |
| `preview-source-readable.html` | The same app with the font data and licence text removed and the CSS on separate lines. For reading the markup, styles and the example model. |
| `screens/` | Renders by Claude at 1260 px and at 390 x 844 px: comparison, stress test, rule, armed rule, receipt. |
| `../Breaker-Claude-Design-Handoff.md` | ChatGPT's written handoff: colours, type, copy, phone layout, acceptance list. |

## Where the preview differs from SPEC.md

Found by reading the preview's code and rendering it. Do not port these.

1. The rule form offers NVDA as the position to reduce. v1 reduces crypto legs only (SPEC section 2).
2. The price-limit field accepts up to 3%. The cap for SOL on mainnet is 1.96%, and the form refuses a value at or above the cap (SPEC sections 8 and 9).
3. After an execution the activity screen says the permission is "Still active". It is used up (SPEC section 8.3).
4. The demo refuses to execute when the buffer is at or below 1.00x. The program does not: Phoenix accepts a reducing order from an account below maintenance margin (gate test G8, SPEC section 5).
5. A "Shadow" activity view exists. Shadow is not built (SPEC section 8).
6. The rule screen has no number for the worst accepted outcome. SPEC section 8.2 requires it; in the example it is 2.37x.
7. The receipt example (sale at SOL -4.2%, 1.69x to 1.97x) is a different sale from the comparison (SOL -2.8%, 2.18x to 2.54x). Use one example: the demo receipt shows the comparison's sale.
8. Collateral is 5,899. SPEC section 10 uses 5,900; displayed values are the same.
9. The outcome step does not say where the account with the rule reaches liquidation (SOL -7.6%, SPEC section 10).
10. The permission text leaves out two things SPEC section 6 requires: the permission is general trading authority, and the trader's own resting order in that market may be cancelled.

## Where the preview misses its own handoff

1. At 390 x 844 the outcome step shows one stop row above the navigation, not both.
2. Chart text on the phone renders at about 9 px.
3. Phone headings still read "Compare outcomes" and "Compare price paths".
4. `#FFB6A1` and `#F3B29B` on the light end of the dark area give 4.3:1 and 4.1:1; `#C7CFC0` as an input border gives 1.5:1.

## Leave behind

- The CSS still carries three unused themes (fuji, harbor, kyoto) and the old orange variables.
- The SOL and NVDA icons imitate the Solana and Nvidia logos. Use neutral badges with the ticker's initials; real accounts hold positions in up to 115 markets and need a scheme that covers all of them.
- The B mark in the navigation is a different drawing from `design/logo/breaker-mark.svg`. Which one is used is the owner's decision; until he says otherwise, `breaker-mark.svg` stays.
