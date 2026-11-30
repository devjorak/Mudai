<div align="center">
  <img src="public/icon-192.png" alt="Mudai" width="96" height="96" />
  <h1>Mudai</h1>
  <p><strong>A manhwa and manga reader with a dark mode, offline chapters, and sync.</strong></p>
  <p>
    Built by <a href="https://github.com/devjorak"><strong>devjorak</strong></a>
  </p>
</div>

---

## Disclaimer & Empty Shell Architecture

**Mudai does not host, bundle, index, or distribute any manga, manhwa, comics, or third-party catalog sources.**

Mudai ships as a clean, completely empty reader shell with zero pre-installed sources or extension repositories. Users supply their own local offline chapter files or connect external HTTPS extension repositories and JSON catalog feeds of their choice.

---

## Downloads & Platform Options

| Platform | Option | Install |
| --- | --- | --- |
| **Android** | 100% Standalone APK (built from `/android`, no website required) | Build in Android Studio or download from Releases |
| **iPhone & iPad** | Web App (PWA) | Open Mudai in **Safari** → Tap **Share** → **Add to Home Screen** |
| **Windows & macOS** | Desktop Web App (PWA) | Open Mudai in **Chrome / Edge** → Click **Install** in the address bar |

---

## Adding Extensions & Sources (Required First Step)

Mudai starts **completely empty** with no pre-installed sources. To start reading:

1. Open **Mudai** and go to the **Sources** tab.
2. Under **Stores**, tap **`+ Add`** (bottom-right).
3. Paste any public **HTTPS extension repository URL** (`index.min.json`, `index.json`, or `index.pb`), or switch to **Custom JSON Source** to connect a JSON catalog directly.
4. Once your repository is added, expand it and tap **Install** on the extensions you want.
5. Whenever a connected repository publishes newer extension versions, Mudai shows an **Extension Updates Available** banner so you can update individual extensions or tap **Update All**.
6. You can also import your own offline chapter image packs locally in **Sources → Installed → Import Local Chapter Images (Offline)**.

---

## Android Studio Standalone Build & Optional OTA Updates

The `/android` folder is a **100% self-contained Android Studio project** — the full Mudai app is bundled inside `android/app/src/main/assets/www/` and served locally via AndroidX `WebViewAssetLoader`. **No GitHub Pages or external website is required** to run or distribute the APK.

### How to Build the Standalone APK
1. (Optional) If you edit the web code, run `npm run build` in the project root — it automatically syncs the fresh bundle into `android/app/src/main/assets/www/`.
2. Open the **`android`** folder in **Android Studio**.
3. Wait for Gradle Sync to finish, then press **Run (`▶`)** to test or go to **Build → Generate Signed App Bundle / APK → APK** to export your release APK.
4. Optional: To enable **Online Push Updates (OTA)** later once you host a site (e.g., GitHub Pages), set `OTA_MANIFEST_URL` in `android/app/build.gradle.kts` to your hosted `ota-manifest.json` URL.

---

## Developer

- **Developer:** [devjorak](https://github.com/devjorak)
