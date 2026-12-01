# Mudai

A standalone dark-mode manhwa & manga reader built as a **Progressive Web App (PWA)** for GitHub Pages and a **100% self-contained Android Studio project** (`android/`).

## 1. Deploy as a PWA on GitHub Pages

1. Extract this project folder and run the publish script:
   ```bash
   chmod +x scripts/deploy-github-pages.sh
   ./scripts/deploy-github-pages.sh https://github.com/devjorak/mudai.git
   ```
2. On GitHub, open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The included workflow (`.github/workflows/deploy-pages.yml`) automatically builds and publishes the PWA to:
   `https://devjorak.github.io/mudai/`

## 2. Build the Standalone Android APK in Android Studio

Running `npm run build` automatically builds the web app and copies the complete offline bundle into `android/app/src/main/assets/www/`.

1. Run `npm install && npm run build` once in the project root (if you edited any web files).
2. Open **Android Studio** → **Open** → select the `android/` folder inside this project.
3. Wait for Gradle (`8.9`) to sync.
4. Go to **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed App Bundle / APK** for release).
5. The APK runs 100% standalone from bundled local assets (`https://appassets.androidplatform.net/index.html`) — no external web host required, zero "URL not found" errors, and native Android proxying for sources and images.

## 3. Adding Extension Stores

Mudai launches clean with zero pre-installed sources. Inside the app:
1. Open **Sources → Repositories** and paste any compatible extension repository URL.
2. Tap **Sync** to fetch available extensions, then install the sources you want.
