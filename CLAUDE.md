# Course Reader (working name)
One line: a course-page reader that turns the figures, tables and layout OCR skips into structure a screen reader can navigate, for blind and low-vision students.
For / Job / Done: a blind or low-vision university student using a screen reader / make tonight's reading usable tonight / they hear headings, lists, tables with headers and a described figure, in order.
Sponsor mechanism (critical path): Firebase AI Logic hybrid inference (Web). Per page: on-device Gemini Nano first (image + JSON schema); cloud Gemini when the page is flagged hard or the on-device call throws; never cloud when the document is locked (`ONLY_ON_DEVICE`). Where each page ran comes from `response.inferenceSource` and is announced.
In scope (v1): open PDF/image → per-page hybrid analysis → semantic reading view → model download state → per-document ledger.
Not building: TTS/read-aloud, plain OCR export, chat, accounts, storage/sync, editing output, extension, Android (until v1 ships).

Stack: Vite + TypeScript (no framework), firebase JS SDK 13.x (`firebase/ai`, `firebase/app-check`), pdfjs-dist, vitest.
Run: `npm run dev` (port 5174 via parent `.claude/launch.json`) · Test: `npm test` · Build: `npm run build` · Deploy: not yet (needs Daniel's yes).
Dev URL flags (dev builds only): `?fixture` canned output, no model; `?failDevice` forces the on-device call to throw.

Repo map:
- `src/analyzer.ts` — `PageAnalyzer` seam + `routePage` (all routing rules; unit-tested).
- `src/firebase.ts` — Firebase app, App Check, the three models, `createFirebaseAnalyzer`.
- `src/schema.ts` — page JSON schema, shared prompt, defensive parser.
- `src/pages.ts` — PDF/image → JPEG page images (pdf.js).
- `src/render.ts` — structure → semantic HTML (textContent only).
- `src/main.ts` — UI, focus, live region, ledger. `src/fixture.ts` — dev fixture.

Invariants (never):
- never send a page to the cloud when the document is locked; never fake `inferenceSource`;
- never render model output with innerHTML; never present fixture output as a model result;
- never commit `.env*` (except `.env.example`) or an App Check debug token;
- never block the core UI on the model download; `initializeDeviceModel` only on a user gesture.
SDK sharp edges: Web `PREFER_ON_DEVICE` does not retry in cloud when the on-device call throws (handled in `routePage`); on-device drops `systemInstruction`, so the prompt is in the user turn; on-device images JPEG/PNG only; 9,216-token on-device ceiling.
Design: follow `design.md`. Accessibility first: every change keeps keyboard-only use and a correct accessibility tree.
Rules that disqualify: AI Logic must be really called; App Check on; public repo with licence at submission; no secrets/PII.
Evidence: a claim is done only with proof recorded in the private parent `../hackathon/`; fixture output is never evidence.
Forbidden artifacts: plans, research, notes live in `../hackathon/` (outside this repo). Never copy them in.
Docs: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started.md.txt · .../generate-structured-output.md.txt · .../configuration-options.md.txt
