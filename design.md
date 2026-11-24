# Design

Feel: quiet, plain, trustworthy. The family's own photos are the interface; the app's chrome stays out of the way.

## Principles
- One flow: add photos → read on this device → keep or reject → find the model of what you choose → export.
- Provenance on every result, in words, not only colour: "On this device · 6.2 s" or "Cloud".
- Show exactly what leaves before it leaves (the crop preview), and count it afterwards (the ledger).
- Never block the core flow on the model or the cloud: without an on-device model, typed items and export still work; without cloud, pricing is the only thing missing.

## Tokens (web: `src/style.css` `:root`)
- Neutrals: `--paper`, `--surface`, `--ink`, `--ink-2`, `--rule`. Light and dark via `prefers-color-scheme`.
- Provenance colours, one meaning only (where something ran): `--device`/`--device-bg` on this device, `--cloud`/`--cloud-bg` cloud, `--failed`/`--failed-bg` not read. Never for buttons or decoration.
- `--focus`: focus ring only (3px, offset 2px). Spacing 4px base `--s1`…`--s7`. Radius `--radius` 6px.
- Type: Atkinson Hyperlegible Next (bundled, works offline).
- Mobile apps use the same two provenance colours (device green, cloud blue) and system type.

## Components
- Bar: product name, on-device model state (dot + words, download button, progress).
- Open: one dashed drop zone.
- Photos: grouped by room; each card shows the photo, provenance tag, room picker, the kinds found.
- List: add-from-memory field (+ Speak where on-device speech exists), share/import between devices, items by room with Keep / Not ours, price cell (your price, or Find model → crop dialog → up to three candidates, each with This one / Close enough; None of these leaves your own price).
- Claim: contents limit, California total loss, Listed / Paid without a list / Your list unlocks, Export.
- Ledger: photos read on this device, bytes sent to cloud, what was sent; delete everything.

## Do / don't
- Don't add taglines, helper text or secondary labels. If a screen needs one, fix the layout.
- Don't add a second accent colour.
