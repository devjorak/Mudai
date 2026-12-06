package com.devjorak.mudai

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Google Play Store compliant update helper.
 *
 * Google Play's Device & Network Abuse policy forbids downloading or installing
 * APK binaries from outside Google Play. When the user taps "Check Updates" inside
 * the app, this opens Mudai's official Google Play Store listing so updates are
 * delivered securely through Google Play.
 */
object MudaiOtaUpdater {
    fun checkForOnlineUpdates(
        context: Context,
        forcePrompt: Boolean = false,
        onWebPushUpdateAvailable: () -> Unit = {}
    ) {
        if (!forcePrompt) return
        openPlayStoreListing(context)
    }

    fun openPlayStoreListing(context: Context) {
        val pkg = context.packageName.removeSuffix(".debug")
        try {
            val marketIntent = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(marketIntent)
        } catch (_: Exception) {
            try {
                val webIntent = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("https://play.google.com/store/apps/details?id=$pkg")
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(webIntent)
            } catch (_: Exception) {
                // No Play Store or browser installed
            }
        }
    }
}
