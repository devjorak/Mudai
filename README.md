<p align="center">
  <img src="./public/icon-512.png" alt="Mudai App Icon" width="112" height="112" />
</p>

<h1 align="center">Mudai</h1>

<p align="center">
  A manhwa and manga reader with a dark mode, offline chapters, and sync.
</p>

<p align="center">
  Built by <a href="https://github.com/devjorak"><strong>devjorak</strong></a>
</p>

---

## Download & Install

| Platform | Option | Link / How to Install |
| --- | --- | --- |
| **Android** | Standalone APK (with Online Push Updates) | [**Download Mudai APK (Latest Release)**](https://github.com/devjorak/mudai/releases/latest/download/mudai-latest.apk) |
| **Mac / Windows** | Desktop App (Web / PWA) | Open the live Mudai web app in Chrome, Edge, or Safari → **Install App** / **Add to Dock** |
| **iPhone / iPad** | iOS / iPadOS App | Open the live Mudai web app in **Safari** → Tap **Share** → **Add to Home Screen** |

---

## Disclaimer & Empty Shell Architecture

**Mudai is a completely empty reader shell.** It does not host, bundle, link to, or distribute any copyrighted manga, manhwa, or third-party scanlation sources. Users supply their own local chapter packs, custom JSON catalogs, or external extension repositories.

---

## Getting Started: Adding Extension Repositories

### Step 1 — Add an Extension Repository
1. Open **Mudai** and go to the **Sources** tab.
2. Make sure you are on the **Stores** sub-tab.
3. Tap **+ Add** (or **Add Repository**) → **Store Repo URL**.
4. Paste any **Mihon / Tachiyomi-compatible HTTPS repository URL** ending in `index.min.json` or `index.pb`, or switch to **Custom JSON Source** to connect a JSON catalog directly.
5. Tap **Add Store**. Mudai verifies the URL and syncs available extensions automatically.

### Step 2 — Install & Update Extensions
1. Expand your added repository card in **Sources → Stores** and tap **Install** on any extension you choose.
2. You can also import your own offline image chapters locally in **Sources → Installed → Import Local Chapter Images**.
3. Whenever a connected repository publishes a newer extension version, Mudai checks automatically on launch (or via **Check Updates**) and displays version diffs (`v1.0.0 → v1.0.1`) with individual **Update** buttons and one-tap **Update All**.

---

## Opening & Building in Android Studio

The `/android` folder is a complete, ready-to-open **Android Studio** project featuring high-resolution Mudai adaptive launcher icons (`mdpi`–`xxxhdpi` + 512px Play Store asset), OLED dark system bars, offline chapter caching, **Online Push Updates (OTA)** with hotfix changelogs, and a built-in `MudaiNative.showUnityInterstitial()` hook for **Unity Ads**.

1. Unzip the project and open **Android Studio** → **File → Open** → select the `android/` folder.
2. In `android/app/build.gradle.kts`, set `MUDAI_APP_URL` and `OTA_MANIFEST_URL` to your deployed Mudai web URL.
3. Click **Build → Generate Signed App Bundle / APK** to export `mudai-latest.apk` and upload it to your **GitHub Releases**.

---

## Pushing Hotfixes & Changelogs (Online Push Updates)

Mudai supports **two automatic push-update layers** with built-in **"What Changed"** changelogs on Web, PWA, and Android:

1. **Instant Hotfix & UI Push Updates (Zero Reinstall):**
   - Deploy your updated web build and update `public/ota-manifest.json` (and matching `OTA_WEB_BUILD_ID` in `src/services/supportService.ts`):
   ```json
   {
     "appVersion": "1.0.1",
     "webBuildId": "2026.12.01.1",
     "nativeVersionCode": 1,
     "updateType": "hotfix",
     "releaseTitle": "Mudai 1.0.1 Hotfix",
     "publishedAt": "2026-12-01",
     "releaseNotes": "Faster extension syncing and reader polish.",
     "changes": [
       "Fixed chapter prefetching on slow connections",
       "Improved extension update detection across repositories"
     ],
     "forceReload": false
   }
   ```
   - On launch or resume, both the Web app and Android (`MudaiOtaUpdater.kt`) show a hotfix changelog listing every item in `changes`.
2. **Native APK Updates:**
   - When publishing a new native Android APK to GitHub Releases, increment `versionCode` in `android/app/build.gradle.kts` and `"nativeVersionCode"` in `public/ota-manifest.json`.
   - Installed Android apps automatically display the changelog and a 1-tap **Download APK** button.

---

## Support

- **Buy Me a Cookie:** [https://ko-fi.com/s/bafe4c443d](https://ko-fi.com/s/bafe4c443d)
- **Developer:** [devjorak](https://github.com/devjorak)
- **Contact:** ludusiouspaichnidi@gmail.com
