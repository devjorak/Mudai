package com.devjorak.mudai

import android.app.Activity
import android.content.Context
import android.util.Log
import com.startapp.sdk.adsbase.Ad
import com.startapp.sdk.adsbase.StartAppAd
import com.startapp.sdk.adsbase.StartAppSDK
import com.startapp.sdk.adsbase.adlisteners.AdDisplayListener
import com.startapp.sdk.adsbase.adlisteners.AdEventListener
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Self-contained Start.io (StartApp) Ads lifecycle manager for Mudai Android.
 *
 * Works on sideloaded APKs outside Google Play Store as well as store builds.
 * - Safe no-op when BuildConfig.STARTIO_APP_ID is blank so builds always run cleanly.
 * - Disables automatic splash/return ads so ads ONLY appear between chapters
 *   (strictly respecting Cookie Supporter zero-ad status and daily caps).
 */
object MudaiStartIoAdsManager {
    private const val TAG = "MudaiStartIoAds"

    private val initialized = AtomicBoolean(false)
    private val initializing = AtomicBoolean(false)
    private val interstitialReady = AtomicBoolean(false)
    private val rewardedReady = AtomicBoolean(false)

    private var appContext: Context? = null
    private var interstitialAd: StartAppAd? = null
    private var rewardedAd: StartAppAd? = null

    private val appId: String
        get() = BuildConfig.STARTIO_APP_ID.trim()

    fun isConfigured(): Boolean = appId.isNotEmpty()

    fun isInterstitialReady(): Boolean {
        val ad = interstitialAd
        return isConfigured() && initialized.get() && interstitialReady.get() && ad != null && ad.isReady
    }

    fun isRewardedReady(): Boolean {
        val ad = rewardedAd
        return isConfigured() && initialized.get() && rewardedReady.get() && ad != null && ad.isReady
    }

    fun initialize(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        if (!isConfigured()) {
            Log.i(TAG, "STARTIO_APP_ID is empty — Start.io Ads disabled until configured in app/build.gradle.kts.")
            return
        }
        if (initialized.get() || !initializing.compareAndSet(false, true)) {
            return
        }

        try {
            StartAppSDK.setTestAdsEnabled(BuildConfig.STARTIO_TEST_MODE)
            StartAppSDK.initParams(ctx, appId)
                .setReturnAdsEnabled(false)
                .setCallback {
                    initialized.set(true)
                    initializing.set(false)
                    Log.i(TAG, "Start.io SDK initialized (testMode=${BuildConfig.STARTIO_TEST_MODE}).")
                    preloadInterstitial()
                    preloadRewarded()
                }
                .init()
        } catch (e: Exception) {
            initializing.set(false)
            Log.w(TAG, "Start.io init threw exception: ${e.message}")
        }
    }

    fun preloadInterstitial() {
        val ctx = appContext ?: return
        if (!isConfigured() || !initialized.get()) return
        try {
            val ad = StartAppAd(ctx)
            interstitialAd = ad
            interstitialReady.set(false)
            ad.loadAd(
                StartAppAd.AdMode.AUTOMATIC,
                object : AdEventListener {
                    override fun onReceiveAd(receivedAd: Ad) {
                        interstitialReady.set(true)
                        Log.d(TAG, "Start.io interstitial ready.")
                    }

                    override fun onFailedToReceiveAd(failedAd: Ad?) {
                        interstitialReady.set(false)
                        Log.w(TAG, "Start.io interstitial failed to load: ${failedAd?.errorMessage}")
                    }
                }
            )
        } catch (e: Exception) {
            interstitialReady.set(false)
            Log.w(TAG, "Start.io interstitial preload error: ${e.message}")
        }
    }

    fun preloadRewarded() {
        val ctx = appContext ?: return
        if (!isConfigured() || !initialized.get()) return
        try {
            val ad = StartAppAd(ctx)
            rewardedAd = ad
            rewardedReady.set(false)
            ad.loadAd(
                StartAppAd.AdMode.REWARDED_VIDEO,
                object : AdEventListener {
                    override fun onReceiveAd(receivedAd: Ad) {
                        rewardedReady.set(true)
                        Log.d(TAG, "Start.io rewarded video ready.")
                    }

                    override fun onFailedToReceiveAd(failedAd: Ad?) {
                        rewardedReady.set(false)
                        Log.w(TAG, "Start.io rewarded failed to load: ${failedAd?.errorMessage}")
                    }
                }
            )
        } catch (e: Exception) {
            rewardedReady.set(false)
            Log.w(TAG, "Start.io rewarded preload error: ${e.message}")
        }
    }

    fun showInterstitial(activity: Activity, onDone: ((Boolean) -> Unit)? = null) {
        val ad = interstitialAd
        if (!isInterstitialReady() || ad == null || activity.isFinishing || activity.isDestroyed) {
            if (initialized.get() && !interstitialReady.get()) {
                preloadInterstitial()
            }
            onDone?.invoke(false)
            return
        }

        interstitialReady.set(false)
        try {
            val shown = ad.showAd(object : AdDisplayListener {
                override fun adHidden(hiddenAd: Ad) {
                    preloadInterstitial()
                    onDone?.invoke(true)
                }

                override fun adDisplayed(displayedAd: Ad) {
                    Log.d(TAG, "Start.io interstitial displayed.")
                }

                override fun adClicked(clickedAd: Ad) {
                    // Handled by Start.io SDK
                }

                override fun adNotDisplayed(notDisplayedAd: Ad) {
                    Log.w(TAG, "Start.io interstitial not displayed: ${notDisplayedAd.errorMessage}")
                    preloadInterstitial()
                    onDone?.invoke(false)
                }
            })
            if (!shown) {
                preloadInterstitial()
                onDone?.invoke(false)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Start.io interstitial show threw exception: ${e.message}")
            preloadInterstitial()
            onDone?.invoke(false)
        }
    }

    fun showRewarded(activity: Activity, onResult: (Boolean) -> Unit) {
        val ad = rewardedAd
        if (!isRewardedReady() || ad == null || activity.isFinishing || activity.isDestroyed) {
            if (initialized.get() && !rewardedReady.get()) {
                preloadRewarded()
            }
            onResult(false)
            return
        }

        rewardedReady.set(false)
        val completed = AtomicBoolean(false)
        try {
            ad.setVideoListener {
                completed.set(true)
            }
            val shown = ad.showAd(object : AdDisplayListener {
                override fun adHidden(hiddenAd: Ad) {
                    preloadRewarded()
                    onResult(completed.get())
                }

                override fun adDisplayed(displayedAd: Ad) {
                    Log.d(TAG, "Start.io rewarded video displayed.")
                }

                override fun adClicked(clickedAd: Ad) {
                    // Handled by Start.io SDK
                }

                override fun adNotDisplayed(notDisplayedAd: Ad) {
                    Log.w(TAG, "Start.io rewarded not displayed: ${notDisplayedAd.errorMessage}")
                    preloadRewarded()
                    onResult(false)
                }
            })
            if (!shown) {
                preloadRewarded()
                onResult(false)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Start.io rewarded show threw exception: ${e.message}")
            preloadRewarded()
            onResult(false)
        }
    }
}
