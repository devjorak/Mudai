package com.devjorak.mudai

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.hardware.display.DisplayManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.provider.Settings
import android.view.Display
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.toColorInt
import androidx.core.net.toUri
import androidx.core.text.htmlEncode
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.util.Log
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class MainActivity : AppCompatActivity() {

    companion object {
        private const val LOCAL_HOST = "appassets.androidplatform.net"
        private const val MANGADEX_API_BASE = "https://api.mangadex.org"
        private const val NOTIFICATION_CHANNEL_ID = "mudai_chapter_releases"
        private const val BUNDLE_CACHE_PREFS = "mudai_bundle_prefs"
        private const val KEY_LAST_INDEX_SHA256 = "last_index_sha256"
        private const val MAX_IMAGE_BYTES = 18 * 1024 * 1024
        private const val MAX_FETCH_BYTES = 6 * 1024 * 1024
        private const val MAX_REDIRECTS = 5
        private val MANGADEX_IMAGE_HOST_REGEX =
            Regex("^(uploads\\.mangadex\\.org|[a-z0-9-]+\\.mangadex\\.network)$", RegexOption.IGNORE_CASE)
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private var authPopupDialog: Dialog? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val appHost: String by lazy { BuildConfig.MUDAI_APP_URL.toUri().host.orEmpty() }

    @Volatile
    private var isReaderActive: Boolean = false
    @Volatile
    private var isReaderHudVisible: Boolean = false
    private var lastSystemBarLeftPx: Int = 0
    private var lastSystemBarTopPx: Int = 0
    private var lastSystemBarRightPx: Int = 0
    private var lastSystemBarBottomPx: Int = 0
    private var lastImeBottomPx: Int = 0
    private var lastBackPressAt: Long = 0L
    private var displayListenerRegistered: Boolean = false

    private val highRefreshDisplayListener = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) = Unit
        override fun onDisplayRemoved(displayId: Int) = Unit
        override fun onDisplayChanged(displayId: Int) {
            if (!isFinishing && !isDestroyed) {
                runOnUiThread { applyNativeMaxRefreshRate() }
            }
        }
    }

    @Volatile
    private var chromeUserAgent: String =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36"

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return@registerForActivityResult

            val data = result.data
            if (result.resultCode == RESULT_OK && data != null) {
                val clipData = data.clipData
                if (clipData != null && clipData.itemCount > 0) {
                    val uris = Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                    callback.onReceiveValue(uris)
                } else if (data.data != null) {
                    callback.onReceiveValue(arrayOf(data.data!!))
                } else {
                    callback.onReceiveValue(null)
                }
            } else {
                callback.onReceiveValue(null)
            }
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val status = if (granted) "granted" else "denied"
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mudai-notification-permission', { detail: { status: '$status' } }));",
                    null
                )
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // True edge-to-edge transparent system bars so the Apple-style top header and bottom dock
        // flow seamlessly behind the status bar, camera cutout, and gesture navigation bar.
        window.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED)
        applyNativeMaxRefreshRate()
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            window.statusBarColor = Color.TRANSPARENT
            @Suppress("DEPRECATION")
            window.navigationBarColor = Color.TRANSPARENT
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                @Suppress("DEPRECATION")
                window.isStatusBarContrastEnforced = false
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        rootContainer = FrameLayout(this).apply {
            setLayerType(View.LAYER_TYPE_NONE, null)
            setBackgroundColor(Color.BLACK)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        webView = WebView(this).apply {
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            setBackgroundColor(Color.BLACK)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            isScrollbarFadingEnabled = true
            isHapticFeedbackEnabled = true
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                requestedFrameRate = View.REQUESTED_FRAME_RATE_CATEGORY_HIGH
            }
        }
        rootContainer.addView(webView)
        setContentView(rootContainer)
        registerDisplayRefreshListener()

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { _, windowInsets ->
            val sysBars = windowInsets.getInsetsIgnoringVisibility(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout()
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            lastSystemBarLeftPx = sysBars.left
            lastSystemBarTopPx = sysBars.top
            lastSystemBarRightPx = sysBars.right
            lastSystemBarBottomPx = sysBars.bottom
            lastImeBottomPx = ime.bottom
            applyRootInsetsPadding()
            pushSafeInsetsToWebView()
            WindowInsetsCompat.CONSUMED
        }

        configureWebView()
        setupBackNavigation()
        createNotificationChannel()
        MudaiPlayBillingManager.initialize(this) { eventJson ->
            webView.post {
                val safePayload = JSONObject.quote(eventJson)
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mudai-play-billing', { detail: JSON.parse($safePayload) }));",
                    null
                )
            }
        }
        MudaiAdMobManager.initialize(this) { shown, cap, isGuest ->
            val payload = JSONObject()
                .put("shown", shown)
                .put("cap", cap)
                .put("isGuest", isGuest)
                .toString()
            val safePayload = JSONObject.quote(payload)
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mudai-ad-cap-reached', { detail: JSON.parse($safePayload) }));",
                    null
                )
            }
        }

        val bundleUpdated = invalidateStaleWebViewCacheIfNeeded()

        if (savedInstanceState != null && !bundleUpdated) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(BuildConfig.MUDAI_APP_URL)
        }
    }

    /**
     * Detects when the packaged assets/www/index.html changes (even across same-versionCode
     * closed-testing reinstalls in Android Studio) and flushes WebView HTTP cache so the device
     * always boots the exact latest web bundle.
     */
    private fun invalidateStaleWebViewCacheIfNeeded(): Boolean {
        return try {
            val digestBytes = assets.open("www/index.html").use { stream ->
                val md = MessageDigest.getInstance("SHA-256")
                val buffer = ByteArray(4096)
                while (true) {
                    val read = stream.read(buffer)
                    if (read <= 0) break
                    md.update(buffer, 0, read)
                }
                md.digest()
            }
            val currentHash = digestBytes.joinToString("") { "%02x".format(it) }
            val prefs = getSharedPreferences(BUNDLE_CACHE_PREFS, MODE_PRIVATE)
            val previousHash = prefs.getString(KEY_LAST_INDEX_SHA256, null)
            if (previousHash != currentHash) {
                webView.clearCache(true)
                prefs.edit().putString(KEY_LAST_INDEX_SHA256, currentHash).apply()
                true
            } else {
                false
            }
        } catch (_: Throwable) {
            false
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        applyNativeMaxRefreshRate()
    }

    override fun onResume() {
        super.onResume()
        applyNativeMaxRefreshRate()
        applyReaderImmersiveState()
        webView.onResume()
        updateCacheMode()
        MudaiPlayBillingManager.refreshPurchases()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyNativeMaxRefreshRate()
            applyReaderImmersiveState()
        }
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        unregisterDisplayRefreshListener()
        MudaiAdMobManager.destroy()
        MudaiPlayBillingManager.destroy()
        authPopupDialog?.dismiss()
        authPopupDialog = null
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (::webView.isInitialized) {
            try {
                webView.stopLoading()
                webView.removeJavascriptInterface("MudaiNative")
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            } catch (_: Throwable) {
            }
        }
        super.onDestroy()
    }

    private fun registerDisplayRefreshListener() {
        if (displayListenerRegistered) return
        try {
            val dm = getSystemService(DISPLAY_SERVICE) as? DisplayManager ?: return
            dm.registerDisplayListener(highRefreshDisplayListener, null)
            displayListenerRegistered = true
        } catch (_: Throwable) {
        }
    }

    private fun unregisterDisplayRefreshListener() {
        if (!displayListenerRegistered) return
        try {
            val dm = getSystemService(DISPLAY_SERVICE) as? DisplayManager ?: return
            dm.unregisterDisplayListener(highRefreshDisplayListener)
        } catch (_: Throwable) {
        } finally {
            displayListenerRegistered = false
        }
    }

    /**
     * Unlocks the phone's highest supported display refresh rate (90Hz / 120Hz / 144Hz+)
     * at the display's active physical resolution and votes for high frame rate on Android 15/16 ARR
     * so GPU compositing, scrolling, and Liquid Glass animations stay locked to native max Hz.
     */
    private fun resolveActiveDisplay(): Display? {
        val direct = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display
        } else {
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay
        }
        if (direct != null) return direct
        val dm = getSystemService(DISPLAY_SERVICE) as? DisplayManager
        return dm?.getDisplay(Display.DEFAULT_DISPLAY)
    }

    private fun applyNativeMaxRefreshRate() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                window.frameRateBoostOnTouchEnabled = true
                window.decorView.requestedFrameRate = View.REQUESTED_FRAME_RATE_CATEGORY_HIGH
                if (::webView.isInitialized) {
                    webView.requestedFrameRate = View.REQUESTED_FRAME_RATE_CATEGORY_HIGH
                }
            }
            val activeDisplay = resolveActiveDisplay() ?: return
            val currentMode = activeDisplay.mode
            val sameResModes = activeDisplay.supportedModes.filter { mode ->
                mode.physicalWidth == currentMode.physicalWidth &&
                    mode.physicalHeight == currentMode.physicalHeight
            }
            val bestMode = (if (sameResModes.isNotEmpty()) sameResModes else activeDisplay.supportedModes.toList())
                .maxByOrNull { it.refreshRate } ?: return

            val lp = window.attributes
            if (lp.preferredDisplayModeId != bestMode.modeId ||
                lp.preferredRefreshRate != bestMode.refreshRate
            ) {
                lp.preferredDisplayModeId = bestMode.modeId
                lp.preferredRefreshRate = bestMode.refreshRate
                window.attributes = lp
            }
        } catch (_: Throwable) {
        }
    }

    private fun applyRootInsetsPadding() {
        if (!::rootContainer.isInitialized) return
        // WebView always spans full edge-to-edge behind translucent status & gesture bars;
        // only lift bottom when the soft keyboard (IME) is open outside the fullscreen reader.
        val imePad = if (isReaderActive) 0 else lastImeBottomPx
        rootContainer.setPadding(0, 0, 0, imePad)
    }

    private fun pushSafeInsetsToWebView() {
        if (!::webView.isInitialized) return
        val density = resources.displayMetrics.density.coerceAtLeast(1f)
        val topDp = (lastSystemBarTopPx / density).toInt()
        val bottomDp = (lastSystemBarBottomPx / density).toInt()
        val leftDp = (lastSystemBarLeftPx / density).toInt()
        val rightDp = (lastSystemBarRightPx / density).toInt()
        webView.post {
            webView.evaluateJavascript(
                "(function(){var s=document.documentElement.style;s.setProperty('--mudai-safe-top','${topDp}px');s.setProperty('--mudai-safe-bottom','${bottomDp}px');s.setProperty('--mudai-safe-left','${leftDp}px');s.setProperty('--mudai-safe-right','${rightDp}px');})();",
                null
            )
        }
    }

    private fun applyReaderImmersiveState() {
        try {
            applyRootInsetsPadding()
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (isReaderActive) {
                if (isReaderHudVisible) {
                    controller.show(WindowInsetsCompat.Type.systemBars())
                } else {
                    controller.hide(WindowInsetsCompat.Type.systemBars())
                }
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        } catch (_: Throwable) {
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    /**
     * Hardware volume-key page turning while inside the Reader.
     * Outside the Reader, volume keys control normal Android media volume.
     */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (isReaderActive && (event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || event.keyCode == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (event.action == KeyEvent.ACTION_DOWN) {
                val dir = if (event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) "next" else "prev"
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mudai-volume-key', { detail: '$dir' }));",
                    null
                )
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = false
        settings.layoutAlgorithm = WebSettings.LayoutAlgorithm.NORMAL
        settings.textZoom = 100
        settings.setNeedInitialFocus(false)
        webView.setInitialScale(0)
        settings.setSupportMultipleWindows(true)
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.offscreenPreRaster = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        val cleanUa = settings.userAgentString.replace("; wv", "")
        chromeUserAgent = cleanUa
        settings.userAgentString = cleanUa

        updateCacheMode()

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.addJavascriptInterface(MudaiNativeBridge(), "MudaiNative")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val uri = request?.url ?: return null
                if (!uri.host.equals(LOCAL_HOST, ignoreCase = true)) {
                    return null
                }

                val path = uri.path.orEmpty()

                if (path == "/api/health") {
                    val body = """{"ok":true,"mode":"android-standalone","version":"${BuildConfig.VERSION_NAME}"}"""
                    return jsonResponse(200, "OK", body)
                }

                if (path == "/api/native/fetch") {
                    return proxyNativeTextFetch(
                        rawUrl = uri.getQueryParameter("url").orEmpty(),
                        rawRef = uri.getQueryParameter("ref").orEmpty(),
                        rawAccept = uri.getQueryParameter("accept").orEmpty()
                    )
                }

                if (path == "/api/mangadex/image") {
                    return proxyMangaDexImage(uri.getQueryParameter("url").orEmpty())
                }

                if (path.startsWith("/api/mangadex/")) {
                    return proxyMangaDexApi(uri)
                }

                if (path == "/api/proxy/image") {
                    return proxyGenericImage(
                        uri.getQueryParameter("url").orEmpty(),
                        uri.getQueryParameter("ref").orEmpty()
                    )
                }

                return serveBundledAsset(path)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                val host = uri.host.orEmpty()

                if (scheme == "mailto" || scheme == "tel") {
                    openExternal(uri)
                    return true
                }

                val isInternalHost = isAllowedAuthOrAppHost(host)

                if (!isInternalHost && (scheme == "https" || scheme == "http")) {
                    openExternal(uri)
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript(
                    "document.documentElement.classList.add('mudai-android');",
                    null
                )
                pushSafeInsetsToWebView()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val density = resources.displayMetrics.density
                fun dp(value: Int): Int = (value * density).toInt()

                val popupWebView = WebView(this@MainActivity).apply {
                    setLayerType(View.LAYER_TYPE_HARDWARE, null)
                    setBackgroundColor(Color.BLACK)
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        0,
                        1f
                    )
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.javaScriptCanOpenWindowsAutomatically = true
                    settings.setSupportMultipleWindows(false)
                    settings.useWideViewPort = true
                    settings.loadWithOverviewMode = true
                    settings.allowFileAccess = false
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    settings.userAgentString = chromeUserAgent
                }
                CookieManager.getInstance().apply {
                    setAcceptCookie(true)
                    setAcceptThirdPartyCookies(popupWebView, true)
                }

                authPopupDialog?.dismiss()
                val dialog = Dialog(this@MainActivity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)

                val container = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    setBackgroundColor(Color.BLACK)
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                }

                val topBar = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setBackgroundColor("#0B0C10".toColorInt())
                    setPadding(dp(16), dp(10), dp(12), dp(10))
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                }

                val titleView = TextView(this@MainActivity).apply {
                    setText(R.string.auth_dialog_title)
                    setTextColor("#F4F4F5".toColorInt())
                    textSize = 15f
                    typeface = Typeface.DEFAULT_BOLD
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                }

                val closeBtn = TextView(this@MainActivity).apply {
                    setText(R.string.auth_dialog_close)
                    setTextColor("#E4E4E7".toColorInt())
                    textSize = 13f
                    typeface = Typeface.DEFAULT_BOLD
                    setPadding(dp(14), dp(8), dp(14), dp(8))
                    setOnClickListener { dialog.dismiss() }
                }

                topBar.addView(titleView)
                topBar.addView(closeBtn)

                val progressBar = ProgressBar(
                    this@MainActivity,
                    null,
                    android.R.attr.progressBarStyleHorizontal
                ).apply {
                    isIndeterminate = false
                    max = 100
                    progress = 15
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        dp(3)
                    )
                }

                container.addView(topBar)
                container.addView(progressBar)
                container.addView(popupWebView)

                dialog.setContentView(container)
                dialog.window?.apply {
                    setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                        @Suppress("DEPRECATION")
                        statusBarColor = "#0B0C10".toColorInt()
                        @Suppress("DEPRECATION")
                        navigationBarColor = Color.BLACK
                    }
                }
                dialog.setOnDismissListener {
                    popupWebView.stopLoading()
                    popupWebView.destroy()
                    if (authPopupDialog == dialog) {
                        authPopupDialog = null
                    }
                }
                authPopupDialog = dialog

                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(
                        popupView: WebView?,
                        request: WebResourceRequest?
                    ): WebResourceResponse? {
                        val uri = request?.url ?: return null
                        if (uri.host.equals(LOCAL_HOST, ignoreCase = true)) {
                            return serveBundledAsset(uri.path.orEmpty())
                        }
                        return null
                    }

                    override fun shouldOverrideUrlLoading(
                        popupView: WebView?,
                        request: WebResourceRequest?
                    ): Boolean {
                        val url = request?.url ?: return false
                        val host = url.host.orEmpty()
                        if (!isAllowedAuthOrAppHost(host) && (url.scheme == "https" || url.scheme == "http")) {
                            openExternal(url)
                            dialog.dismiss()
                            return true
                        }
                        return false
                    }

                    override fun onReceivedError(
                        popupView: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?
                    ) {
                        if (request?.isForMainFrame == true) {
                            val rawDesc = error?.description?.toString()?.ifBlank { "Unable to load sign-in page." }
                                ?: "Unable to load sign-in page."
                            val safeErrDesc = rawDesc.htmlEncode()
                            val fallbackHtml = """
                                <!doctype html><html><body style="margin:0;background:#000;color:#F4F4F5;font-family:-apple-system,Roboto,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;">
                                  <div style="max-width:340px;text-align:center;background:#111217;border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:20px;">
                                    <h2 style="margin:0 0 8px;font-size:16px;">Sign-In Page Unavailable</h2>
                                    <p style="margin:0;font-size:13px;color:#A1A1AA;line-height:1.5;">${safeErrDesc}</p>
                                  </div>
                                </body></html>
                            """.trimIndent()
                            popupView?.loadDataWithBaseURL(null, fallbackHtml, "text/html", "utf-8", null)
                        }
                    }
                }

                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onProgressChanged(view: WebView?, newProgress: Int) {
                        progressBar.progress = newProgress
                        progressBar.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
                    }

                    override fun onCloseWindow(window: WebView?) {
                        dialog.dismiss()
                    }
                }

                dialog.show()
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }

            override fun onCloseWindow(window: WebView?) {
                authPopupDialog?.dismiss()
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }
    }

    private fun jsonResponse(status: Int, reason: String, body: String): WebResourceResponse {
        val headers = mapOf(
            "Access-Control-Allow-Origin" to "*",
            "Cache-Control" to "no-cache"
        )
        return WebResourceResponse(
            "application/json",
            "utf-8",
            status,
            reason,
            headers,
            ByteArrayInputStream(body.toByteArray(Charsets.UTF_8))
        )
    }

    private fun isSafePublicHttpUrl(parsed: URL): Boolean {
        val proto = parsed.protocol.lowercase()
        val host = parsed.host.lowercase()
        if (proto != "https" && proto != "http") return false
        if (host.isBlank() ||
            host == "localhost" ||
            host == "127.0.0.1" ||
            host == "::1" ||
            host.endsWith(".local") ||
            host.endsWith(".internal")
        ) {
            return false
        }
        return true
    }

    /**
     * Opens an HttpURLConnection and manually follows cross-protocol redirects (HTTP <-> HTTPS),
     * attaching real device Chrome UA, optional Referer/Origin, and WebView CookieManager cookies.
     */
    private fun openFollowedConnection(
        rawUrl: String,
        referer: String,
        accept: String,
        isImage: Boolean,
        customUa: String = chromeUserAgent
    ): Pair<HttpURLConnection, String> {
        var currentUrl = rawUrl.trim()
        var redirects = 0
        while (true) {
            val parsed = URL(currentUrl)
            if (!isSafePublicHttpUrl(parsed)) {
                throw SecurityException("Blocked non-public URL")
            }
            val conn = (parsed.openConnection() as HttpURLConnection).apply {
                connectTimeout = 12000
                readTimeout = 20000
                instanceFollowRedirects = false
                requestMethod = "GET"
                setRequestProperty("User-Agent", customUa)
                setRequestProperty("Accept", accept)
                setRequestProperty("Accept-Language", "en-US,en;q=0.9")
                if (isImage) {
                    setRequestProperty("Sec-Fetch-Dest", "image")
                    setRequestProperty("Sec-Fetch-Mode", "no-cors")
                }
                if (referer.isNotBlank() && referer.length <= 360) {
                    try {
                        val refUrl = URL(referer)
                        if (isSafePublicHttpUrl(refUrl)) {
                            val origin = "${refUrl.protocol}://${refUrl.host}"
                            setRequestProperty("Referer", "$origin/")
                            if (!isImage) {
                                setRequestProperty("Origin", origin)
                            }
                        }
                    } catch (_: Exception) {
                        // Ignore malformed referer
                    }
                }
                val cookie = CookieManager.getInstance().getCookie(currentUrl)
                if (!cookie.isNullOrBlank()) {
                    setRequestProperty("Cookie", cookie)
                }
            }

            val code = conn.responseCode
            if (code in 301..303 || code == 307 || code == 308) {
                val location = conn.getHeaderField("Location").orEmpty().trim()
                conn.disconnect()
                if (location.isBlank() || redirects >= MAX_REDIRECTS) {
                    throw IllegalStateException("Too many redirects")
                }
                currentUrl = URL(parsed, location).toString()
                redirects++
                continue
            }
            return conn to currentUrl
        }
    }

    /**
     * Async on-device HTTP fetch endpoint for user-added external source repositories and feeds.
     */
    private fun proxyNativeTextFetch(rawUrl: String, rawRef: String, rawAccept: String): WebResourceResponse {
        if (rawUrl.isBlank() || rawUrl.length > 1400) {
            return WebResourceResponse("text/plain", "utf-8", 400, "Bad Request", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        var conn: HttpURLConnection? = null
        return try {
            val acceptHeader = rawAccept.ifBlank {
                "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7"
            }
            val (opened, finalUrl) = openFollowedConnection(
                rawUrl = rawUrl,
                referer = rawRef,
                accept = acceptHeader,
                isImage = false
            )
            conn = opened
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val bytes = if (stream != null) readBoundedBytes(stream, MAX_FETCH_BYTES) else ByteArray(0)
            val contentType = (conn.contentType ?: "text/plain").substringBefore(';').trim()
            val headers = mapOf(
                "Access-Control-Allow-Origin" to "*",
                "Access-Control-Expose-Headers" to "X-Final-Url",
                "X-Final-Url" to finalUrl,
                "Cache-Control" to "no-cache"
            )
            WebResourceResponse(
                contentType.ifBlank { "text/plain" },
                "utf-8",
                code,
                conn.responseMessage ?: if (code in 200..299) "OK" else "Error",
                headers,
                ByteArrayInputStream(bytes)
            )
        } catch (e: Exception) {
            WebResourceResponse(
                "text/plain",
                "utf-8",
                502,
                "Bad Gateway",
                mapOf("Access-Control-Allow-Origin" to "*"),
                ByteArrayInputStream((e.message ?: "Upstream network error").toByteArray(Charsets.UTF_8))
            )
        } finally {
            conn?.disconnect()
        }
    }

    /**
     * Direct on-device MangaDex REST API proxy (zero external server needed!).
     */
    private fun proxyMangaDexApi(uri: Uri): WebResourceResponse {
        val path = uri.path.orEmpty()
        val rawQuery = uri.encodedQuery?.let { if (it.isNotBlank()) "?$it" else "" } ?: ""

        val upstreamUrl = when {
            path == "/api/mangadex/tags" -> "$MANGADEX_API_BASE/manga/tag"
            path == "/api/mangadex/manga" -> "$MANGADEX_API_BASE/manga$rawQuery"
            path.startsWith("/api/mangadex/at-home/") -> {
                val chapterId = path.removePrefix("/api/mangadex/at-home/").trim('/')
                "$MANGADEX_API_BASE/at-home/server/$chapterId$rawQuery"
            }
            path.startsWith("/api/mangadex/manga/") -> {
                val suffix = path.removePrefix("/api/mangadex/manga/")
                "$MANGADEX_API_BASE/manga/$suffix$rawQuery"
            }
            else -> return jsonResponse(404, "Not Found", """{"error":"Unknown MangaDex route"}""")
        }

        var conn: HttpURLConnection? = null
        return try {
            val (opened, _) = openFollowedConnection(
                rawUrl = upstreamUrl,
                referer = "",
                accept = "application/json",
                isImage = false,
                customUa = "MudaiAndroid/${BuildConfig.VERSION_NAME}"
            )
            conn = opened
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val bytes = if (stream != null) readBoundedBytes(stream, MAX_FETCH_BYTES) else ByteArray(0)
            val headers = mapOf(
                "Access-Control-Allow-Origin" to "*",
                "Cache-Control" to "no-cache"
            )
            WebResourceResponse(
                "application/json",
                "utf-8",
                code,
                conn.responseMessage ?: "OK",
                headers,
                ByteArrayInputStream(bytes)
            )
        } catch (e: Exception) {
            jsonResponse(502, "Bad Gateway", JSONObject().put("error", e.message ?: "MangaDex unreachable").toString())
        } finally {
            conn?.disconnect()
        }
    }

    private fun serveBundledAsset(rawPath: String): WebResourceResponse {
        val cleaned = rawPath
            .trimStart('/')
            .removePrefix("www/")
            .substringBefore('?')
            .substringBefore('#')
        if (cleaned.contains("..")) {
            return WebResourceResponse(
                "text/plain",
                "utf-8",
                403,
                "Forbidden",
                mapOf("Access-Control-Allow-Origin" to "*"),
                ByteArrayInputStream("Forbidden".toByteArray())
            )
        }

        val targetPath = if (cleaned.isEmpty()) "index.html" else cleaned
        val assetStream = openAssetOrFallback(targetPath)
        if (assetStream != null) {
            val (resolvedPath, stream) = assetStream
            val mimeType = guessMimeType(resolvedPath)
            val encoding = if (mimeType.startsWith("text/") || mimeType == "application/javascript" || mimeType == "application/json" || mimeType == "image/svg+xml") {
                "utf-8"
            } else {
                null
            }
            val cacheControl = if (resolvedPath.startsWith("assets/")) {
                "public, max-age=31536000, immutable"
            } else {
                "no-store, no-cache, must-revalidate"
            }
            val headers = mapOf(
                "Access-Control-Allow-Origin" to "*",
                "Cache-Control" to cacheControl
            )
            return WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream)
        }

        if (targetPath == "index.html" || !targetPath.contains('.')) {
            val recoveryHtml = """
                <!doctype html>
                <html lang="en">
                <head>
                  <meta charset="utf-8" />
                  <meta name="viewport" content="width=device-width, initial-scale=1" />
                  <title>Mudai — Bundle Missing</title>
                  <style>
                    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#000;color:#F4F4F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:24px;box-sizing:border-box}
                    .card{max-width:380px;border-radius:24px;border:1px solid rgba(255,255,255,.14);background:rgba(24,24,27,.85);padding:24px;text-align:center}
                    h1{margin:0 0 8px;font-size:18px;letter-spacing:-.01em}
                    p{margin:0;font-size:13px;line-height:1.55;color:#A1A1AA}
                    code{color:#fff;background:rgba(255,255,255,.08);padding:2px 6px;border-radius:6px;font-size:12px}
                  </style>
                </head>
                <body>
                  <div class="card">
                    <h1>Mudai Web Bundle Missing</h1>
                    <p>Run <code>npm run build</code> in the project root, then rebuild the APK in Android Studio so <code>assets/www</code> is packaged into the app.</p>
                  </div>
                </body>
                </html>
            """.trimIndent()
            return WebResourceResponse(
                "text/html",
                "utf-8",
                200,
                "OK",
                mapOf("Access-Control-Allow-Origin" to "*"),
                ByteArrayInputStream(recoveryHtml.toByteArray(Charsets.UTF_8))
            )
        }

        return WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            mapOf("Access-Control-Allow-Origin" to "*"),
            ByteArrayInputStream("Asset not found".toByteArray())
        )
    }

    private fun openAssetOrFallback(relativePath: String): Pair<String, java.io.InputStream>? {
        val normalized = relativePath.trimStart('/')
        val candidates = mutableListOf<String>()
        if (normalized.isNotEmpty()) {
            candidates.add(normalized)
        }
        if (normalized.isEmpty() || !normalized.contains('.')) {
            candidates.add("index.html")
        }
        for (candidate in candidates.distinct()) {
            try {
                return candidate to assets.open("www/$candidate")
            } catch (_: Exception) {
                // Try next candidate
            }
        }
        return null
    }

    private fun proxyMangaDexImage(rawUrl: String): WebResourceResponse {
        if (rawUrl.isBlank() || rawUrl.length > 700) {
            return WebResourceResponse("text/plain", "utf-8", 400, "Bad Request", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        var conn: HttpURLConnection? = null
        return try {
            val parsed = URL(rawUrl)
            if (parsed.protocol.lowercase() != "https" || !MANGADEX_IMAGE_HOST_REGEX.matches(parsed.host)) {
                return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            val (opened, _) = openFollowedConnection(
                rawUrl = rawUrl,
                referer = "",
                accept = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
                isImage = true,
                customUa = "MudaiAndroid/${BuildConfig.VERSION_NAME}"
            )
            conn = opened
            val code = conn.responseCode
            if (code !in 200..299) {
                return WebResourceResponse("text/plain", "utf-8", code, "Upstream Error", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            val contentType = (conn.contentType ?: "image/jpeg").substringBefore(';').trim()
            if (!contentType.startsWith("image/")) {
                return WebResourceResponse("text/plain", "utf-8", 415, "Unsupported Media Type", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            val bytes = readBoundedBytes(conn.inputStream, MAX_IMAGE_BYTES)
            val headers = mapOf(
                "Access-Control-Allow-Origin" to "*",
                "Cache-Control" to "public, max-age=86400"
            )
            WebResourceResponse(contentType, null, 200, "OK", headers, ByteArrayInputStream(bytes))
        } catch (_: Exception) {
            WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        } finally {
            conn?.disconnect()
        }
    }

    private fun proxyGenericImage(rawUrl: String, rawRef: String): WebResourceResponse {
        if (rawUrl.isBlank() || rawUrl.length > 1000) {
            return WebResourceResponse("text/plain", "utf-8", 400, "Bad Request", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        var conn: HttpURLConnection? = null
        return try {
            val imgAccept = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
            val (opened, _) = openFollowedConnection(
                rawUrl = rawUrl,
                referer = rawRef,
                accept = imgAccept,
                isImage = true
            )
            conn = opened
            var code = conn.responseCode
            if (code == 401 || code == 403 || code == 404) {
                val altRef = if (rawRef.isNotBlank()) "" else {
                    try {
                        val u = URL(rawUrl)
                        "${u.protocol}://${u.host}/"
                    } catch (_: Exception) {
                        ""
                    }
                }
                if (altRef != rawRef) {
                    conn.disconnect()
                    val retry = openFollowedConnection(
                        rawUrl = rawUrl,
                        referer = altRef,
                        accept = imgAccept,
                        isImage = true
                    )
                    conn = retry.first
                    code = conn.responseCode
                }
            }
            if (code !in 200..299) {
                return WebResourceResponse("text/plain", "utf-8", code, "Upstream Error", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            val contentType = (conn.contentType ?: "image/jpeg").substringBefore(';').trim()
            val resolvedType = if (contentType.startsWith("image/")) contentType else "image/jpeg"
            val bytes = readBoundedBytes(conn.inputStream, MAX_IMAGE_BYTES)
            val headers = mapOf(
                "Access-Control-Allow-Origin" to "*",
                "Cache-Control" to "public, max-age=86400"
            )
            WebResourceResponse(resolvedType, null, 200, "OK", headers, ByteArrayInputStream(bytes))
        } catch (_: Exception) {
            WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        } finally {
            conn?.disconnect()
        }
    }

    private fun readBoundedBytes(stream: java.io.InputStream, maxBytes: Int): ByteArray {
        stream.use { input ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16384)
            var total = 0
            while (true) {
                val read = input.read(buf)
                if (read <= 0) break
                total += read
                if (total > maxBytes) {
                    throw IllegalStateException("Response exceeds size limit")
                }
                out.write(buf, 0, read)
            }
            return out.toByteArray()
        }
    }

    private fun guessMimeType(path: String): String {
        val ext = path.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "html", "htm" -> "text/html"
            "js", "mjs" -> "application/javascript"
            "css" -> "text/css"
            "json", "webmanifest" -> "application/json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "wasm" -> "application/wasm"
            else -> "application/octet-stream"
        }
    }

    /**
     * Layered Android Back navigation:
     * 1. Dismiss tap guide / sheets / drawers / modals
     * 2. Exit Reader back to series
     * 3. Double-tap back to exit app cleanly without accidental closes
     */
    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val closeOverlayJs = """
                        (function() {
                          var guide = document.querySelector('[role="dialog"][aria-label="Reader controls guide"]');
                          if (guide) { guide.click(); return 'handled'; }
                          var selectors = [
                            '[aria-label="Close chapter drawer"]',
                            '[aria-label="Close reader settings"]',
                            '[aria-label="Close chapters"]',
                            '[aria-label="Close settings"]',
                            '[aria-label="Close series details"]',
                            '[aria-label="Close modal"]',
                            '[aria-label="Close"]',
                            '[aria-label="Exit reader"]',
                            '[aria-label="Close reader"]'
                          ];
                          for (var i = 0; i < selectors.length; i++) {
                            var btn = document.querySelector(selectors[i]);
                            if (btn) {
                              btn.click();
                              return 'handled';
                            }
                          }
                          return 'none';
                        })();
                    """.trimIndent()
                    webView.evaluateJavascript(closeOverlayJs) { result ->
                        if (result == "\"handled\"") {
                            return@evaluateJavascript
                        }
                        if (webView.canGoBack()) {
                            webView.goBack()
                            return@evaluateJavascript
                        }
                        val now = System.currentTimeMillis()
                        if (now - lastBackPressAt < 2000L) {
                            finish()
                        } else {
                            lastBackPressAt = now
                            Toast.makeText(
                                this@MainActivity,
                                "Press back again to exit Mudai",
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                    }
                }
            }
        )
    }

    private fun updateCacheMode() {
        webView.settings.cacheMode = if (isOnline()) {
            WebSettings.LOAD_DEFAULT
        } else {
            WebSettings.LOAD_CACHE_ELSE_NETWORK
        }
    }

    private fun isOnline(): Boolean {
        val cm = getSystemService(CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            // No handler installed
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                NOTIFICATION_CHANNEL_ID,
                "Chapter Releases",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Alerts when followed manga and manhwa release new chapters."
            }
            val manager = getSystemService(NOTIFICATION_SERVICE) as? NotificationManager
            manager?.createNotificationChannel(channel)
        }
    }

    private fun currentNotificationStatus(): String {
        val enabledInOs = NotificationManagerCompat.from(this).areNotificationsEnabled()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val perm = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            return when {
                perm == PackageManager.PERMISSION_GRANTED && enabledInOs -> "granted"
                perm == PackageManager.PERMISSION_GRANTED && !enabledInOs -> "denied"
                else -> "default"
            }
        }
        return if (enabledInOs) "granted" else "denied"
    }

    private fun openAppNotificationSettings() {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", packageName, null)
                }
            }
            startActivity(intent)
        } catch (_: Exception) {
            // Fallback ignored
        }
    }

    private fun isAllowedAuthOrAppHost(rawHost: String): Boolean {
        val host = rawHost.lowercase()
        return host.equals(LOCAL_HOST, ignoreCase = true) ||
            host == appHost.lowercase() ||
            host == "google.com" ||
            host.endsWith(".google.com") ||
            host == "googleapis.com" ||
            host.endsWith(".googleapis.com") ||
            host == "gstatic.com" ||
            host.endsWith(".gstatic.com") ||
            host == "accounts.youtube.com" ||
            host.endsWith(".firebaseapp.com") ||
            host.endsWith(".web.app")
    }

    @Suppress("DEPRECATION")
    private fun getAppSigningSha1(): String {
        return try {
            val certs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val info = packageManager.getPackageInfo(
                    packageName,
                    PackageManager.GET_SIGNING_CERTIFICATES
                )
                val signingInfo = info.signingInfo
                if (signingInfo != null) {
                    if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners
                    else signingInfo.signingCertificateHistory
                } else {
                    null
                }
            } else {
                val info = packageManager.getPackageInfo(
                    packageName,
                    PackageManager.GET_SIGNATURES
                )
                info.signatures
            }
            val firstCert = certs?.firstOrNull()?.toByteArray() ?: return ""
            val digest = MessageDigest.getInstance("SHA-1").digest(firstCert)
            digest.joinToString(":") { byte -> "%02X".format(byte) }
        } catch (_: Exception) {
            ""
        }
    }

    private fun dispatchNativeGoogleAuth(payload: JSONObject) {
        webView.post {
            val safePayload = JSONObject.quote(payload.toString())
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('mudai-native-google-auth', { detail: JSON.parse($safePayload) }));",
                null
            )
        }
    }

    private fun launchNativeGoogleSignIn(serverClientId: String) {
        val trimmedClientId = serverClientId.trim()
        if (trimmedClientId.isEmpty()) {
            dispatchNativeGoogleAuth(
                JSONObject()
                    .put("ok", false)
                    .put("code", "missing_client_id")
                    .put("message", "Google OAuth Web Client ID is missing.")
            )
            return
        }

        lifecycleScope.launch {
            try {
                val credentialManager = CredentialManager.create(this@MainActivity)
                val googleOption = GetSignInWithGoogleOption.Builder(trimmedClientId).build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build()
                val result = credentialManager.getCredential(
                    context = this@MainActivity,
                    request = request
                )
                val credential = result.credential
                if (credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                    dispatchNativeGoogleAuth(
                        JSONObject()
                            .put("ok", true)
                            .put("idToken", googleCred.idToken)
                    )
                } else {
                    dispatchNativeGoogleAuth(
                        JSONObject()
                            .put("ok", false)
                            .put("code", "unexpected_credential")
                            .put("message", "Received an unsupported Google credential.")
                    )
                }
            } catch (e: GetCredentialCancellationException) {
                val rawCancel = e.errorMessage?.toString().orEmpty()
                Log.w("MudaiAuth", "GetCredentialCancellationException: $rawCancel", e)
                val lowerCancel = rawCancel.lowercase()
                val isHiddenConfigRejection =
                    lowerCancel.contains("developer") ||
                        lowerCancel.contains("28444") ||
                        lowerCancel.contains("28436") ||
                        lowerCancel.contains("16:") ||
                        lowerCancel.contains("reauth") ||
                        lowerCancel.contains("blocked") ||
                        lowerCancel.contains("sha") ||
                        lowerCancel.contains("signature") ||
                        lowerCancel.contains("configuration") ||
                        lowerCancel.contains("caller") ||
                        lowerCancel.contains("client")
                if (isHiddenConfigRejection) {
                    dispatchNativeGoogleAuth(
                        JSONObject()
                            .put("ok", false)
                            .put("code", "android_sha1_required")
                            .put("packageName", packageName)
                            .put("sha1", getAppSigningSha1())
                            .put(
                                "message",
                                rawCancel.ifBlank {
                                    "Add this Android package name and SHA-1 fingerprint in Firebase Console."
                                }
                            )
                    )
                } else {
                    dispatchNativeGoogleAuth(
                        JSONObject()
                            .put("ok", false)
                            .put("cancelled", true)
                            .put("code", "cancelled")
                            .put("packageName", packageName)
                            .put("sha1", getAppSigningSha1())
                            .put(
                                "message",
                                "Google Sign-In was cancelled. If you didn't cancel, make sure this APK's SHA-1 fingerprint is added in Firebase Console."
                            )
                    )
                }
            } catch (e: NoCredentialException) {
                Log.w("MudaiAuth", "NoCredentialException during Google Sign-In", e)
                dispatchNativeGoogleAuth(
                    JSONObject()
                        .put("ok", false)
                        .put("code", "android_sha1_required")
                        .put("packageName", packageName)
                        .put("sha1", getAppSigningSha1())
                        .put(
                            "message",
                            e.errorMessage?.toString()
                                ?: "Register this Android app package and SHA-1 fingerprint in Firebase Console."
                        )
                )
            } catch (e: GetCredentialProviderConfigurationException) {
                Log.e("MudaiAuth", "Credential provider missing/outdated", e)
                dispatchNativeGoogleAuth(
                    JSONObject()
                        .put("ok", false)
                        .put("code", "provider_unavailable")
                        .put("packageName", packageName)
                        .put("sha1", getAppSigningSha1())
                        .put(
                            "message",
                            "Update Google Play Services on this device or emulator, then retry Google Sign-In."
                        )
                )
            } catch (e: GetCredentialUnsupportedException) {
                Log.e("MudaiAuth", "Credential Manager unsupported", e)
                dispatchNativeGoogleAuth(
                    JSONObject()
                        .put("ok", false)
                        .put("code", "provider_unavailable")
                        .put("packageName", packageName)
                        .put("sha1", getAppSigningSha1())
                        .put(
                            "message",
                            "This device does not have Google Play Services Credential Manager enabled. Use Email & Password below."
                        )
                )
            } catch (e: GetCredentialException) {
                val errMsg = e.errorMessage?.toString() ?: e.message ?: "Google Sign-In failed."
                Log.e("MudaiAuth", "GetCredentialException (${e.javaClass.simpleName}): $errMsg", e)
                val lower = errMsg.lowercase()
                val isConfigError =
                    lower.contains("developer") ||
                        lower.contains("28444") ||
                        lower.contains("28436") ||
                        lower.contains("10:") ||
                        lower.contains("16:") ||
                        lower.contains("reauth") ||
                        lower.contains("cannot find") ||
                        lower.contains("not found") ||
                        lower.contains("no credentials") ||
                        lower.contains("unregistered") ||
                        lower.contains("signature") ||
                        lower.contains("configuration") ||
                        lower.contains("caller") ||
                        lower.contains("sha") ||
                        lower.contains("client") ||
                        lower.contains("failed to fetch")
                dispatchNativeGoogleAuth(
                    JSONObject()
                        .put("ok", false)
                        .put("code", if (isConfigError) "android_sha1_required" else "credential_error")
                        .put("packageName", packageName)
                        .put("sha1", getAppSigningSha1())
                        .put("message", errMsg)
                )
            } catch (e: Exception) {
                Log.e("MudaiAuth", "Unexpected error during Google Sign-In", e)
                dispatchNativeGoogleAuth(
                    JSONObject()
                        .put("ok", false)
                        .put("code", "native_error")
                        .put("packageName", packageName)
                        .put("sha1", getAppSigningSha1())
                        .put("message", e.message ?: "Unable to start Google Sign-In.")
                )
            }
        }
    }

    private fun checkPlayStoreUpdates() {
        MudaiOtaUpdater.checkForOnlineUpdates(
            context = this,
            forcePrompt = true
        )
    }

    @Suppress("unused")
    inner class MudaiNativeBridge {
        @JavascriptInterface
        fun signInWithGoogle(serverClientId: String) {
            runOnUiThread {
                launchNativeGoogleSignIn(serverClientId)
            }
        }

        @JavascriptInterface
        fun getAndroidPackageInfoJson(): String {
            return JSONObject()
                .put("packageName", packageName)
                .put("sha1", getAppSigningSha1())
                .toString()
        }
        @JavascriptInterface
        fun setReaderActive(active: Boolean) {
            runOnUiThread {
                isReaderActive = active
                isReaderHudVisible = false
                if (active) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
                applyReaderImmersiveState()
            }
        }

        @JavascriptInterface
        fun setReaderHudVisible(visible: Boolean) {
            runOnUiThread {
                isReaderHudVisible = visible
                applyReaderImmersiveState()
            }
        }

        @JavascriptInterface
        fun clearCacheAndReload() {
            runOnUiThread {
                webView.clearCache(true)
                webView.loadUrl(BuildConfig.MUDAI_APP_URL)
            }
        }

        @JavascriptInterface
        fun checkForUpdates() {
            runOnUiThread {
                checkPlayStoreUpdates()
            }
        }

        @JavascriptInterface
        fun openPlayStoreUpdates() {
            runOnUiThread {
                checkPlayStoreUpdates()
            }
        }

        @JavascriptInterface
        fun getNativeVersion(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun getDisplayRefreshRate(): Float = resolveActiveDisplay()?.refreshRate ?: 60f

        @JavascriptInterface
        fun fetchUrl(rawUrl: String): String {
            var conn: HttpURLConnection? = null
            return try {
                val (opened, _) = openFollowedConnection(
                    rawUrl = rawUrl,
                    referer = "",
                    accept = "application/json, text/plain, */*",
                    isImage = false
                )
                conn = opened
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val bytes = if (stream != null) readBoundedBytes(stream, MAX_FETCH_BYTES) else ByteArray(0)
                val body = String(bytes, Charsets.UTF_8)
                JSONObject()
                    .put("ok", code in 200..299)
                    .put("status", code)
                    .put("body", body)
                    .toString()
            } catch (e: Exception) {
                JSONObject()
                    .put("ok", false)
                    .put("status", 502)
                    .put("error", e.message ?: "Network error")
                    .toString()
            } finally {
                conn?.disconnect()
            }
        }

        // Native Google Play Billing (Play Store & Google Pay checkout)
        @JavascriptInterface
        fun isPlayBillingAvailable(): Boolean = MudaiPlayBillingManager.isAvailable()

        @JavascriptInterface
        fun getPlayBillingStateJson(): String = MudaiPlayBillingManager.getStateJson()

        @JavascriptInterface
        fun launchPlayBillingPurchase(productId: String) {
            runOnUiThread {
                MudaiPlayBillingManager.launchPurchase(this@MainActivity, productId)
            }
        }

        @JavascriptInterface
        fun restorePlayBillingPurchases() {
            runOnUiThread {
                MudaiPlayBillingManager.restorePurchases()
            }
        }

        // Google AdMob bridge (enforces 0/day VIP, 3/day signed-in, 10/day guest caps)
        @JavascriptInterface
        fun setAdFreeStatus(adFree: Boolean) {
            MudaiAdMobManager.setAdFree(adFree)
        }

        @JavascriptInterface
        fun setAdPolicy(adFree: Boolean, isGuest: Boolean) {
            MudaiAdMobManager.setAdPolicy(adFree = adFree, isGuest = isGuest)
        }

        @JavascriptInterface
        fun onChapterCompleted() {
            runOnUiThread {
                MudaiAdMobManager.onChapterCompleted(this@MainActivity)
            }
        }

        // Native Android Notifications (no browser Notification API needed)
        @JavascriptInterface
        fun getNotificationPermission(): String = currentNotificationStatus()

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread {
                val current = currentNotificationStatus()
                if (current == "granted") {
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('mudai-notification-permission', { detail: { status: 'granted' } }));",
                        null
                    )
                    return@runOnUiThread
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    val perm = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.POST_NOTIFICATIONS
                    )
                    if (perm != PackageManager.PERMISSION_GRANTED) {
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        return@runOnUiThread
                    }
                }
                // If user disabled notifications at the OS level, open Mudai's Android notification settings
                openAppNotificationSettings()
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mudai-notification-permission', { detail: { status: '${currentNotificationStatus()}' } }));",
                    null
                )
            }
        }

        @JavascriptInterface
        fun openNotificationSettings() {
            runOnUiThread { openAppNotificationSettings() }
        }

        @JavascriptInterface
        fun showNativeNotification(title: String, body: String, tag: String): Boolean {
            if (currentNotificationStatus() != "granted") return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                return false
            }
            return try {
                val launchIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                val pendingIntent = PendingIntent.getActivity(this@MainActivity, 0, launchIntent, pendingFlags)
                val notification = NotificationCompat.Builder(this@MainActivity, NOTIFICATION_CHANNEL_ID)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title.ifBlank { "Mudai" })
                    .setContentText(body)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent)
                    .build()
                val notifId = if (tag.isNotBlank()) tag.hashCode() else (System.currentTimeMillis() % Int.MAX_VALUE).toInt()
                NotificationManagerCompat.from(this@MainActivity).notify(notifId, notification)
                true
            } catch (_: SecurityException) {
                false
            } catch (_: Exception) {
                false
            }
        }
    }
}
