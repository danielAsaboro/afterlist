# Design

Feel: warm, calm, trustworthy. Soft white cards on a warm grey page, one warm gradient for the things that matter (what the list unlocks, the policy), and the family's own photos everywhere else.

## Principles
- One flow, in steps: add photos → read on this device → keep or reject → find the model of what you choose → export. Each step has its own screen; Home shows where you are and what's next.
- Provenance on every result, in words, not only colour: "On this device · 6.2 s" or "Cloud".
- Show exactly what leaves before it leaves (the crop preview), and count it afterwards (Where your data went).
- Never block the core flow on the model or the cloud: without an on-device model, typed items and export still work; without cloud, pricing is the only thing missing.

## Structure (web `src/main.ts`, Android `Home.kt` `Photos.kt` `Items.kt` `Profile.kt` `Settings.kt`, iOS `ContentView.swift` `Items.swift` `Profile.swift` `Settings.swift`)
- Four tabs in a bottom bar (a floating dock on tablets; a left sidebar on desktop web, see Desktop web): Home, Photos, Profile, Settings.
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
- Info icon (ⓘ): explains a term or number an owner may not know. One component per platform (web `src/info.ts`, Android `Info.kt` `InfoButton`, iOS `InfoButton.swift`); the words live in one file per platform, mirrored word for word (`src/help.ts`, `Help.kt`, `Help.swift`; a test on each side checks they match the web). Small glyph (18px / 18dp / 15pt) with a 44×44 tap target, tinted like the text beside it (neutral ink, white on the warm header), never `--warm` or a provenance colour. Opens a small popover (web native popover, Android focusable Popup, iOS popover kept as a popover on iPhone): one to three plain sentences, closed by Escape, Back or a tap outside. Announced as "About <topic>". Facts, not advice: point to the policy ("Check your policy documents…"), never a valuation or legal reading; live numbers (California share and cap) come from Remote Config. Used today on: Your list unlocks, contents limit (Home and Profile), California total loss, Exact/Comparable, Suggestion, On-device model, Where your data went. Don't add one where the screen already says it (the cloud-scan question, Search shops' "Only these words leave…", Same one?), don't put two on one card, and don't use it to hide something the owner must read before acting.
- Icons: line icons on a 24-unit grid, same paths on web (`src/icons.ts`) and Android (`Icons.kt`). iOS uses the matching SF Symbols (outline weights).

## Page patterns (every page below Home uses these, on all three platforms)
- Page header: title (28px, or 22px beside a back button) and one summary line under it in `--ink-2`, counts and totals only: Items "5 items · 1 to review · $6,588 listed", Photos "4 photos · 4 read on this device", a photo "its file name", Profile "Kept on this device only", Settings "On-device ready · 23.7 KB sent to cloud". An optional round button on the right.
- Section label: a small `--ink-2` semibold label over a group of cards, with its count or total on the right ("Living room ……… 3 items · $6,588 listed"). Bigger block titles (18px) only for the top-level blocks of Profile and Settings.
- Cards: grouped content always sits in white cards (`--radius-card`); rows inside a card are split by a 1px `--rule`, never bullets.
- Thumbnails: every item and photo row leads with its own picture (the detector crop, else its first photo, 56px, `--radius`); an item from memory shows a pen on `--soft`. A room's page shows its photos as a strip under the title.
- Empty states: a card with a round `--soft` icon, a title saying what's missing ("Nothing in the kitchen yet"), one line on what to do, and the actions (primary first).
- Loading: the words say what is happening ("Reading 3 photos on this device…", "Suggesting prices…"); a progress bar only for the model download. No spinners without words.
- Sheets: every sheet (From memory, Find model, Search shops, Suggest prices, Cover letter, Wi-Fi link) is a bottom sheet on phones and a dialog on wide screens, on `--surface`, with a short sentence-case title and Close on the right of the same line (web and Android: a Close pill, `AppSheet`/`SheetTitle` in Theme.kt; iOS: inline navigation title with Close in the trailing slot, `.sheetChrome` in Theme.swift). Short sheets open at half height. Scan in the cloud? and Delete everything stay system alerts.
- Targets: every control is at least 44px (48dp on Android).
- Links read in `--ink` with an underline; blue is only for "ran in the cloud".

## Words (web `src/copy.ts`, Android `Copy.kt`, iOS `Copy.swift`)
- One name per thing: "Contents limit" (never "Limit"), "Listed", "to review", "Keep" / "Not ours", "From memory", "On this device" / "Cloud", "Kept on this device only".
- Numbers: money "$1,299" (US format, no cents); a money field shows "$" and groups its digits ("150,000"); counts pluralise ("1 item", "3 items").

