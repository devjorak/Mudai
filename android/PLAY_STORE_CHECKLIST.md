# Mudai — Google Play Console & Android Studio Release Checklist

Your Android project (`android/`) is configured and ready to open directly in Android Studio for Google Play Closed Testing and Production.

## 1. Build Signed `.aab` in Android Studio (2 Minutes)
1. Open the **`android/`** folder in **Android Studio**.
2. Wait for Gradle sync to finish (assets are already pre-bundled in `android/app/src/main/assets/www/`).
3. Go to **Build → Generate Signed App Bundle / APK…**
4. Choose **Android App Bundle** → click **Next**.
5. Click **Create new…** to generate your upload keystore (`.jks`) and keep a safe backup of the file and passwords!
6. Select build variant **`release`** → click **Create**.
7. Upload the generated **`android/app/release/app-release.aab`** to **Google Play Console → Testing → Closed testing**.

*(Optional CLI signing: copy `android/keystore.properties.example` to `android/keystore.properties`, fill in your keystore path/passwords, and run `./gradlew bundleRelease` inside `android/`.)*

## 2. Google Play Console Product Setup (Google Pay / Play Billing)
To activate the in-app **Buy with Google Play / GPay** button:
1. In Google Play Console → **Monetize with Play → Products → One-time products** (or **In-app products**).
2. Create a **One-Time Product** with exact Product ID: **`vip_remove_ads`**
   - Name: `Golden Cookie Pass (Ad-Free)`
   - Description: `Permanently removes all ads across Mudai and unlocks the Cookie Supporter badge.`
   - Status: **Active**
3. Under **Play Console → Setup → License testing**, add your Gmail + your testers' Gmail addresses so testers can test Google Play checkout without being charged real money.

## 3. Google Play Console App Content Declarations
- **Privacy Policy URL**: Host `public/privacy.html` (available at `https://<your-domain>/privacy.html`) and paste the URL in **App content → Privacy policy**.
- **Advertising ID**: Select **Yes** (uses Google AdMob `com.google.android.gms:play-services-ads` and declares `com.google.android.gms.permission.AD_ID` in `AndroidManifest.xml`).
- **Contains Ads**: Select **Yes, my app contains ads** (interstitials shown to free users; disabled for Golden Cookie Ad-Free buyers).
- **Account Deletion**: Already built directly into **Settings → Account & Privacy → Delete Account** (deletes both Firestore cloud data and Firebase Auth account).
- **Data Safety**:
  - Account info (Email address, User ID) — Optional, used for app functionality / cloud sync / Global Chat, encrypted in transit, user can request deletion in-app.
  - Purchase history — Managed by Google Play Billing for supporter unlock.
  - Device or other IDs (Advertising ID) — Used by Google Mobile Ads (AdMob) for ad serving.
- **Target SDK**: API 36 (Android 16) — set in `android/app/build.gradle.kts`.
- **Version**: `versionCode = 5`, `versionName = "1.0.0"`.
