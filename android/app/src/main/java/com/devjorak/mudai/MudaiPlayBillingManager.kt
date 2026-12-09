package com.devjorak.mudai

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.edit
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native Google Play Billing manager (Google Play Store & Google Pay checkout).
 *
 * Handles:
 * - Connecting to Google Play BillingClient with safe reconnection and queued callbacks
 * - Querying real localized product price from Google Play Console (`vip_remove_ads`)
 * - Launching the native Google Play / Google Pay checkout sheet (cards, e-wallets, Play balance, carrier billing) on the main UI thread
 * - Pending payment support (e-wallets / cash / delayed confirmation)
 * - Verifying & acknowledging completed purchases and disabling AdMob immediately
 * - Restoring purchases automatically on reinstall or device switch
 */
object MudaiPlayBillingManager : PurchasesUpdatedListener {
    private const val TAG = "MudaiPlayBilling"
    private const val PREFS_NAME = "mudai_play_billing_v1"
    private const val KEY_OWNED_AD_FREE = "owned_ad_free"
    private const val KEY_ORDER_ID = "last_order_id"

    private val ALLOWED_PRODUCTS = setOf(BuildConfig.PLAY_PRODUCT_AD_FREE)
    private val mainHandler = Handler(Looper.getMainLooper())

    private var appContext: Context? = null
    private var billingClient: BillingClient? = null
    private var adFreeProductDetails: ProductDetails? = null
    private var eventCallback: ((String) -> Unit)? = null

    private val isConnected = AtomicBoolean(false)
    private val isConnecting = AtomicBoolean(false)
    private val ownedAdFree = AtomicBoolean(false)
    private val pendingConnectWaiters =
        CopyOnWriteArrayList<Pair<(() -> Unit)?, ((String) -> Unit)?>>()

    fun initialize(context: Context, onEvent: (String) -> Unit) {
        val ctx = context.applicationContext
        appContext = ctx
        eventCallback = onEvent

        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val alreadyOwned = prefs.getBoolean(KEY_OWNED_AD_FREE, false)
        ownedAdFree.set(alreadyOwned)
        if (alreadyOwned) {
            MudaiAdMobManager.setAdFree(true)
        }

        if (billingClient == null) {
            billingClient = BillingClient.newBuilder(ctx)
                .setListener(this)
                .enableAutoServiceReconnection()
                .enablePendingPurchases(
                    PendingPurchasesParams.newBuilder()
                        .enableOneTimeProducts()
                        .build()
                )
                .build()
        }
        connectIfNeeded()
    }

    fun destroy() {
        eventCallback = null
        pendingConnectWaiters.clear()
        try {
            billingClient?.endConnection()
        } catch (_: Exception) {
            // Ignore shutdown errors
        }
        billingClient = null
        isConnected.set(false)
        isConnecting.set(false)
    }

    fun isAvailable(): Boolean = billingClient != null

    @Suppress("unused")
    fun isAdFreeOwned(): Boolean = ownedAdFree.get()

    fun getStateJson(): String {
        val offer = adFreeProductDetails?.oneTimePurchaseOfferDetails
        return JSONObject()
            .put("available", billingClient != null)
            .put("ready", isConnected.get() && adFreeProductDetails != null)
            .put("connected", isConnected.get())
            .put("ownedAdFree", ownedAdFree.get())
            .put("productId", BuildConfig.PLAY_PRODUCT_AD_FREE)
            .put("formattedPrice", offer?.formattedPrice ?: "")
            .put("currencyCode", offer?.priceCurrencyCode ?: "")
            .put("title", adFreeProductDetails?.name ?: "Golden Cookie Pass")
            .toString()
    }

    fun refreshPurchases() {
        if (!isConnected.get()) {
            connectIfNeeded()
            return
        }
        queryExistingPurchases(userInitiated = false)
    }

    fun restorePurchases() {
        if (!isConnected.get()) {
            connectIfNeeded(
                onConnected = { queryExistingPurchases(userInitiated = true) },
                onFailed = { reason ->
                    emitEvent("error", reason, owned = ownedAdFree.get())
                }
            )
            return
        }
        queryExistingPurchases(userInitiated = true)
    }