## Screens
- Home: warm header with the model state (short, links to Settings), "Your list unlocks" total, one banner for the next step (items to review / add photos / every item reviewed), a summary card (items listed, without a price, Listed · limit, Export list). Under it a search field with a mic ("Search your items", "Speak to search"): up to five matches, each opening its photo (or its room), See all, and "Search shops for “…”…". Then shortcuts (Photos & videos, From memory, All items, Share list), Rooms as tall photo cards, Last read.
- Photos: grouped by room; each row shows the photo, room tag, what was found, provenance. With no photos: one dashed drop zone. A photo's page: the photo, tags, kinds found, room picker, link to that room's items.
- Items (a room or all): the same search field filters the cards, best match first, with Search shops below; Keep all; one card per item with Keep / Not ours, your price, Find model → crop dialog → up to three candidates, each with This one / Close enough; None of these leaves your own price. "Same one?" questions sit in the item's card.
- From memory: a bottom sheet (dialog on wide screens) with the field, Speak where on-device speech exists, Add to list.
- Scan in the cloud? (only with no on-device model, and only when cloud is configured): asked right after a batch is added, as a bottom sheet on web phones (dialog on wide screens), an AlertDialog on Android, a system alert on iOS. Title "Scan these photos in the cloud?" (one photo: "this photo"); body says what leaves (a smaller copy of each photo), where it goes (Google, Firebase AI Logic, Gemini), that it's optional and that typing or speaking items still works. Buttons: "Scan N photos in the cloud" (primary, not cloud-coloured) and "Not now" (sends nothing). Nothing is remembered. Photos left unread say "Not read: no on-device model", and Photos (and Home) show "Scan N unread photos in the cloud…", which asks again. Cloud-scanned photos carry the "Cloud" tag, and each one is a line in Where your data went.
- Search shops: a sheet that shows the exact words that will leave ("Only these words leave your device…"), a "Price for" picker (matched items, or a new item), Search shops, then up to three candidates with This one / Close enough and the Cloud tag. Counted in Where your data went, even when the cloud fails after the words went out.
- Profile: the policy card (policy number, contents limit, household, insurer), household fields, contents limit, California total loss. Kept on the device only; never exported or sent.
- Settings: on-device model (state, download, progress), Where your data went (read on this device, sent to cloud, sent to your devices on this Wi-Fi, what was sent), your list (export, connect a device on this Wi-Fi, share, add a list from another device), delete everything. Connect a device on this Wi-Fi is on web and iOS (Android: not yet).
- Money is always shown as US dollars in US format ("$1,299"), whatever the device's region.

## Desktop web (web only, ≥1024px; below that the web app is the phone layout above, unchanged)
- Shell: a left sidebar (`header#side`, built by `renderSide` in `src/main.ts`) replaces the bottom tabs: brand and model state (links to Settings), Add photos and From memory, the sections (Home, Photos, All items with every room and its count, Profile, Settings; `aria-current` on the one shown), and "Your claim" (Listed, Contents limit, to review, Export list). Pages fill the rest, up to 1320px; the page title bar is sticky; there is no round back button (the sidebar is the way back). Hash routes are unchanged, so Back and links still work.
- Home: the warm hero and the summary card side by side; rooms as a grid of photo cards, not a carousel.
- Items (a room or all): a table (`itemsTable`): tick box, item (thumbnail, name links to its photo, evidence), room, qty, Keep / Not ours, your price with Find model, Match (the real provenance tag, Exact / Comparable, shop), total. Item, room, qty, status and total sort (default direction, reverse, back to the page's order; `aria-sort`). Ticked rows get a bulk bar: Keep, Not ours, Suggest prices (shows the words first, as always), Clear. A suggestion, "Same one?" and copies told apart sit in a row under their item.
- Photos: a grid of pictures; a photo opens in a panel (`aside`, complementary) beside the grid at `#/photo/<id>`, closed by Close or Esc, and the grid keeps its scroll.
- Profile: the policy card beside its fields. Settings: two columns.
- Sheets stay centred dialogs. Dragging files anywhere over the window shows one overlay: "Drop photos and videos to add them".
- Keys: `/` search (on Home and Items; elsewhere it opens All items), `N` From memory, Esc closes the photo panel and dialogs. Shown as a `/` key hint in the search field and in tooltips (`title` on icon-only buttons); `aria-keyshortcuts` on the controls.
- Same tokens, gradient limits and provenance colours as everywhere else; hover states are a `--soft` fill or an `--ink-2` outline.

## Do / don't
- Don't add taglines or helper text. If a screen needs one, fix the layout. Short status lines ("1 without a price") are fine.
- Don't add a second accent colour, and don't use the warm gradient for buttons.
- Don't put small text on the brightest part of the gradient; use the dark glass pill there.
