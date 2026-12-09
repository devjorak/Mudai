import java.io.File
import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Optional local signing config (never committed to Git).
// Copy android/keystore.properties.example -> android/keystore.properties for CLI builds,
// OR simply use Android Studio -> Build -> Generate Signed App Bundle / APK.
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties()
val hasReleaseKeystore = keystorePropsFile.isFile && run {
    FileInputStream(keystorePropsFile).use { keystoreProps.load(it) }
    val storePath = keystoreProps.getProperty("storeFile").orEmpty().trim()
    storePath.isNotEmpty() && rootProject.file(storePath).isFile
}

// =========================================================================
// GOOGLE ADMOB CONFIGURATION (Play Store Monetization)
// - Release (.aab for Play Store) automatically serves your live ad unit ID.
// - Debug (Android Studio testing) automatically serves Google's official
//   test interstitial ID so testing on your own phone never risks an AdMob ban.
// =========================================================================
val admobEnabled = true
val admobAppId = "ca-app-pub-4382921009090580~1676479407"
val admobInterstitialReleaseId = "ca-app-pub-4382921009090580/3970249063"
val admobInterstitialDebugId = "ca-app-pub-3940256099942544/1033173712"

android {
    namespace = "com.devjorak.mudai"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.devjorak.mudai"
        minSdk = 24
        targetSdk = 36
        versionCode = 6
        versionName = "1.0.0"

        manifestPlaceholders["admobAppId"] = admobAppId

        // 100% standalone bundled web app served directly from app/src/main/assets/www/
        buildConfigField(
            "String",
            "MUDAI_APP_URL",
            "\"https://appassets.androidplatform.net/index.html\""
        )

        // Google Play Billing one-time in-app product ID (connected to Play Store & Google Pay).
        // Create matching One-Time Product with ID "vip_remove_ads" in Google Play Console -> Monetize -> Products.
        buildConfigField(
            "String",
            "PLAY_PRODUCT_AD_FREE",
            "\"vip_remove_ads\""
        )

        // Google AdMob switch (automatically suppressed for Golden Cookie Ad-Free buyers)
        buildConfigField("boolean", "ADMOB_ENABLED", admobEnabled.toString())
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile").trim())
                storePassword = keystoreProps.getProperty("storePassword").orEmpty()
                keyAlias = keystoreProps.getProperty("keyAlias").orEmpty()
                keyPassword = keystoreProps.getProperty("keyPassword").orEmpty()
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    bundle {
        language {
            enableSplit = false
        }
        density {
            enableSplit = true
        }
        abi {
            enableSplit = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            buildConfigField("String", "ADMOB_INTERSTITIAL_ID", "\"$admobInterstitialReleaseId\"")
            if (hasReleaseKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
            ndk {
                debugSymbolLevel = "SYMBOL_TABLE"
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            // Keep package name com.devjorak.mudai so Firebase Auth (SHA-1) & Play Billing work in Android Studio debug runs
            versionNameSuffix = "-debug"
            buildConfigField("String", "ADMOB_INTERSTITIAL_ID", "\"$admobInterstitialDebugId\"")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = true
        abortOnError = false
    }
}

val syncMudaiWebAssets by tasks.registering {
    description = "Syncs the newest verified compiled Mudai web bundle into Android assets/www before APK/AAB build."
    outputs.upToDateWhen { false }
    doLast {
        val repoRoot = rootProject.projectDir.parentFile
        val distDir = file("${repoRoot}/dist")
        val docsDir = file("${repoRoot}/docs")
        val targetWww = file("src/main/assets/www")
        val entryScriptRegex = Regex("""src=["']\.?/?assets/([^"']+\.js)["']""")

        fun hasValidBundle(dir: File): Boolean {
            val indexFile = File(dir, "index.html")
            val assetsDir = File(dir, "assets")
            if (!indexFile.isFile || indexFile.length() <= 200L || !assetsDir.isDirectory) {
                return false
            }
            val html = runCatching { indexFile.readText(Charsets.UTF_8) }.getOrNull().orEmpty()
            val entryMatch = entryScriptRegex.find(html)
            if (entryMatch != null) {
                val entryJs = File(assetsDir, entryMatch.groupValues[1])
                return entryJs.isFile && entryJs.length() > 0L
            }
            return assetsDir.listFiles()?.any { it.extension == "js" } == true
        }

        val targetValid = hasValidBundle(targetWww)
        val targetModified = if (targetValid) File(targetWww, "index.html").lastModified() else 0L

        val newestExternal = listOf(distDir, docsDir)
            .filter { hasValidBundle(it) }
            .maxByOrNull { File(it, "index.html").lastModified() }

        val shouldSyncFromExternal = newestExternal != null && (
            !targetValid ||
                File(newestExternal, "index.html").lastModified() > targetModified
            )

        if (shouldSyncFromExternal && newestExternal != null) {
            delete(targetWww)
            targetWww.mkdirs()
            copy {
                from(newestExternal) {
                    exclude("assets/aistudio/**")
                }
                into(targetWww)
            }
            logger.lifecycle("Mudai: Synced standalone web assets from ${newestExternal.name}/ into assets/www/")
        } else if (targetValid) {
            logger.lifecycle("Mudai: Using up-to-date standalone assets/www/")
        } else {
            logger.warn(
                "Mudai: assets/www/index.html is missing or incomplete and neither dist/ nor docs/ had a valid bundle. " +
                    "Run `npm run build` in the repository root first."
            )
        }
    }
}

tasks.named("preBuild") {
    dependsOn(syncMudaiWebAssets)
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.android.billingclient:billing:8.3.0")
    implementation("com.google.android.play:app-update-ktx:2.1.0")
    implementation("com.google.android.gms:play-services-ads:23.6.0")
}
