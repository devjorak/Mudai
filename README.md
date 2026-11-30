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

## Getting Started: Adding Extension Repositories (Mihon / Tachiyomi Guide)

Just like **Mihon** and **Tachiyomi**, **Mudai ships completely clean and empty** with zero pre-installed sources or extension repositories. You choose which repositories and extensions to add.

### Step 1 — Add an Extension Repository
1. Open **Mudai** and go to the **Sources** tab (`Layers` icon in the sidebar or mobile dock).
2. Make sure you are on the **Stores** sub-tab.
3. Tap **+ Add** (or **Add Repository**) → **Store Repo URL**.
4. Paste any **Mihon / Tachiyomi-compatible HTTPS repository URL** ending in `index.min.json` or `index.pb` (for example, community-maintained extension repos such as **Keiyoushi** or **Yūzōnō** found on GitHub).
5. Tap **Add Store**. Mudai verifies the repository and syncs its available extensions automatically.

### Step 2 — Install Extensions
1. Tap your added repository card in **Sources → Stores** to expand its extension catalog.
2. Search or filter by **Manhwa**, **Manga**, or **Available**, then tap **Install** on the extensions you want.
3. Switch to **Discover** to browse titles across your installed sources, add series to your **Library**, or download chapters for offline reading.

### Automatic Extension Push Updates
- Whenever an extension repository publishes a newer version of an extension you installed, Mudai detects it automatically on launch (or anytime you tap **Check Updates** in **Sources**).
- Pending updates appear with a live badge on **Sources**, showing old → new version numbers (`v1.4.48 → v1.4.52`), changelog notes, individual **Update** buttons, and one-tap **Update All**.

---

## Opening & Building in Android Studio

The `/android` folder is a complete, ready-to-open **Android Studio** project featuring high-resolution Mudai adaptive launcher icons (`mdpi`–`xxxhdpi` + 512px Play Store asset), OLED dark system bars, offline chapter caching, and **Online Push Updates (OTA)** with hotfix changelogs.

1. Open **Android Studio** → **File → Open** → select the `android/` directory.
2. In `android/app/build.gradle.kts`, set `MUDAI_APP_URL` and `OTA_MANIFEST_URL` to your deployed Mudai web URL (or keep the default hosted URL).
3. Click **Build → Generate Signed App Bundle / APK** to export `mudai-latest.apk` and upload it to your **GitHub Releases**.

---

## Pushing Hotfixes & Changelogs (Online Push Updates)

Mudai supports **two automatic push-update layers** with built-in **"What Changed"** changelogs on Web, PWA, and Android:

1. **Instant Hotfix & UI Push Updates (Zero Reinstall):**
   - Deploy your updated build and update `public/ota-manifest.json` (and matching `OTA_WEB_BUILD_ID` in `src/services/supportService.ts`):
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
       "Improved extension update detection across Mihon repos"
     ],
     "forceReload": false
   }
   ```
   - On launch or resume, both the Web app (`AppUpdateBanner`) and Android (`MudaiOtaUpdater.kt`) show a hotfix notification listing every bullet in `changes` so users immediately know what changed before and after updating.
2. **Native APK Updates:**
   - When publishing a new native Android APK to GitHub Releases, increment `versionCode` in `android/app/build.gradle.kts` and `"nativeVersionCode"` in `public/ota-manifest.json`.
   - Installed Android apps automatically display the changelog and a 1-tap **Download APK** button.

---

## Support

- **Buy Me a Cookie:** [https://ko-fi.com/s/bafe4c443d](https://ko-fi.com/s/bafe4c443d)
- **Developer:** [devjorak](https://github.com/devjorak)
- **Contact:** ludusiouspaichnidi@gmail.com
