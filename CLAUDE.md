# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Afterlist (working name)
One line: a private claim-list builder that turns a family's surviving photos into the room-by-room contents list their insurer demands, without a photo leaving the device unless the owner says yes (only phones with no on-device model are asked).
For / Job / Done: a household after a fire, flood or burglary with no inventory / build the itemized list the insurer requires / a room-by-room CSV with photo proof and approved replacement prices.
Sponsor mechanism (critical path): Firebase AI Logic hybrid inference (Web first; Android and iOS ports mirror it).
- Photos and video frames: `ONLY_ON_DEVICE`, image input, two passes (closed-list kinds → one count call per photo with a schema built from those kinds; 0 drops a kind). Never a silent cloud fallback. Only when the device has no on-device model at all (web `unavailable`, Android not available/downloadable/downloading, iOS `deviceNotEligible`) is the owner asked, per batch, "Scan these photos in the cloud?"; on a yes, that batch's downscaled JPEGs go through `ONLY_IN_CLOUD` with the same prompts and schemas. The yes lives in memory, covers only that batch, is used up per photo and is never saved; "Not now" sends nothing. Gate: `src/cloudscan.ts` (tested in `cloudscan.test.ts`), `CloudScan.kt`, `CloudScan.swift`.
- Spoken/typed line → fields: `PREFER_ON_DEVICE` (only the owner's own words can fall back).
- Identify one item: printed text read `ONLY_ON_DEVICE` from the owner-drawn crop, then `ONLY_IN_CLOUD` + Google Search + URL context on that crop and text only (both shown before sending) → up to 3 candidates; the owner marks one Exact or Comparable. Same prompt and JSON on web, iOS and Android.
- Search (Home and All items, typed or spoken with the platform's on-device speech): the household's own list is matched on device with no model (`src/search.ts`, tested in `search.test.ts`; `Search.kt`, `Search.swift`); "Search shops" sends only the owner's words, shown first, through `ONLY_IN_CLOUD` + Google Search + URL context → up to 3 candidates that price a matched item or add a new one.
- Suggest prices for kept items (words only, never a photo): each kept item with no price shows the exact words it would send (its name and room, e.g. "sofa (living room)") and a "Suggest a price" button; "Suggest prices (N)" on All items / a room lists every word in one confirmation first. One `ONLY_IN_CLOUD` + Google Search + URL context call per room (up to 8 items each, `src/prices.ts`, tested in `prices.test.ts`; `Prices.kt`, `Prices.swift`) → one product, price and link per item, stored as a suggestion that counts nowhere until the owner taps Accept (a Comparable price), Edit (fills their own price) or Skip; a failure leaves the price blank with Try again. Ledger: one line per call.
- Cover letter for the claim: `PREFER_IN_CLOUD`, streamed; offline the SDK falls back to the device. Only the kept list (rooms, names, counts, prices) is sent, after the owner taps Write letter; name, insurer and policy number replace placeholders on the device (`src/letter.ts`, tested in `letter.test.ts`). Exact counts are stated in the prompt so a small model never adds.
- Every cloud ledger line carries the reply's `usageMetadata` tokens next to its bytes; candidates whose shop page URL context actually fetched (`urlContextMetadata`) are tagged "Shop page read". All three platforms use limited-use App Check tokens. `countTokens` is not used: it would send the photo before the yes.
- Remote Config is the control plane, read down only (`src/config.ts`, tested in `config.test.ts`): `cloud_model`, `cloud_scan_enabled` (kill switch for the cloud scan), `identify_thinking` (thought summaries shown as "How it matched" on identify and search shops), `ca_no_list_share` / `ca_no_list_cap` (SB 495). Defaults in code; a failed or missing fetch changes nothing. The Settings ledger counts every model call by `inferenceSource` ("AI runs on this device").
- Same object across photos (on device, no model call): detector boxes + an embedding per box (MediaPipe EfficientDet-Lite0 + MobileNet-V3 on web and Android, Vision saliency + feature prints on iOS), grouped per room and kind, never two boxes from one photo; close calls become a "Same one?" question.
- `response.inferenceSource` shown on every result; the ledger counts bytes that left the device.
In scope (v1): add photos/videos → on-device scan → review/merge → speak or type items → price → claim maths → CSV export; IndexedDB persistence.
Not building: receipts/documents, background scan, automatic face blur, valuations/legal advice, accounts, PDF export.

Stack: Vite + TypeScript (no framework), firebase JS SDK 13.x (`firebase/ai`, `firebase/app-check`), vitest.
Run: `npm run dev` (copies the MediaPipe runtime into `public/mediapipe` first) (port 5174 via parent `.claude/launch.json`) · Test: `npm test` (one file: `npx vitest run src/group.test.ts`; one case: add `-t '<name>'`) · Typecheck + build: `npm run build` (`tsc && vite build`; there is no linter) · Deploy: not yet (needs Daniel's yes).

Repo map:
- `src/firebase.ts`: app, App Check, the scan/line/label/identify models, device-model state.
- `src/group.ts`: same-object grouping (pure, tested in `group.test.ts`); `src/objects.ts`: MediaPipe boxes and embeddings, loaded lazily from `public/mediapipe`.
- `src/inventory.ts`: merge, policy maths, CSV, candidate parsing (pure, unit-tested in `inventory.test.ts`).
- `src/cloudscan.ts`: the two-pass scan over a runner (device or cloud) and the per-batch cloud consent gate (pure, tested in `cloudscan.test.ts`).
- `src/vocab.ts`: closed room and item vocabularies, plus everyday words for them (search).
- `src/config.ts`: Remote Config parameters, defaults and validation (pure, tested in `config.test.ts`).
- `src/letter.ts`: the cover letter's prompt and the on-device fill of the owner's details (pure, tested in `letter.test.ts`).
- `src/search.ts`: on-device list search and the words sent to search shops (pure, tested in `search.test.ts`).
- `src/prices.ts`: price suggestions: room batches, the words sent, the prompt and reply parsing (pure, tested in `prices.test.ts`).
- `src/media.ts`: photos/video frames/crops → small JPEGs in memory.
- `src/store.ts`: IndexedDB persistence.
- `src/main.ts`: UI.
- `android/` (Kotlin, `app.afterlist`): `Ai.kt` models, `Objects.kt`/`Group.kt` grouping, `Inventory.kt`; unit test `./gradlew :app:testDebugUnitTest`. Cloud config in `android/local.properties`.
- `ios/` (Swift, XcodeGen `project.yml` → `xcodegen generate`): `Scanner.swift` (Apple Foundation Models for photos), `Cloud.swift`, `Group.swift`, `Inventory.swift`. Cloud config via `GoogleService-Info.plist`.
- Ports keep the web's vocab, prompts, JSON schemas and grouping rules; change one platform, check the other two.
- `experiments/eval/`: eval harness (own Vite config, port 5175) that runs the real scan + grouping in Chrome and scores against a hand inventory; see its README. Photos/labels live in `$EVAL_DATA` (default `../hackathon/eval-data`), never in the repo. Other `experiments/*` is gitignored.

Invariants (never):
- never send a photo or frame to the cloud without the owner's yes for that batch; never scan in the cloud while an on-device model exists or can be downloaded; never remember the yes or fall back silently. Otherwise only an owner-approved crop leaves;
- count every byte sent in the "Sent to cloud" ledger (cloud scan: per photo, counted once the request goes out);
- never fake `inferenceSource`; never render model output with innerHTML (the Google Search suggestion is the one exception: it is isolated in a shadow root, as Google requires);
- never commit `.env*` (except `.env.example`) or an App Check debug token;
- never block the core UI on the model download; `initializeDeviceModel` only on a user gesture.
SDK sharp edges: Web `PREFER_ON_DEVICE` does not retry in cloud when the on-device call throws; on-device drops `systemInstruction`; on-device images JPEG/PNG only; 9,216-token ceiling. Cloud rejects the scan schema as "too many states" (60-word enum array with `maxItems`, bounded integers), so the cloud copy drops those limits and `twoPass` enforces them.
Design: follow `design.md` tokens; provenance colours (`--device`, `--cloud`) mean only where something ran.
Rules that disqualify: AI Logic must be really called; App Check on; public repo with licence at submission; no secrets/PII.
Evidence: a claim is done only with proof recorded in the private parent `../hackathon/`.
Forbidden artifacts: plans, research, notes live in `../hackathon/` (outside this repo). Never copy them in.
Docs: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started.md.txt
