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
        versionCode = 5
        versionName = "1.3.0"

        // 100% standalone bundled web app served directly from app/src/main/assets/www/
        // Runs fully offline with zero "URL not found" errors.
        buildConfigField(
            "String",
            "MUDAI_APP_URL",
            "\"https://appassets.androidplatform.net/index.html\""
        )
        // Optional: once your GitHub Pages site is live, you can point this at
        // "https://devjorak.github.io/mudai/ota-manifest.json" for update notifications.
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
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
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

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
