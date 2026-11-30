package com.devjorak.mudai

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.appcompat.app.AlertDialog
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Online Push Update (OTA) Engine for Mudai Android.
 *
 * Layer 1 (Instant Web UI Push Updates):
 *   Polls ota-manifest.json on launch/resume. When `webBuildId` changes on your server,
 *   the WebView cache is automatically cleared and refreshed — zero APK reinstall needed.
 *
 * Layer 2 (Native APK Push Updates):
 *   When `nativeVersionCode` > BuildConfig.VERSION_CODE, prompts the user cleanly to
 *   download the latest standalone APK from GitHub Releases.
 */
object MudaiOtaUpdater {
    private const val PREFS_NAME = "mudai_ota_prefs"
    private const val KEY_LAST_WEB_BUILD = "last_web_build_id"
    private const val KEY_DISMISSED_NATIVE_CODE = "dismissed_native_code"

    data class OtaManifest(
        val appVersion: String,
        val webBuildId: String,
        val nativeVersionCode: Int,
        val apkDownloadUrl: String,
        val releaseNotes: String,
        val forceReload: Boolean
    )

    fun checkForOnlineUpdates(
        context: Context,
        forcePrompt: Boolean = false,
        onWebPushUpdateAvailable: (OtaManifest) -> Unit
    ) {
        thread(name = "mudai-ota-check") {
            try {
                val url = URL("${BuildConfig.OTA_MANIFEST_URL}?t=${System.currentTimeMillis()}")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6000
                    readTimeout = 6000
                    useCaches = false
                    requestMethod = "GET"
                    setRequestProperty("Cache-Control", "no-cache")
                }

                if (conn.responseCode !in 200..299) {
                    conn.disconnect()
                    return@thread
                }

                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()

                val json = JSONObject(body)
                val manifest = OtaManifest(
                    appVersion = json.optString("appVersion", BuildConfig.VERSION_NAME),
                    webBuildId = json.optString("webBuildId", ""),
                    nativeVersionCode = json.optInt("nativeVersionCode", BuildConfig.VERSION_CODE),
                    apkDownloadUrl = json.optString("apkDownloadUrl", BuildConfig.APK_DOWNLOAD_URL),
                    releaseNotes = json.optString("releaseNotes", "A new version of Mudai is ready."),
                    forceReload = json.optBoolean("forceReload", false)
                )

                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val savedWebBuild = prefs.getString(KEY_LAST_WEB_BUILD, null)
                val mainHandler = Handler(Looper.getMainLooper())

                // 1. Check Native APK upgrade first
                val dismissedCode = prefs.getInt(KEY_DISMISSED_NATIVE_CODE, 0)
                if (manifest.nativeVersionCode > BuildConfig.VERSION_CODE &&
                    (forcePrompt || manifest.nativeVersionCode > dismissedCode)
                ) {
                    mainHandler.post {
                        showNativeUpdateDialog(context, manifest)
                    }
                    return@thread
                }

                // 2. Check Instant Web Push Update (OTA)
                if (manifest.webBuildId.isNotBlank()) {
                    if (savedWebBuild == null) {
                        prefs.edit().putString(KEY_LAST_WEB_BUILD, manifest.webBuildId).apply()
                    } else if (savedWebBuild != manifest.webBuildId || manifest.forceReload) {
                        prefs.edit().putString(KEY_LAST_WEB_BUILD, manifest.webBuildId).apply()
                        mainHandler.post {
                            onWebPushUpdateAvailable(manifest)
                        }
                    }
                }
            } catch (_: Exception) {
                // Offline or unreachable — Mudai continues seamlessly with offline cache
            }
        }
    }

    private fun showNativeUpdateDialog(context: Context, manifest: OtaManifest) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        AlertDialog.Builder(context)
            .setTitle("Mudai ${manifest.appVersion} Available")
            .setMessage(manifest.releaseNotes)
            .setPositiveButton("Download APK") { _, _ ->
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(manifest.apkDownloadUrl))
                    context.startActivity(intent)
                } catch (_: Exception) {
                    // Ignore if no browser installed
                }
            }
            .setNegativeButton("Later") { _, _ ->
                prefs.edit().putInt(KEY_DISMISSED_NATIVE_CODE, manifest.nativeVersionCode).apply()
            }
            .show()
    }
}
