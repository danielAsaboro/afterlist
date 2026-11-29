# Design

Feel: warm, calm, trustworthy. Soft white cards on a warm grey page, one warm gradient for the things that matter (what the list unlocks, the policy), and the family's own photos everywhere else.

## Principles
- One flow, in steps: add photos → read on this device → keep or reject → find the model of what you choose → export. Each step has its own screen; Home shows where you are and what's next.
- Provenance on every result, in words, not only colour: "On this device · 6.2 s" or "Cloud".
- Show exactly what leaves before it leaves (the crop preview), and count it afterwards (Where your data went).
- Never block the core flow on the model or the cloud: without an on-device model, typed items and export still work; without cloud, pricing is the only thing missing.

## Structure (web `src/main.ts`, Android `Home.kt` `Photos.kt` `Items.kt` `Profile.kt` `Settings.kt`, iOS `ContentView.swift` `Items.swift` `Profile.swift` `Settings.swift`)
- Four tabs in a bottom bar (a floating dock on wide screens): Home, Photos, Profile, Settings.
- Pages pushed over a tab have a round back button and no tab bar: a room's items (or All items), one photo.
- Web routes are URL hashes (`#/photos`, `#/items/<room>`, `#/photo/<id>`), so the browser's Back works.
- iOS uses the system tab bar and navigation bar (back button, swipe back) with the same tabs and pages; Home hides the navigation bar for the warm header.

## Tokens (web: `src/style.css` `:root`; Android: `Theme.kt` `Palette`; iOS: `Theme.swift` `Pal`)
- Neutrals: `--paper` page, `--surface` cards, `--soft` fields and card footers, `--ink`, `--ink-2`, `--rule`. Light and dark via `prefers-color-scheme`.
- The one accent: `--warm`, a gradient (mauve `#7a6e7a` → `#c0553a` → `#e8501a`, orange glow top right). Used only for the Home header, the policy card and the review badge. Its stops are dark enough for white text at 4.5:1 where text sits; don't lighten them.
- `--tag-bg`/`--tag-ink`: peach labels for rooms. Not provenance.
- Provenance colours, one meaning only (where something ran): `--device`/`--device-bg` on this device, `--cloud`/`--cloud-bg` cloud, `--failed`/`--failed-bg` not read. Never for buttons or decoration.
- `--focus`: focus ring only (3px, offset 2px). Spacing 4px base `--s1`…`--s7`.
- Shape: cards `--radius-card` 24px (big cards 28–32px), fields 16px, thumbnails `--radius` 14px, buttons, chips and tags fully round. Cards sit on a soft shadow in light mode and a 1px `--rule` outline in dark mode.
- Type: Atkinson Hyperlegible Next on the web (bundled, works offline); system type on mobile. Titles semibold with slightly tight letter-spacing.

## Components
- Primary action: a dark pill (light in dark mode). One per card or screen.
- Toggle pill: Keep / Not ours, Same / Different. Selected is `--ink` filled.
- Chip: white pill with a line icon, for Home's shortcuts.
- Round button: 48px white circle, for back and one page action (add photos, add from memory).
- Icons: line icons on a 24-unit grid, same paths on web (`src/icons.ts`) and Android (`Icons.kt`). iOS uses the matching SF Symbols (outline weights).

## Screens
- Home: warm header with the model state (short, links to Settings), "Your list unlocks" total, one banner for the next step (items to review / add photos / every item reviewed), a summary card (items listed, without a price, Listed · limit, Export list). Under it a search field with a mic ("Search your items", "Speak to search"): up to five matches, each opening its photo (or its room), See all, and "Search shops for “…”…". Then shortcuts (Photos & videos, From memory, All items, Share list), Rooms as tall photo cards, Last read.
- Photos: grouped by room; each row shows the photo, room tag, what was found, provenance. With no photos: one dashed drop zone. A photo's page: the photo, tags, kinds found, room picker, link to that room's items.
- Items (a room or all): the same search field filters the cards, best match first, with Search shops below; Keep all; one card per item with Keep / Not ours, your price, Find model → crop dialog → up to three candidates, each with This one / Close enough; None of these leaves your own price. "Same one?" questions sit in the item's card.
- From memory: a bottom sheet (dialog on wide screens) with the field, Speak where on-device speech exists, Add to list.
- Scan in the cloud? (only with no on-device model, and only when cloud is configured): asked right after a batch is added, as a bottom sheet on web phones (dialog on wide screens), an AlertDialog on Android, a system alert on iOS. Title "Scan these photos in the cloud?" (one photo: "this photo"); body says what leaves (a smaller copy of each photo), where it goes (Google, Firebase AI Logic, Gemini), that it's optional and that typing or speaking items still works. Buttons: "Scan N photos in the cloud" (primary, not cloud-coloured) and "Not now" (sends nothing). Nothing is remembered. Photos left unread say "Not read: no on-device model", and Photos (and Home) show "Scan N unread photos in the cloud…", which asks again. Cloud-scanned photos carry the "Cloud" tag, and each one is a line in Where your data went.
- Search shops: a sheet that shows the exact words that will leave ("Only these words leave your device…"), a "Price for" picker (matched items, or a new item), Search shops, then up to three candidates with This one / Close enough and the Cloud tag. Counted in Where your data went, even when the cloud fails after the words went out.
- Profile: the policy card (policy number, limit, household, insurer), household fields, contents limit, California total loss. Kept on the device only; never exported or sent.
- Settings: on-device model (state, download, progress), Where your data went (read on this device, sent to cloud, sent to your devices on this Wi-Fi, what was sent), your list (export, connect a device on this Wi-Fi, share, add a list from another device), delete everything. Connect a device on this Wi-Fi is on web and iOS (Android: not yet).
- Money is always shown as US dollars in US format ("$1,299"), whatever the device's region.

## Do / don't
- Don't add taglines or helper text. If a screen needs one, fix the layout. Short status lines ("1 without a price") are fine.
- Don't add a second accent colour, and don't use the warm gradient for buttons.
- Don't put small text on the brightest part of the gradient; use the dark glass pill there.
