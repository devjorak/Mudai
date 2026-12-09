package com.devjorak.mudai

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.core.content.edit
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Reader-friendly Google AdMob manager for Mudai (Play Store ready).
 *
 * Strictly enforces Mudai's published daily ad caps (persisted across app restarts):
 * - Golden Cookie Ad-Free: 0 ads/day (all ads suppressed)
 * - Signed-in free account: max 3 ads/day (every 3 chapters, min 4 min cooldown)
 * - Guest / local mode: max 10 ads/day (every 2 chapters, min 2 min cooldown)
 *
 * Once the user hits their daily cap, ads stop completely (no preloads, no shows)
 * until the next local calendar day.
 */
object MudaiAdMobManager {

    private const val PREFS_NAME = "mudai_admob_daily_caps"
    private const val KEY_AD_DAY = "ad_day"
    private const val KEY_AD_COUNT = "ad_count"
    private const val KEY_CAP_THANKED_DAY = "ad_cap_thanked_day"

    private const val SIGNED_IN_DAILY_CAP = 3
    private const val GUEST_DAILY_CAP = 10

    private const val SIGNED_IN_CHAPTERS_BETWEEN_ADS = 3
    private const val GUEST_CHAPTERS_BETWEEN_ADS = 2

    private const val SIGNED_IN_COOLDOWN_MS = 4 * 60 * 1000L
    private const val GUEST_COOLDOWN_MS = 2 * 60 * 1000L

    private val mainHandler = Handler(Looper.getMainLooper())
    private val bgExecutor = Executors.newSingleThreadExecutor()
    private val initialized = AtomicBoolean(false)
    private val loading = AtomicBoolean(false)

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var isAdFree: Boolean = false

    @Volatile
    private var isGuestMode: Boolean = true

    @Volatile
    private var interstitialAd: InterstitialAd? = null

    @Volatile
    private var chapterTransitionsSinceAd: Int = 0

    @Volatile
    private var lastAdShownAtMs: Long = 0L

    @Volatile
    private var onDailyCapReached: ((shown: Int, cap: Int, isGuest: Boolean) -> Unit)? = null

    private fun todayKey(): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun currentDailyCap(): Int = when {
        isAdFree -> 0
        isGuestMode -> GUEST_DAILY_CAP
        else -> SIGNED_IN_DAILY_CAP
    }

    private fun chaptersBetweenAds(): Int =
        if (isGuestMode) GUEST_CHAPTERS_BETWEEN_ADS else SIGNED_IN_CHAPTERS_BETWEEN_ADS

    private fun cooldownMs(): Long =
        if (isGuestMode) GUEST_COOLDOWN_MS else SIGNED_IN_COOLDOWN_MS

    @Synchronized
    private fun getTodayShownCount(): Int {
        val ctx = appContext ?: return 0
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val today = todayKey()
        val storedDay = prefs.getString(KEY_AD_DAY, null)
        if (storedDay != today) {
            prefs.edit {
                putString(KEY_AD_DAY, today)
                putInt(KEY_AD_COUNT, 0)
            }
            return 0
        }
        return prefs.getInt(KEY_AD_COUNT, 0)
    }

    @Synchronized
    private fun recordAdShownToday(): Int {
        val ctx = appContext ?: return 0
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val today = todayKey()
        val storedDay = prefs.getString(KEY_AD_DAY, null)
        val current = if (storedDay == today) prefs.getInt(KEY_AD_COUNT, 0) else 0
        val next = current + 1
        prefs.edit {
            putString(KEY_AD_DAY, today)
            putInt(KEY_AD_COUNT, next)
        }
        return next
    }

    @Synchronized
    private fun markCapThankedTodayIfFirstTime(): Boolean {
        val ctx = appContext ?: return false
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val today = todayKey()
        if (prefs.getString(KEY_CAP_THANKED_DAY, null) == today) {
            return false
        }
        prefs.edit {
            putString(KEY_CAP_THANKED_DAY, today)
        }
        return true
    }

    private fun hasRemainingDailyQuota(): Boolean {
        val cap = currentDailyCap()
        return cap > 0 && getTodayShownCount() < cap
    }

