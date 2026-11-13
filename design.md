# Design

Feel: paper, typeset, quiet. The page content is the interface; chrome stays out of the way.

## Principles
- Screen reader first, eyes second. Every visual state has a spoken equivalent (live region, region labels).
- One flow: open → read → navigate. No settings page, no chat, no tour.
- Provenance on every page, in words, not only colour.
- Side-by-side original page image is decorative (`aria-hidden`); the structured text is the accessible version.

## Tokens (`src/style.css` `:root`)
- Neutrals: `--paper`, `--surface`, `--ink`, `--ink-2`, `--rule`. Light and dark via `prefers-color-scheme`.
- Provenance colours, used for one meaning only — where a page was processed:
  - `--device` / `--device-bg`: processed on this device.
  - `--cloud` / `--cloud-bg`: sent to cloud.
  - `--failed` / `--failed-bg`: not read.
  Never use them for buttons or decoration.
- `--focus`: focus ring only (3px, offset 2px).
- Spacing 4px base: `--s1`…`--s7`. Radius `--radius` 6px.
- Type: Atkinson Hyperlegible Next (bundled, works offline), base 18px, line-height 1.55, reading column ≤ 68ch.

## Components
- Bar: product name, on-device model state (dot + words, download button, progress).
- Open: one dashed drop zone; the hidden file input carries focus and the zone shows the ring.
- Doc bar: file name, "Keep on this device" lock, Read document (primary, black), Open another.
- Pages nav: one row per page with status in words; left border in provenance colour.
- Page: label row (Page N + provenance tag), semantic body, page image.
- Ledger: pages on device, pages and KB sent, list of what left the device.

## Do / don't
- Do keep the Read button focusable while busy (`aria-disabled`), so focus is never lost.
- Do move focus into the reading view once, only when the user is still on the Read button.
- Don't add taglines, helper text or secondary labels. If a screen needs one, fix the layout.
- Don't add a second accent colour.
