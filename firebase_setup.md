# Firebase Setup

How to connect Afterlist to Firebase so the full hybrid flow works: on-device Gemini Nano in Chrome, and Gemini in the cloud through Firebase AI Logic.

**What needs Firebase.** Photo scan, printed-text reading and same-object grouping run on the device and never need Firebase. Firebase is needed for:
- **Identify & price** (`ONLY_IN_CLOUD` + Google Search + URL context): only the owner-drawn crop and its printed text are sent.
- **Spoken/typed line fallback** (`PREFER_ON_DEVICE`): only the owner's own words can fall back to the cloud.

The app turns cloud on only when `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` and `VITE_RECAPTCHA_SITE_KEY` are all set (`cloudConfigured` in `src/firebase.ts`). Until then it runs on-device only, and pricing is off.

Use **Google Chrome**, not Brave or another Chromium browser: only Chrome ships Gemini Nano and the Prompt API.

---

## Part A: Firebase project

1. **Create the project**
   - Go to https://console.firebase.google.com, choose **Add project**, and name it `afterlist`. Firebase adds a suffix to the project ID, e.g. `afterlist-xxxxx`.
   - Google Analytics is optional. The app doesn't use it.
2. **Turn on Firebase AI Logic**
   - In the left menu, open **AI services → AI Logic**, then **Get started**.
   - Choose **Gemini Developer API**. The code uses `GoogleAIBackend()`, so don't pick Vertex AI.
   - Firebase keeps the Gemini key on its side. Never put a Gemini API key in the app.
   - The free Spark plan is enough to start. If Identify fails with a quota or billing error (Google Search grounding has its own limits), upgrade to Blaze and set a budget alert.
3. **Register the web app**
   - Open **Project Overview → + Add app → Web (`</>`)**, name it `afterlist-web`, and skip Hosting for now.
   - Keep the `firebaseConfig` it shows; step 5 needs it. You can ignore `measurementId` and the `getAnalytics` lines; the app doesn't use them.

## Part B: Web config (`.env.local`)

4. **Copy the template**
   ```bash
   cp .env.example .env.local
   ```
5. **Fill it from the `firebaseConfig` in step 3**
   ```env
   VITE_FIREBASE_API_KEY=<apiKey>
   VITE_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=<project-id>
   VITE_FIREBASE_STORAGE_BUCKET=<storageBucket>
   VITE_FIREBASE_MESSAGING_SENDER_ID=<messagingSenderId>
   VITE_FIREBASE_APP_ID=1:...:web:...
   VITE_RECAPTCHA_SITE_KEY=        # filled in step 7
   VITE_APPCHECK_DEBUG=true
   VITE_CLOUD_MODEL=gemini-3.5-flash-lite
   ```
   - These values identify the app and aren't secrets. `.env.local` is gitignored anyway.
   - Keep the real values only in `.env.local`, not in this file or any other committed file.

## Part C: App Check (required: cloud stays off without it)

6. **Create a reCAPTCHA Enterprise key in Google Cloud**
   - Open https://console.cloud.google.com/security/recaptcha with the same project selected at the top. Enable the reCAPTCHA Enterprise API if it asks.
   - Don't use **APIs and services → Create credentials**. That wizard makes a service account, which the app doesn't need.
   - Click **+ Create key** and set:
     - Display name: `afterlist-web`
     - Application type: **Web**
     - Domains: `localhost`. Add `<project-id>.web.app` and `<project-id>.firebaseapp.com` before deploying; you can edit domains later.
     - Challenge (checkbox): **No**. App Check needs a score-based key.
     - Test key: **No**. WAF: **No**. Disable domain verification and AMP: off.
     - Type, Challenge, Test key and WAF are locked once the key is created, so check them first.
   - Delete any empty **New domain** box before clicking **Create key**, or the form may not submit.
7. **Copy the key ID** (it starts with `6L…`) into `.env.local`:
   ```env
   VITE_RECAPTCHA_SITE_KEY=6L...
   ```
8. **Register the web app with App Check**
   - In the Firebase console, open **Security → App Check**. Click **Get started** if this is the first visit.
   - Open the **Apps** tab, expand `afterlist-web` and choose **reCAPTCHA Enterprise**, not plain **reCAPTCHA** (v3). The code uses `ReCaptchaEnterpriseProvider`.
   - Paste the same key ID, leave the token TTL at its default, and click **Save**.
9. **Register a debug token for localhost**
   - Run `npm run dev` and open http://localhost:5174 in Chrome.
   - With `VITE_APPCHECK_DEBUG=true`, DevTools → Console prints `App Check debug token: xxxxxxxx-...`. Copy it.
   - In the Firebase console, go to **App Check → Apps → `afterlist-web` → ⋮ → Manage debug tokens → Add**, and paste it.
   - Each browser profile gets its own token, so a different browser or profile needs its own entry.
   - Never commit a debug token.
