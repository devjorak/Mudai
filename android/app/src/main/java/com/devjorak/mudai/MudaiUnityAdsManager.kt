package com.devjorak.mudai

import android.app.Activity
import android.content.Context
import android.util.Log
import com.unity3d.ads.IUnityAdsInitializationListener
import com.unity3d.ads.IUnityAdsLoadListener
import com.unity3d.ads.IUnityAdsShowListener
import com.unity3d.ads.UnityAds
import com.unity3d.ads.UnityAdsShowOptions
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Self-contained Unity Ads lifecycle manager for Mudai Android.
 *
 * - Safe no-op when BuildConfig.UNITY_GAME_ID is blank so builds always run cleanly.
 * - Automatically preloads Interstitial & Rewarded placements once initialized.
 * - Re-preloads the next ad immediately after each impression or failure.
 */
object MudaiUnityAdsManager {
    private const val TAG = "MudaiUnityAds"

    private val initialized = AtomicBoolean(false)
    private val initializing = AtomicBoolean(false)
    private val interstitialReady = AtomicBoolean(false)
    private val rewardedReady = AtomicBoolean(false)

    private val gameId: String
        get() = BuildConfig.UNITY_GAME_ID.trim()

    private val interstitialPlacementId: String
        get() = BuildConfig.UNITY_INTERSTITIAL_PLACEMENT_ID.trim().ifEmpty { "Interstitial_Android" }

    private val rewardedPlacementId: String
        get() = BuildConfig.UNITY_REWARDED_PLACEMENT_ID.trim().ifEmpty { "Rewarded_Android" }

    fun isConfigured(): Boolean = gameId.isNotEmpty()

    fun isInterstitialReady(): Boolean = isConfigured() && initialized.get() && interstitialReady.get()

    fun isRewardedReady(): Boolean = isConfigured() && initialized.get() && rewardedReady.get()

    fun initialize(context: Context) {
        if (!isConfigured()) {
            Log.i(TAG, "UNITY_GAME_ID is empty — Unity Ads disabled until configured in app/build.gradle.kts.")
            return
        }
        if (initialized.get() || !initializing.compareAndSet(false, true)) {
            return
        }

        try {
            UnityAds.initialize(
                context.applicationContext,
                gameId,
                BuildConfig.UNITY_TEST_MODE,
                object : IUnityAdsInitializationListener {
                    override fun onInitializationComplete() {
                        initialized.set(true)
                        initializing.set(false)
                        Log.i(TAG, "Unity Ads initialized (testMode=${BuildConfig.UNITY_TEST_MODE}).")
                        preloadInterstitial()
                        preloadRewarded()
                    }

                    override fun onInitializationFailed(
                        error: UnityAds.UnityAdsInitializationError?,
                        message: String?
                    ) {
                        initializing.set(false)
                        Log.w(TAG, "Unity Ads init failed: $error - $message")
                    }
                }
            )
        } catch (e: Exception) {
            initializing.set(false)
            Log.w(TAG, "Unity Ads init threw exception: ${e.message}")
        }
    }

    fun preloadInterstitial() {
        if (!isConfigured() || !initialized.get()) return
        try {
            UnityAds.load(
                interstitialPlacementId,
                object : IUnityAdsLoadListener {
                    override fun onUnityAdsAdLoaded(placementId: String?) {
                        interstitialReady.set(true)
                        Log.d(TAG, "Interstitial loaded: $placementId")
                    }

                    override fun onUnityAdsFailedToLoad(
                        placementId: String?,
                        error: UnityAds.UnityAdsLoadError?,
                        message: String?
                    ) {
                        interstitialReady.set(false)
                        Log.w(TAG, "Interstitial failed to load ($placementId): $error - $message")
                    }
                }
            )
        } catch (e: Exception) {
            interstitialReady.set(false)
            Log.w(TAG, "Interstitial preload error: ${e.message}")
        }
    }

    fun preloadRewarded() {
        if (!isConfigured() || !initialized.get()) return
        try {
            UnityAds.load(
                rewardedPlacementId,
                object : IUnityAdsLoadListener {
                    override fun onUnityAdsAdLoaded(placementId: String?) {
                        rewardedReady.set(true)
                        Log.d(TAG, "Rewarded loaded: $placementId")
                    }

                    override fun onUnityAdsFailedToLoad(
                        placementId: String?,
                        error: UnityAds.UnityAdsLoadError?,
                        message: String?
                    ) {
                        rewardedReady.set(false)
                        Log.w(TAG, "Rewarded failed to load ($placementId): $error - $message")
                    }
                }
            )
        } catch (e: Exception) {
            rewardedReady.set(false)
            Log.w(TAG, "Rewarded preload error: ${e.message}")
        }
    }

    fun showInterstitial(activity: Activity, onDone: ((Boolean) -> Unit)? = null) {
        if (!isInterstitialReady() || activity.isFinishing || activity.isDestroyed) {
            if (initialized.get() && !interstitialReady.get()) {
                preloadInterstitial()
            }
            onDone?.invoke(false)
            return
        }

        interstitialReady.set(false)
        try {
            UnityAds.show(
                activity,
                interstitialPlacementId,
                UnityAdsShowOptions(),
                object : IUnityAdsShowListener {
                    override fun onUnityAdsShowFailure(
                        placementId: String?,
                        error: UnityAds.UnityAdsShowError?,
                        message: String?
                    ) {
                        Log.w(TAG, "Interstitial show failed: $error - $message")
                        preloadInterstitial()
                        onDone?.invoke(false)
                    }

                    override fun onUnityAdsShowStart(placementId: String?) {
                        Log.d(TAG, "Interstitial started: $placementId")
                    }

                    override fun onUnityAdsShowClick(placementId: String?) {
                        // Tracked by Unity SDK
                    }

                    override fun onUnityAdsShowComplete(
                        placementId: String?,
                        state: UnityAds.UnityAdsShowCompletionState?
                    ) {
                        preloadInterstitial()
                        onDone?.invoke(true)
                    }
                }
            )
        } catch (e: Exception) {
            Log.w(TAG, "Interstitial show threw exception: ${e.message}")
            preloadInterstitial()
            onDone?.invoke(false)
        }
    }

    fun showRewarded(activity: Activity, onResult: (Boolean) -> Unit) {
        if (!isRewardedReady() || activity.isFinishing || activity.isDestroyed) {
            if (initialized.get() && !rewardedReady.get()) {
                preloadRewarded()
            }
            onResult(false)
            return
        }

        rewardedReady.set(false)
        try {
            UnityAds.show(
                activity,
                rewardedPlacementId,
                UnityAdsShowOptions(),
                object : IUnityAdsShowListener {
                    override fun onUnityAdsShowFailure(
                        placementId: String?,
                        error: UnityAds.UnityAdsShowError?,
                        message: String?
                    ) {
                        Log.w(TAG, "Rewarded show failed: $error - $message")
                        preloadRewarded()
                        onResult(false)
                    }

                    override fun onUnityAdsShowStart(placementId: String?) {
                        Log.d(TAG, "Rewarded started: $placementId")
                    }

                    override fun onUnityAdsShowClick(placementId: String?) {
                        // Tracked by Unity SDK
                    }

                    override fun onUnityAdsShowComplete(
                        placementId: String?,
                        state: UnityAds.UnityAdsShowCompletionState?
                    ) {
                        preloadRewarded()
                        onResult(state == UnityAds.UnityAdsShowCompletionState.COMPLETED)
                    }
                }
            )
        } catch (e: Exception) {
            Log.w(TAG, "Rewarded show threw exception: ${e.message}")
            preloadRewarded()
            onResult(false)
        }
    }
}
