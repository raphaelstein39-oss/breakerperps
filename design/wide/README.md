# Wide desktop layout, stress test (3 December 2026)

Reference for `SPEC.md` section 8 (draft 15). Where this folder and the Moss Light handoff differ, this folder wins; where it differs from `SPEC.md`, the spec wins.

| File | What it is |
|---|---|
| `stress-1920-problem.png` | Stress test at 1920 px, sample account, rule effect off |
| `stress-1920-with-rule.png` | The same screen with "Show the effect of the proposed rule" on |
| `stress-problem.source.html`, `stress-with-rule.source.html` | Markup of the two drawings. They are design-canvas files: read the inline styles and the SVG for sizes, colours and spacing. Do not copy the files into the app. |

The pictures were rendered without the logo image; the header shows the Breaker mark in light green left of the word.

## Tokens

| Use | Value |
|---|---|
| Page background | `#EEF0E9` |
| Card surface, card border | `#F8F9F5`, `#D5DACF` |
| Input and secondary button border | `#B9C1B3` |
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
