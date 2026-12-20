# CadenceLock (Lite) — Keystroke Rhythm Authenticator

Script Wars 2026 · Task 01 · Pure vanilla HTML, CSS and JavaScript. No libraries.

**Live demo:** https://mayurvs-codes.github.io/scriptwars-cadencelock/  

**Screenshots** (live site, real typing rhythm):

| Enroll | Unlock granted | Unlock denied |
|---|---|---|
| ![Enroll](docs/enroll.png) | ![Granted](docs/unlock-granted.png) | ![Denied](docs/unlock-denied.png) |


## What it does
- **Enroll:** type a passphrase 3 times (Enter submits each run). The average gap between keys is saved in `localStorage`.
- **Unlock:** type it again. The app compares the timing of every key gap against your profile and shows a similarity percentage.
- **Tolerance slider:** sets how forgiving the unlock is. Required similarity is `100 - tolerance`.
- **Cadence bars:** grey bar is the expected gap, coloured bar is yours (green close, amber off, red far).
- **Input hygiene:** paste, cut, copy, drop and right-click are blocked. Held keys (`event.repeat`) are ignored. Caret moves and the clipboard/select-all/undo shortcuts are blocked so the field is append-only (browser zoom and reload still work).
- **Optional extras:** Normalized rhythm mode (compares shape, ignores overall speed) and an attempt history of the last 5 tries.

## Files
| File | Role |
|---|---|
| `core.js` | Pure functions: `getIntervals`, `averageProfiles`, `gapScore`, `normalize`, `similarity`, `decide` |
| `app.js` | DOM, `attachTracker` (keystroke capture), enrollment, verification, rendering |
| `test.js` | Node tests for `core.js`: `node test.js` |

## Similarity algorithm
1. Capture one `performance.now()` timestamp per printable keydown.
2. `getIntervals` turns N timestamps into N-1 gaps.
3. For each gap, `gapScore(expected, actual) = max(0, 1 - |actual - expected| / max(expected, 50))`.
4. `similarity` = mean of the gap scores × 100. A different number of gaps scores 0.
5. `decide`: granted only if the typed text equals the passphrase **and** `similarity >= 100 - tolerance`.
6. In normalized mode the attempt is first rescaled so its total duration equals the profile's total.

## Answers to the questions

**Q1. 5 letters, Backspace twice, then Shift for a capital letter. How do timestamps stay synced with the text?**  
In `app.js`, `attachTracker` keeps one invariant whenever timing is read (on every change, on Enter, before scoring or saving): `times.length === input.value.length`. `readGaps()` calls `syncLength()` first, so even a key that inserted no text cannot leave a stray timestamp behind.
- A printable key (`e.key.length === 1`) records a candidate `performance.now()` in `keydown`. The `input` event commits it only if the text really grew, so keys such as Alt+F that type nothing add no timestamp. `Shift` on its own has `e.key === 'Shift'` (length 5), so it is ignored. `Shift`+`x` arrives as the single key `'X'`, so it yields exactly one timestamp.
- `Backspace` calls `preventDefault()`, then does `input.value = input.value.slice(0, -1)` and `times.pop()` together, so text and timestamps cannot drift.
- Result for the example: 5 letters give 5 timestamps, two Backspaces leave 3, the capital letter makes 4. That yields 3 gaps for 4 characters. The `input` listener re-syncs the array length if anything else (IME, autofill) changes the text, and undoes input types that are not plain typing or deletion (paste suggestions, drops, replacement text).
- Held keys (`e.repeat`) are cancelled at the top of the handler, so they never add timestamps.

**Q2. Saved gap 200 ms, typed 300 ms. What score, and what does the slider change?**  
`gapScore(200, 300)` in `core.js` is `max(0, 1 - |300 - 200| / max(200, 50))` = `1 - 100/200` = **0.5** (50%). `test.js` asserts this value.  
The slider does not change that per-gap score. It only changes the pass threshold in `decide`: required similarity is `100 - tolerance`. If that gap were the only one, the attempt would be 50% similar, so it passes only when tolerance is 50 or higher (the slider's maximum is 60).

## Run locally
Open `index.html` in a browser, or serve the folder: `python -m http.server 8000`.