    fun initialize(
        context: Context,
        onCapReached: ((shown: Int, cap: Int, isGuest: Boolean) -> Unit)? = null
    ) {
        appContext = context.applicationContext
        onCapReached?.let { onDailyCapReached = it }
        if (!BuildConfig.ADMOB_ENABLED || !hasRemainingDailyQuota()) return
        if (!initialized.compareAndSet(false, true)) {
            mainHandler.post { preloadInterstitial() }
            return
        }

        bgExecutor.execute {
            try {
                MobileAds.initialize(context.applicationContext) {
                    mainHandler.post {
                        preloadInterstitial()
                    }
                }
            } catch (_: Throwable) {
                initialized.set(false)
            }
        }
    }

    fun setAdFree(adFree: Boolean) {
        setAdPolicy(adFree = adFree, isGuest = isGuestMode)
    }

    fun setAdPolicy(adFree: Boolean, isGuest: Boolean) {
        isAdFree = adFree || MudaiPlayBillingManager.isAdFreeOwned()
        isGuestMode = isGuest

        if (!hasRemainingDailyQuota()) {
            mainHandler.post {
                interstitialAd = null
            }
            return
        }

        if (BuildConfig.ADMOB_ENABLED) {
            appContext?.let { ctx ->
                if (!initialized.get()) {
                    initialize(ctx)
                } else {
                    mainHandler.post { preloadInterstitial() }
                }
            }
        }
    }

    fun onChapterCompleted(activity: Activity) {
        if (!BuildConfig.ADMOB_ENABLED || !hasRemainingDailyQuota()) {
            interstitialAd = null
            return
        }

        chapterTransitionsSinceAd++
        val now = System.currentTimeMillis()
        val cooldownReady = lastAdShownAtMs == 0L || (now - lastAdShownAtMs) >= cooldownMs()

        if (chapterTransitionsSinceAd < chaptersBetweenAds() || !cooldownReady) {
            if (interstitialAd == null) {
                preloadInterstitial()
            }
            return
        }

        val readyAd = interstitialAd
        if (readyAd == null) {
            preloadInterstitial()
            return
        }

        interstitialAd = null
        chapterTransitionsSinceAd = 0

        readyAd.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdShowedFullScreenContent() {
                lastAdShownAtMs = System.currentTimeMillis()
                recordAdShownToday()
            }

            override fun onAdDismissedFullScreenContent() {
                val cap = currentDailyCap()
                val shown = getTodayShownCount()
                if (cap > 0 && shown >= cap) {
                    if (markCapThankedTodayIfFirstTime()) {
                        val listener = onDailyCapReached
                        if (listener != null) {
                            mainHandler.post {
                                listener(shown, cap, isGuestMode)
                            }
                        }
                    }
                } else if (hasRemainingDailyQuota()) {
                    preloadInterstitial()
                }
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                if (hasRemainingDailyQuota()) {
                    preloadInterstitial()
                }
            }
        }

        try {
            if (!activity.isFinishing && !activity.isDestroyed) {
                readyAd.show(activity)
            }
        } catch (_: Throwable) {
            if (hasRemainingDailyQuota()) {
                preloadInterstitial()
            }
        }
    }

    fun destroy() {
        interstitialAd = null
    }

    private fun preloadInterstitial() {
        val ctx = appContext ?: return
        if (!BuildConfig.ADMOB_ENABLED || !hasRemainingDailyQuota()) return
        if (interstitialAd != null || !loading.compareAndSet(false, true)) return

        val adUnitId = BuildConfig.ADMOB_INTERSTITIAL_ID.trim()
        if (adUnitId.isEmpty()) {
            loading.set(false)
            return
        }

        try {
            val request = AdRequest.Builder().build()
            InterstitialAd.load(
                ctx,
                adUnitId,
                request,
                object : InterstitialAdLoadCallback() {
                    override fun onAdLoaded(ad: InterstitialAd) {
                        loading.set(false)
                        interstitialAd = if (hasRemainingDailyQuota()) ad else null
                    }

                    override fun onAdFailedToLoad(loadAdError: LoadAdError) {
                        loading.set(false)
                        interstitialAd = null
                    }
                }
            )
        } catch (_: Throwable) {
            loading.set(false)
            interstitialAd = null
        }
    }
}