    fun launchPurchase(activity: Activity, productId: String) {
        val normalizedId = productId.trim().ifBlank { BuildConfig.PLAY_PRODUCT_AD_FREE }
        if (!ALLOWED_PRODUCTS.contains(normalizedId)) {
            emitEvent("error", "Invalid product ID.", owned = ownedAdFree.get())
            return
        }

        val client = billingClient
        if (client == null) {
            emitEvent("error", "Google Play Billing is unavailable on this device.", owned = ownedAdFree.get())
            return
        }

        if (!isConnected.get()) {
            connectIfNeeded(
                onConnected = {
                    if (adFreeProductDetails != null) {
                        launchFlowInternal(activity)
                    } else {
                        queryProductDetails {
                            launchFlowInternal(activity)
                        }
                    }
                },
                onFailed = { reason ->
                    emitEvent("error", reason, owned = ownedAdFree.get())
                }
            )
            return
        }

        if (adFreeProductDetails == null) {
            queryProductDetails {
                launchFlowInternal(activity)
            }
            return
        }

        launchFlowInternal(activity)
    }

    private fun launchFlowInternal(activity: Activity) {
        mainHandler.post {
            val client = billingClient ?: return@post
            val details = adFreeProductDetails
            if (details == null) {
                emitEvent(
                    "error",
                    "Play Store product '${BuildConfig.PLAY_PRODUCT_AD_FREE}' is not active yet. Make sure the app is installed via Google Play and the one-time product is published in Play Console.",
                    owned = ownedAdFree.get()
                )
                return@post
            }
            if (activity.isFinishing || activity.isDestroyed) return@post

            val productParams = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(details)
                .build()
            val flowParams = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(listOf(productParams))
                .build()

            val result = client.launchBillingFlow(activity, flowParams)
            if (result.responseCode != BillingClient.BillingResponseCode.OK) {
                val msg = when (result.responseCode) {
                    BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> {
                        markOwned(orderId = null)
                        emitEvent("restored", "Already owned on Google Play! Golden Cookie Ad-Free restored.", owned = true)
                        return@post
                    }
                    BillingClient.BillingResponseCode.BILLING_UNAVAILABLE ->
                        "Google Play Billing is unavailable. Sign in to Google Play Store on this device."
                    else -> result.debugMessage.ifBlank { "Unable to open Google Play checkout." }
                }
                emitEvent("error", msg, owned = ownedAdFree.get())
            }
        }
    }

