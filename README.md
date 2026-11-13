# Course Reader

Turns a page of course material (PDF or photo) into structure a screen reader can navigate: headings, lists, tables with header cells, described figures, in reading order. Pages are read by Gemini Nano on the device first; only pages it flags as too hard (dense tables, charts, equations) go to cloud Gemini, and a document can be locked so nothing leaves the device. Every page says where it was processed.

Built with [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid) for Chrome.

## Hackathon requirements

- [x] Firebase AI Logic imported and called at runtime (`src/firebase.ts`)
- [x] Hybrid inference: `PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, `ONLY_IN_CLOUD`
- [x] App Check initialised (reCAPTCHA Enterprise; debug provider for local dev)
- [ ] App Check verified against an enforced project
- [x] Apache-2.0 licence
- [ ] Public repository
- [ ] Demo video ≤ 3:00
- [x] No secrets or keys in the repository

## How it works

1. pdf.js renders each page to a JPEG in the browser.
2. The page image and one JSON schema go to a hybrid model (`PREFER_ON_DEVICE`).
3. If the on-device result sets `needsCloud`, or the on-device call throws (the Web SDK does not retry in the cloud on its own), the page is redone with `ONLY_IN_CLOUD`, unless the document is locked.
4. Locked documents use `ONLY_ON_DEVICE`; a flagged page keeps its on-device result.
5. `response.inferenceSource` and the time taken are shown and announced for every page. A ledger lists what left the device.

Routing rules live in `src/analyzer.ts` and are unit-tested.

## Run locally

Requirements: Node 22+, Chrome desktop 139+ with the on-device model (see [Chrome's requirements](https://developer.chrome.com/docs/ai/get-started)) and `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` enabled.

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web app config
npm run dev
```

Without a Firebase config the app runs on-device only and says so; cloud escalation is disabled.

For App Check during local development, set `VITE_APPCHECK_DEBUG=true`, open the app, copy the debug token printed in the console, and register it in the Firebase console under Security > App Check > Apps > Manage debug tokens.

## Tests

```bash
npm test
```

## Licence

Apache-2.0. See `LICENSE`.
