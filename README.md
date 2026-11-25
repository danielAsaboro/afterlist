# Afterlist

After a fire, flood or burglary, the insurer asks for a list of everything you owned, room by room, with prices. Most families never made one. Their photos did. Afterlist reads the family's own photos and videos **on the device** and turns them into that list. No photo ever leaves the phone or laptop.

Built with [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid) for **Chrome (web)**, **Android** and **iOS**.

## What it does

1. **Add photos and videos of your home.** Birthday videos, holiday snaps, old listing photos: anything that shows a room.
2. **Each photo is read on this device.** The on-device model names the belongings it can see from a fixed list (sofa, television, piano…) and the room. A second on-device pass checks each one ("is there clearly a toaster in this photo?") and drops anything it can't confirm.
3. **The list merges itself, object by object.** The device boxes each object and fingerprints the box. The same couch in 14 photos is one couch; two different chairs in two photos are two chairs. When two views are close but not certain, it asks you "Same chair?" with both crops, and your answer wins.
4. **Say what the photos missed.** "Mum's Yamaha upright piano, living room" becomes an item.
5. **Find the exact model, only for what you choose.** Draw a box around one item. The device reads any brand or model number printed on it, and shows you that text and the crop. Only those two go to Gemini in the cloud, which searches shops with Google Search and URL context and returns up to three matching products, each with a price, a link and the details that match. You say which one it is ("This one") or that it's a comparable replacement ("Close enough"); the export records which.
6. **Export the claim list.** A room-by-room CSV, the total against your contents limit, and, in California, how much your list unlocks beyond the 60% paid without a list ([SB 495](https://legiscan.com/CA/text/SB495/2025)).

Every result says where it ran ("On this device · 6.2 s" or "Cloud"), and a ledger counts every byte that left the device.

## Why hybrid, and why this split

| Job | Where it runs | Why |
|---|---|---|
| Read a photo or video frame | **On-device only** (`ONLY_ON_DEVICE`) — no cloud fallback, ever | Years of family photos show kids, IDs, the layout of the home and where the valuables were. They must never be uploaded. |
| Turn a spoken or typed sentence into an item | **On-device first** (`PREFER_ON_DEVICE`, iOS `HybridModel(primary: systemModel, secondary: gemini)`) | Fast and private; only the owner's own words can fall back. |
| Read printed brand or model text on a crop | **On-device only** (web: Gemini Nano; iOS: Vision; Android: ML Kit) | Turns a lookalike hunt into a text search without sending anything. |
| Tell the same object apart across photos | **On-device only**, no model call (web and Android: MediaPipe EfficientDet-Lite0 boxes + MobileNet-V3 embeddings; iOS: Vision saliency + feature prints) | Grouping compares every photo with every other photo, so it must run where the photos are. |
| Identify one item and price it | **Cloud only** (`ONLY_IN_CLOUD` + Google Search + URL context) | Needs the live web, which only the cloud has. Only the owner-drawn crop of one object and its printed text are sent, both shown before sending. The owner picks from up to three candidates. |

Without a Firebase project the apps still work fully on-device (scan, merge, voice, export); pricing is simply off.

## Platforms

| Platform | On-device model | Code |
|---|---|---|
| Web (Chrome 139+ desktop) | Gemini Nano via Firebase AI Logic hybrid (`firebase/ai`), image input + JSON schema | `src/` |
| Android | Gemini Nano via Firebase AI Logic (`firebase-ai` + `firebase-ai-ondevice`), Bitmap input + JSON schema | `android/` |
| iOS 27 | Apple Foundation Models (image input) for photos; Firebase AI Logic `HybridModel` for spoken items; Firebase cloud for pricing | `ios/` |

Notes:
- Android on-device inference needs a phone with AICore and Gemini Nano; it does not run in the emulator, where the app says so and keeps photos waiting. AICore only runs while the app is open, so the phone scans while it's on screen.
- On iOS the Firebase hybrid model is text-only on-device, so photos go to Apple's on-device model directly (iOS 27 image input); the Simulator uses the Mac's Apple Intelligence.
- App Check: reCAPTCHA Enterprise (web), Play Integrity (Android), App Attest (iOS), with debug providers in development.

## Run it

### Web
```bash
npm install
npm run dev        # http://localhost:5174
npm test
```
Chrome 139+ on desktop with the on-device model available (`chrome://on-device-internals`). Image input may need `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`.

Cloud (optional): copy `.env.example` to `.env.local` and fill in the Firebase web config and reCAPTCHA Enterprise site key. Full walkthrough (project, AI Logic, App Check, Gemini Nano in Chrome): [firebase_setup.md](firebase_setup.md).

### Android
```bash
cd android
./gradlew :app:installDebug
```
Cloud (optional): add `firebase.apiKey`, `firebase.appId`, `firebase.projectId` to `android/local.properties` ([setup, Part F](firebase_setup.md#part-f-android-optional)).

### iOS
```bash
cd ios
xcodegen generate
open Afterlist.xcodeproj
```
Requires Xcode 27 and iOS 27 with Apple Intelligence. Cloud (optional): add your `GoogleService-Info.plist` to `ios/Afterlist/` ([setup, Part G](firebase_setup.md#part-g-ios-optional)).

## Privacy

- Photos and video frames are read on the device and stored only on the device (IndexedDB on web, app storage on mobile).
- The only things that can leave: an item crop you draw and approve, and, if the on-device model is unavailable, a sentence you typed.
- "Delete everything from this device" removes every photo, item and price.

## Limits

- Prices are estimates from public listings, shown with their sources. Afterlist is not a valuation and not legal advice.
- On-device reading takes about 5–20 seconds per photo, so a whole camera roll is a job to leave running.
- The on-device model can miss things or name something that isn't there; every item needs your "Keep".
- Object grouping knows about 20 kinds of furniture and electronics (the detector's household classes); other kinds fall back to the largest count in any one photo. On iOS, Vision only boxes the one or two most prominent objects per photo.

## Licence

Apache-2.0
