import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.devjorak.mudai"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.devjorak.mudai"
        minSdk = 24
        targetSdk = 35
        versionCode = 18
        versionName = "1.4.8"

        // 100% standalone bundled web app served directly from app/src/main/assets/www/
        // Runs fully offline with zero "Asset not found" errors.
        buildConfigField(
            "String",
            "MUDAI_APP_URL",
            "\"https://appassets.androidplatform.net/index.html\""
        )
        // Optional: once your GitHub Pages site is live, you can point this at
        // "https://devjorak.github.io/Mudai/ota-manifest.json" for update notifications.
        buildConfigField(
            "String",
            "OTA_MANIFEST_URL",
            "\"\""
        )
        buildConfigField(
            "String",
            "APK_DOWNLOAD_URL",
            "\"\""
        )

        // =========================================================================
        // Start.io (StartApp) Ads Configuration — works on sideloaded APKs!
        // Paste your App ID from https://portal.start.io -> My Apps -> App ID
        // Leave empty ("") to disable ads until you are ready.
        // =========================================================================
        buildConfigField(
            "String",
            "STARTIO_APP_ID",
            "\"211132452\""
        )

        // Google Play Billing one-time in-app product ID (connected to Play Store & Google Pay).
        // Create a matching One-Time Product with ID "vip_remove_ads" in Google Play Console -> Monetize -> Products.
        buildConfigField(
            "String",
            "PLAY_PRODUCT_AD_FREE",
            "\"vip_remove_ads\""
        )
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            buildConfigField("boolean", "STARTIO_TEST_MODE", "false")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            buildConfigField("boolean", "STARTIO_TEST_MODE", "true")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

val syncMudaiWebAssets by tasks.registering {
    description = "Syncs the compiled Mudai web bundle into Android assets/www before APK build."
    doLast {
        val repoRoot = rootProject.projectDir.parentFile
        val distDir = file("${repoRoot}/dist")
        val docsDir = file("${repoRoot}/docs")
        val targetWww = file("src/main/assets/www")

        fun hasValidBundle(dir: File): Boolean {
            val indexFile = File(dir, "index.html")
            val assetsDir = File(dir, "assets")
            val hasJs = assetsDir.isDirectory && (assetsDir.listFiles()?.any { it.extension == "js" } == true)
            return indexFile.isFile && indexFile.length() > 200L && hasJs
        }

        val sourceDir = when {
            hasValidBundle(distDir) -> distDir
            hasValidBundle(docsDir) -> docsDir
            else -> null
        }

        if (sourceDir != null) {
            delete(targetWww)
            targetWww.mkdirs()
            copy {
                from(sourceDir) {
                    exclude("assets/aistudio/**")
                }
                into(targetWww)
            }
            logger.lifecycle("Mudai: Synced standalone web assets from ${sourceDir.name}/ into assets/www/")
        } else if (hasValidBundle(targetWww)) {
            logger.lifecycle("Mudai: Using pre-bundled standalone assets/www/")
        } else {
            logger.warn(
                "Mudai: assets/www/index.html is missing and neither dist/ nor docs/ was found. " +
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
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.startapp:inapp-sdk:5.5.2")
    implementation("com.android.billingclient:billing-ktx:7.1.1")
}