10. **Enforce App Check**
    - Do this only after step 9 works: **App Check → APIs tab → Firebase AI Logic → Enforce**.
    - Enforcement can take a few minutes to start.

## Part D: Chrome on-device model (Gemini Nano)

11. **Requirements**
    - Google Chrome 139+ on desktop.
    - About 22 GB of free disk.
    - Either a GPU with more than 4 GB VRAM or 16 GB RAM. An Apple M1 with 16 GB qualifies.
12. **Enable image input**
    - Set `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` to **Enabled**.
    - Relaunch Chrome fully with ⌘Q.
13. **Check and download the model**
    - Open `chrome://on-device-internals`.
      - If it redirects to `chrome://chrome-urls`, click **Enable internal debugging pages**, then open `chrome://on-device-internals` again.
    - **Tools** tab: **Device performance class** should be **High** or **Medium**. Ignore **Load** / **Load Default**; they're for testing a model that is already on disk.
    - **Broker State** tab, **Assets** table: `nano_v3_gpu_component` should reach **Ready, 100%**. The other rows (gemma4, laya, proofreader, summarizer, speech) are for other Chrome features and can stay "Not Installed".
    - **Broker State** tab, **Use Cases** table: the Prompt API row should have no **Unavailable Reason**.
    - In the Afterlist tab, open DevTools → Console and run:
      ```js
      await LanguageModel.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }], expectedOutputs: [{ type: 'text', languages: ['en'] }] })
      ```

      | Result | What to do |
      |---|---|
      | `"available"` | Done. |
      | `"downloadable"` | Click the app's model download button. The download starts only from a click. |
      | `"downloading"` | Wait. You can watch progress in **Broker State**. |
      | `"unavailable"` | Recheck step 12. If it's still unavailable, also set `chrome://flags/#optimization-guide-on-device-model` to **Enabled BypassPerfRequirement** and relaunch. |
      | `LanguageModel is not defined` | Wrong browser, or Chrome wasn't fully relaunched after step 12. |

## Part E: Check it end to end

14. Restart `npm run dev`; Vite reads `.env.local` only at startup. Then check each feature:

    | Action | Expected result |
    |---|---|
    | Scan a photo | *On this device*, and the ledger shows 0 bytes sent. |
    | Type a line (e.g. "Yamaha upright piano, living room") | *On this device*. Falls back to *Cloud* only if Nano isn't ready. |
    | Identify & price (draw a crop, confirm the crop and text) | *Cloud*, with up to three candidates and the Google Search suggestion. The ledger counts the crop's bytes. |
15. **If Identify fails**

    | Error | Cause |
    |---|---|
    | `appCheck/...`, 401 or 403 | This browser's debug token isn't registered (step 9), or enforcement went on before it was. |
    | "Cloud is not configured on this deployment" | One of the four required env values is empty. Restart dev after filling it in. |
    | 404 on the model | `VITE_CLOUD_MODEL` isn't available to your project. Pick a model listed under **AI Logic**. |
    | 429 | Quota. Wait, or upgrade to Blaze. |

## Part F: Android (optional)

16. **Register the Android app**
    - **Add app → Android**, package name `app.afterlist`.
    - Don't add `google-services.json` to the build; it reads `android/local.properties` instead:
      ```properties
      firebase.apiKey=<Android API key: "current_key" in google-services.json>
      firebase.appId=1:...:android:...
      firebase.projectId=<project-id>
      ```
17. **App Check**
    - Debug builds use the debug provider. Logcat prints `Enter this debug secret into the allow list...`; add that secret under **App Check → Android app → Manage debug tokens**.
    - Release builds use **Play Integrity**: link a Google Play Console app and register your SHA-256 signing fingerprint.
18. **Run it**
    - Gemini Nano on Android needs a real phone with AICore; the emulator won't work.
    - Install with:
      ```bash
      cd android && ./gradlew :app:installDebug
      ```

## Part G: iOS (optional)

19. **Register the iOS app**
    - **Add app → iOS**, bundle ID `app.afterlist.ios`.
    - Download `GoogleService-Info.plist` into `ios/Afterlist/` (it's gitignored), then:
      ```bash
      cd ios && xcodegen generate && open Afterlist.xcodeproj
      ```
20. **App Check**
    - The Simulator and DEBUG builds use the debug provider. Copy the token from the Xcode console into **Manage debug tokens**.
    - Real devices use **App Attest**: register it under **App Check → iOS app** with your Apple Team ID.

## Before deploying

- `firebase.json` is already set up for Hosting (`dist/`). Deploying needs the project owner's go-ahead.
- Add `<project-id>.web.app` and `<project-id>.firebaseapp.com` to the reCAPTCHA key's domains (step 6).
- Build with `VITE_APPCHECK_DEBUG` unset or `false`. The debug provider is only for local development.
