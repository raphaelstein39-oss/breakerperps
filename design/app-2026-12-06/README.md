# App layout preview (6 December 2026)

Owner decision of 6 December: Breaker gets an app layout at every width (`SPEC.md` draft 39, section 8b). This folder holds the pictures and their sources.

- `png/phone-*.png`: 390 px wide, sample account. `phone-1-account` is the first screen (844 px); `phone-2-account-further-down` is what follows when scrolling; `phone-5-what-you-sign` is the sheet over the rule page.
- `png/desktop-*.png`: 1440 px wide, sample account.
- `sources/*.dc.html`: the markup of each picture, written for a design canvas (plain HTML with inline styles inside `<x-dc>`). Read it for colours, sizes, spacing and radii. It is a picture, not code to copy: build the layout in the app's own render code.
- The canvas itself: https://claude.ai/artifact/E6cShvnBLkTySkVmkMzHSU (only the owner can open it).

`SPEC.md` 8b wins over the pictures for every text and value. Known differences:

- The pictures leave out content that stays: the chart below 900 px, the receipt's other rows, disarm and revoke, the rows of "Limits enforced by Breaker" inside "What you sign", the sheet's button that asks the wallet on an account that can be armed.
- The phone rule page draws one row "Amount"; the SPEC asks for "Maximum sale" and "Minimum fill" as two rows.
- The curves join the model's points with straight lines; the app draws its model as today. The slider in "Try a fall" is drawn, not working.

Colours used (all from the app's Moss Light tokens; from 900 px the charts are dark green as on today's page): workspace #EEF0E9, surface #F8F9F5, navigation #EDF0E6, pressed item #D3DCC8, text #18241C, secondary text #55625A, line #D5DACF, dark area #17271D, dark line #2C4033, text on dark #EEF2EA and #B4C2B6, with the rule #8FD3A8 (on dark) and #1F5A37 on #E3EEDF (on light), trigger #E7C67A (on dark) and #7A5200 (on light), liquidation #F2A58E (marks), #A8341C on #F7E8D8 (text on light). The pictures use #E3E7DE for inner dividers and #DDE3D6 for the segment track; in the app use the hover and pressed colours instead.

The image `/_blob/fc80950c808f8fcff85a1a76d71beebd` in the sources is the app's own `favicon.svg`.
