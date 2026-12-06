package com.devjorak.mudai

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Official Google Play Store In-App Updates helper for Mudai.
 *
 * - On launch (forceOpenPlayStore = false): silently queries Google Play In-App Updates
 *   and triggers Google Play's native flexible update prompt if a newer Play Store release exists.
 * - On user tap (forceOpenPlayStore = true): triggers Google Play In-App Updates if available,
 *   or opens Mudai's official Google Play Store listing so the user can check/update directly.
 */
object MudaiOtaUpdater {
    private const val PLAY_UPDATE_REQUEST_CODE = 4201

    fun checkForOnlineUpdates(
        context: Context,
        forcePrompt: Boolean = false,
        onWebPushUpdateAvailable: () -> Unit = {}
    ) {
        val activity = context as? Activity
        if (activity == null) {
            if (forcePrompt) openPlayStoreListing(context)
            return
        }

        try {
            val appUpdateManager = AppUpdateManagerFactory.create(activity)
            appUpdateManager.appUpdateInfo
                .addOnSuccessListener { info ->
                    val available =
                        info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
                            info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
                    if (available) {
                        try {
                            appUpdateManager.startUpdateFlowForResult(
                                info,
                                activity,
                                AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(),
                                PLAY_UPDATE_REQUEST_CODE
                            )
                        } catch (_: Exception) {
                            if (forcePrompt) openPlayStoreListing(activity)
                        }
                    } else if (forcePrompt) {
                        openPlayStoreListing(activity)
                    }
                }
                .addOnFailureListener {
                    // When installed outside Play Store (e.g. Android Studio debug run),
                    // open Mudai's Google Play Store listing if the user tapped Check Updates.
                    if (forcePrompt) {
                        openPlayStoreListing(activity)
                    }
                }
        } catch (_: Exception) {
            if (forcePrompt) {
                openPlayStoreListing(activity)
            }
        }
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
