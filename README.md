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

## Opening & Building in Android Studio

The `/android` folder is a complete, ready-to-open **Android Studio** project featuring high-resolution Mudai adaptive launcher icons (`mdpi`–`xxxhdpi` + 512px Play Store asset), OLED dark system bars, offline chapter caching, and **Online Push Updates (OTA)**.

1. Open **Android Studio** → **File → Open** → select the `android/` directory.
2. In `android/app/build.gradle.kts`, set `MUDAI_APP_URL` and `OTA_MANIFEST_URL` to your deployed Mudai web URL (or keep the default hosted URL).
3. Click **Build → Generate Signed App Bundle / APK** to export `mudai-latest.apk` and upload it to your **GitHub Releases**.

---

## How Online Push Updates (OTA) Work

Mudai supports **two automatic push-update layers** so Android users stay up to date without reinstalling the APK for every UI tweak:

1. **Instant Web UI Push Updates (Zero Reinstall):**
   - Deploy your updated web build and bump `"webBuildId"` inside `public/ota-manifest.json` (and `OTA_WEB_BUILD_ID` in `src/services/supportService.ts`).
   - On next app launch/resume, `MudaiOtaUpdater.kt` detects the new `webBuildId`, refreshes the WebView cache automatically, and loads your latest update live.
2. **Native APK Updates:**
   - When you publish a new native APK to GitHub Releases, increment `versionCode` in `android/app/build.gradle.kts` and `"nativeVersionCode"` in `public/ota-manifest.json`.
   - Installed Android apps will automatically prompt users with a clean 1-tap **Download APK** dialog.

---

## Support

- **Buy Me a Cookie:** [https://ko-fi.com/s/bafe4c443d](https://ko-fi.com/s/bafe4c443d)
- **Developer:** [devjorak](https://github.com/devjorak)
- **Contact:** ludusiouspaichnidi@gmail.com