    private fun connectIfNeeded(
        onConnected: (() -> Unit)? = null,
        onFailed: ((String) -> Unit)? = null
    ) {
        val client = billingClient
        if (client == null) {
            onFailed?.invoke("Google Play Billing is unavailable on this device.")
            return
        }
        if (isConnected.get()) {
            onConnected?.invoke()
            return
        }
        if (onConnected != null || onFailed != null) {
            pendingConnectWaiters.add(onConnected to onFailed)
        }
        if (!isConnecting.compareAndSet(false, true)) return

        try {
            client.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(billingResult: BillingResult) {
                    isConnecting.set(false)
                    if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
                        isConnected.set(true)
                        Log.i(TAG, "Google Play Billing connected.")
                        queryProductDetails {
                            queryExistingPurchases(userInitiated = false)
                            val waiters = pendingConnectWaiters.toList()
                            pendingConnectWaiters.clear()
                            waiters.forEach { (ok, _) -> ok?.invoke() }
                        }
                    } else {
                        isConnected.set(false)
                        Log.w(TAG, "Play Billing setup failed: ${billingResult.responseCode} ${billingResult.debugMessage}")
                        emitStateSync()
                        val reason = when (billingResult.responseCode) {
                            BillingClient.BillingResponseCode.BILLING_UNAVAILABLE ->
                                "Google Play Store billing is unavailable. Sign in to Google Play on this device."
                            BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE,
                            BillingClient.BillingResponseCode.NETWORK_ERROR ->
                                "Could not reach Google Play Store. Check your internet connection and try again."
                            else ->
                                billingResult.debugMessage.ifBlank {
                                    "Could not connect to Google Play Store right now."
                                }
                        }
                        val waiters = pendingConnectWaiters.toList()
                        pendingConnectWaiters.clear()
                        waiters.forEach { (_, fail) -> fail?.invoke(reason) }
                    }
                }

                override fun onBillingServiceDisconnected() {
                    isConnected.set(false)
                    isConnecting.set(false)
                    Log.w(TAG, "Google Play Billing disconnected.")
                }
            })
        } catch (e: Exception) {
            isConnecting.set(false)
            isConnected.set(false)
            Log.w(TAG, "Play Billing startConnection error: ${e.message}")
            val waiters = pendingConnectWaiters.toList()
            pendingConnectWaiters.clear()
            waiters.forEach { (_, fail) ->
                fail?.invoke("Could not connect to Google Play Store right now.")
            }
        }
    }

    private fun queryProductDetails(onComplete: (() -> Unit)? = null) {
        val client = billingClient ?: return
        if (!isConnected.get()) {
            onComplete?.invoke()
            return
        }

        val productList = listOf(
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(BuildConfig.PLAY_PRODUCT_AD_FREE)
                .setProductType(BillingClient.ProductType.INAPP)
                .build()
        )
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(productList)
            .build()

        client.queryProductDetailsAsync(params) { billingResult, queryProductDetailsResult ->
            if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
                val productDetailsList = queryProductDetailsResult.productDetailsList
                val unfetchedList = queryProductDetailsResult.unfetchedProductList
                if (unfetchedList.isNotEmpty()) {
                    Log.w(
                        TAG,
                        "Unfetched Play products: ${unfetchedList.joinToString { "${it.productId} (status ${it.statusCode})" }}"
                    )
                }
                adFreeProductDetails = productDetailsList.firstOrNull {
                    it.productId == BuildConfig.PLAY_PRODUCT_AD_FREE
                }
                emitStateSync()
            } else {
                Log.w(TAG, "queryProductDetailsAsync failed: ${billingResult.debugMessage}")
            }
            onComplete?.invoke()
        }
    }

    private fun queryExistingPurchases(userInitiated: Boolean) {
        val client = billingClient ?: return
        if (!isConnected.get()) {
            if (userInitiated) {
                emitEvent("error", "Could not connect to Google Play Store.", owned = ownedAdFree.get())
            }
            return
        }

        val params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP)
            .build()

        client.queryPurchasesAsync(params) { billingResult, purchases ->
            if (billingResult.responseCode != BillingClient.BillingResponseCode.OK) {
                if (userInitiated) {
                    emitEvent(
                        "error",
                        billingResult.debugMessage.ifBlank { "Unable to check Google Play purchases." },
                        owned = ownedAdFree.get()
                    )
                }
                return@queryPurchasesAsync
            }

            val validPurchase = purchases.firstOrNull { purchase ->
                purchase.purchaseState == Purchase.PurchaseState.PURCHASED &&
                    purchase.products.contains(BuildConfig.PLAY_PRODUCT_AD_FREE)
            }

            if (validPurchase != null) {
                acknowledgeIfNeeded(validPurchase) {
                    markOwned(validPurchase.orderId)
                    emitEvent(
                        if (userInitiated) "restored" else "sync",
                        "Golden Cookie Ad-Free restored from Google Play!",
                        owned = true,
                        orderId = validPurchase.orderId
                    )
                }
            } else {
                if (userInitiated) {
                    emitEvent(
                        "not_found",
                        "No previous Google Play purchase found on this Google account.",
                        owned = ownedAdFree.get()
                    )
                } else {
                    emitStateSync()
                }
            }
        }
    }

    override fun onPurchasesUpdated(billingResult: BillingResult, purchases: MutableList<Purchase>?) {
        when (billingResult.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                if (purchases.isNullOrEmpty()) return
                for (purchase in purchases) {
                    if (!purchase.products.contains(BuildConfig.PLAY_PRODUCT_AD_FREE)) continue
                    when (purchase.purchaseState) {
                        Purchase.PurchaseState.PURCHASED -> {
                            acknowledgeIfNeeded(purchase) {
                                markOwned(purchase.orderId)
                                emitEvent(
                                    "purchased",
                                    "Payment confirmed via Google Play! Golden Cookie Ad-Free is now active.",
                                    owned = true,
                                    orderId = purchase.orderId
                                )
                            }
                        }
                        Purchase.PurchaseState.PENDING -> {
                            emitEvent(
                                "pending",
                                "Your Google Play payment is pending confirmation. Ad-Free unlocks automatically once completed.",
                                owned = ownedAdFree.get(),
                                orderId = purchase.orderId
                            )
                        }
                        else -> Unit
                    }
                }
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> {
                emitEvent("cancelled", "Google Play checkout cancelled.", owned = ownedAdFree.get())
            }
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> {
                queryExistingPurchases(userInitiated = true)
            }
            else -> {
                val msg = billingResult.debugMessage.ifBlank {
                    "Google Play checkout failed (code ${billingResult.responseCode})."
                }
                emitEvent("error", msg, owned = ownedAdFree.get())
            }
        }
    }

    private fun acknowledgeIfNeeded(purchase: Purchase, onDone: () -> Unit) {
        val client = billingClient ?: run {
            onDone()
            return
        }
        if (purchase.isAcknowledged) {
            onDone()
            return
        }
        val ackParams = AcknowledgePurchaseParams.newBuilder()
            .setPurchaseToken(purchase.purchaseToken)
            .build()
        client.acknowledgePurchase(ackParams) { result ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                Log.i(TAG, "Google Play purchase acknowledged.")
            } else {
                Log.w(TAG, "Acknowledge failed: ${result.debugMessage}")
            }
            onDone()
        }
    }

    private fun markOwned(orderId: String?) {
        ownedAdFree.set(true)
        MudaiAdMobManager.setAdFree(true)
        appContext?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)?.edit {
            putBoolean(KEY_OWNED_AD_FREE, true)
            if (!orderId.isNullOrBlank()) {
                putString(KEY_ORDER_ID, orderId)
            }
        }
    }

    private fun emitStateSync() {
        val offer = adFreeProductDetails?.oneTimePurchaseOfferDetails
        val json = JSONObject()
            .put("type", "sync")
            .put("available", billingClient != null)
            .put("ready", isConnected.get() && adFreeProductDetails != null)
            .put("connected", isConnected.get())
            .put("ownedAdFree", ownedAdFree.get())
            .put("productId", BuildConfig.PLAY_PRODUCT_AD_FREE)
            .put("formattedPrice", offer?.formattedPrice ?: "")
            .put("currencyCode", offer?.priceCurrencyCode ?: "")
            .put("title", adFreeProductDetails?.name ?: "Golden Cookie Pass")
            .toString()
        eventCallback?.invoke(json)
    }

    private fun emitEvent(type: String, message: String, owned: Boolean, orderId: String? = null) {
        val offer = adFreeProductDetails?.oneTimePurchaseOfferDetails
        val json = JSONObject()
            .put("type", type)
            .put("message", message)
            .put("available", billingClient != null)
            .put("ready", isConnected.get() && adFreeProductDetails != null)
            .put("connected", isConnected.get())
            .put("ownedAdFree", owned)
            .put("productId", BuildConfig.PLAY_PRODUCT_AD_FREE)
            .put("formattedPrice", offer?.formattedPrice ?: "")
            .put("currencyCode", offer?.priceCurrencyCode ?: "")
            .put("title", adFreeProductDetails?.name ?: "Golden Cookie Pass")
            .apply {
                if (!orderId.isNullOrBlank()) put("orderId", orderId)
            }
            .toString()
        eventCallback?.invoke(json)
    }
}
