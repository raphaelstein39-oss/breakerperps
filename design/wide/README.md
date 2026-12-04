# Wide desktop layout, stress test and comparison (3 December 2026)

Reference for `SPEC.md` section 8 (draft 17). Where this folder and the Moss Light handoff differ, this folder wins; where it differs from `SPEC.md`, the spec wins.

| File | What it is |
|---|---|
| `stress-1920-problem.png` | Stress test at 1920 px, sample account, rule effect off |
| `stress-1920-with-rule.png` | The same screen with "Show the effect of the proposed rule" on |
| `compare-1920-outcome.png` | Guided comparison at 1920 px, step 3 (outcome) chosen. 1920 by 1280 px |
| `compare-outcome.source.html` | Markup of that drawing, same kind of file as the two below |
| `stress-problem.source.html`, `stress-with-rule.source.html` | Markup of the two drawings. They are design-canvas files: read the inline styles and the SVG for sizes, colours and spacing. Do not copy the files into the app. |

The pictures were rendered without the logo image; the header shows the Breaker mark in light green left of the word.

## Tokens

| Use | Value |
|---|---|
| Page background | `#EEF0E9` |
| Card surface, card border | `#F8F9F5`, `#D5DACF` |
| Input border (3:1 on the card, `SPEC.md` section 8) | `#7D8A7A` |
| Secondary button border | `#B9C1B3` |
| Text, secondary text on light | `#18241C`, `#55625A` |
| Header and chart panel (flat) | `#17271D` |
| Text, secondary text on dark | `#EEF2EA`, `#B4C2B6` |
| Grid lines on dark | `#2C4033` |
| Liquidation on dark, on light | `#F2A58E`, `#A8341C` |
| Trigger on dark, on light | `#E7C67A`, `#7A5200` |
| With the rule on dark | `#8FD3A8` |

Type: Inter. Finding 44 px / 600, card titles 17 to 18 px / 600, body 16 px, secondary 14 px, second line in table cells 13 px. Radius 12 px for the chart panel, 10 px for cards, 8 px for inputs and buttons. Content up to 1720 px wide with 56 px side padding (24 px on phones); left column grows, right column 480 px; 32 px between columns.

## Numbers in the drawings

They are the sample account's (`SPEC.md` section 10, which gives liquidation without a rule at SOL -6.2%, with the rule at -7.6%, and the NVDA stop level at SOL -7.0%). "0.8 points" is the difference between -6.2% and -7.0%. In the app every marker comes from the same calculation as the line. If the app's values differ from the drawing, the app's calculation is right and the difference is reported.

## Comparison drawing

- Three step buttons in one row: 68 px high, radius 10 px, number in a 32 px circle, name 17 px / 600, one line 14 px. Chosen step: fill `#17271D`, text `#EEF2EA`, number on `#8FD3A8`. Other steps: card surface, border `#B9C1B3`. The drawing shows no hover, pressed or focus state; `SPEC.md` section 8 asks for all three.
- Dollar values: 36 px / 600. The value without the rule is `#A8341C` only while its buffer is at or below 1.00×, and the words beside it say so. Difference box: `#E3EEDF`, text `#1F5A37`, 28 px / 600.
- The drawing shows step 3 only. For steps 1 and 2 the same blocks carry that step's values (`SPEC.md` section 10: 5,900 on both sides at the start; 4,037 against 4,004 at the sale, "$33 less").
- The line about Phoenix's liquidation fee names the rate read on 3 December 2026 (0% for SOL and NVDA) and does not say that a fee is charged (`SPEC.md` sections 8.1 and 9). Drawing and markup were changed on 4 December for this.
- A difference against the rule ("$33 less" at the sale) stands on a neutral surface, not on the pale green one. The drawing shows the outcome step only.
- The drawing lists three events below the chart; the app lists five, because it also names the liquidation without the rule and the trip point. The app is right.
- Button labels in the drawing are the app's at `fca76ce` ("Preview a rule", "Back to stress test", "Test NVDA at its stop"). If the app's label for an action changes, the app's label wins.
- The header shows the line "Stops watch one price. Breaker watches the whole account." between navigation and account indicator.
