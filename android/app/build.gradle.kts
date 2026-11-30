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
        versionCode = 1
        versionName = "1.0"

        // 100% Standalone Local App URL — served directly from bundled app/src/main/assets/www/
        // Works completely offline and requires NO GitHub Pages or external website!
        buildConfigField(
            "String",
            "MUDAI_APP_URL",
            "\"https://appassets.androidplatform.net/index.html\""
        )

        // Optional: Set this later ONLY if you host an ota-manifest.json on your own website/GitHub Pages
        buildConfigField(
            "String",
            "OTA_MANIFEST_URL",
            "\"\""
        )

        buildConfigField(
            "String",
            "APK_DOWNLOAD_URL",
            "\"https://github.com/devjorak\""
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
