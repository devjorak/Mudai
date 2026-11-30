package com.devjorak.mudai

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val appHost: String by lazy { Uri.parse(BuildConfig.MUDAI_APP_URL).host.orEmpty() }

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

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Pure OLED dark system bars
        WindowCompat.setDecorFitsSystemWindows(window, true)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        // Standalone local asset server: maps https://appassets.androidplatform.net/* -> assets/www/*
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", StandaloneWwwPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            overScrollMode = WebView.OVER_SCROLL_NEVER
        }
        setContentView(webView)

        configureWebView()
        setupBackNavigation()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(BuildConfig.MUDAI_APP_URL)
        }

        // Optional online push update check (only runs when OTA_MANIFEST_URL is configured)
        checkOtaUpdates(forcePrompt = false)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        updateCacheMode()
        checkOtaUpdates(forcePrompt = false)
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.userAgentString = "${settings.userAgentString} MudaiAndroid/${BuildConfig.VERSION_NAME}"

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
                return assetLoader.shouldInterceptRequest(uri)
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

                val isInternalHost =
                    host == appHost ||
                        host == "appassets.androidplatform.net" ||
                        host.endsWith(".firebaseapp.com") ||
                        host.endsWith(".google.com") ||
                        host.endsWith(".gstatic.com") ||
                        host.endsWith("appleid.apple.com")

                if (!isInternalHost && (scheme == "https" || scheme == "http")) {
                    openExternal(uri)
                    return true
                }
                return false
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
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
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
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
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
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

    private fun checkOtaUpdates(forcePrompt: Boolean) {
        if (BuildConfig.OTA_MANIFEST_URL.isBlank()) return
        MudaiOtaUpdater.checkForOnlineUpdates(
            context = this,
            forcePrompt = forcePrompt
        ) {
            webView.clearCache(true)
            webView.loadUrl(BuildConfig.MUDAI_APP_URL)
        }
    }

    /**
     * Serves bundled standalone files from android/app/src/main/assets/www/
     * with accurate MIME types and SPA fallback so Mudai runs 100% self-contained.
     */
    private class StandaloneWwwPathHandler(private val context: Context) : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse? {
            val cleanPath = path.trimStart('/').substringBefore('?').substringBefore('#')
            val targetPath = if (cleanPath.isEmpty()) "index.html" else cleanPath

            // Block path traversal
            if (targetPath.contains("..")) return null

            val assetPath = "www/$targetPath"
            return try {
                val stream = context.assets.open(assetPath)
                WebResourceResponse(guessMimeType(targetPath), "UTF-8", stream)
            } catch (_: Exception) {
                // SPA fallback for client routes without file extensions
                if (!targetPath.contains('.')) {
                    try {
                        val fallback = context.assets.open("www/index.html")
                        return WebResourceResponse("text/html", "UTF-8", fallback)
                    } catch (_: Exception) {
                        // Fall through to 404
                    }
                }
                WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
        }

        private fun guessMimeType(path: String): String {
            return when (path.substringAfterLast('.', "").lowercase()) {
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
                "woff" -> "font/woff"
                "woff2" -> "font/woff2"
                "ttf" -> "font/ttf"
                else -> "application/octet-stream"
            }
        }
    }

    private fun isBlockedHost(url: URL): Boolean {
        val host = url.host.lowercase()
        if (host.isEmpty() || host == "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
            return true
        }
        return try {
            val addresses = InetAddress.getAllByName(host)
            addresses.any { addr ->
                addr.isAnyLocalAddress ||
                    addr.isLoopbackAddress ||
                    addr.isLinkLocalAddress ||
                    addr.isSiteLocalAddress ||
                    addr.isMulticastAddress
            }
        } catch (_: Exception) {
            true
        }
    }

    inner class MudaiNativeBridge {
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
                checkOtaUpdates(forcePrompt = true)
            }
        }

        @JavascriptInterface
        fun getNativeVersion(): String = BuildConfig.VERSION_NAME

        /**
         * Native HTTPS GET bridge for standalone extension repositories & JSON catalogs.
         * Follows up to 5 HTTPS redirects safely, blocks private IPs, and avoids browser CORS limits.
         */
        @JavascriptInterface
        fun fetchUrl(rawUrl: String): String {
            val payload = JSONObject()
            try {
                var currentUrl = rawUrl.trim()
                if (currentUrl.length > 600) {
                    return payload.put("ok", false).put("status", 400).put("error", "URL too long.").toString()
                }

                for (hop in 0..5) {
                    val url = URL(currentUrl)
                    if (!url.protocol.equals("https", ignoreCase = true)) {
                        return payload.put("ok", false).put("status", 400).put("error", "Only HTTPS URLs are allowed.").toString()
                    }
                    if (isBlockedHost(url)) {
                        return payload.put("ok", false).put("status", 403).put("error", "Private or local hostnames are blocked.").toString()
                    }

                    val conn = (url.openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 10000
                        readTimeout = 10000
                        requestMethod = "GET"
                        setRequestProperty("User-Agent", "MudaiReader/${BuildConfig.VERSION_NAME}")
                        setRequestProperty("Accept", "application/json, text/plain, */*")
                    }

                    val status = conn.responseCode
                    if (status in 300..399) {
                        val location = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (location.isNullOrBlank()) {
                            return payload.put("ok", false).put("status", status).put("error", "Empty redirect response.").toString()
                        }
                        currentUrl = URL(url, location).toString()
                        continue
                    }

                    val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                    val out = ByteArrayOutputStream()
                    if (stream != null) {
                        val buf = ByteArray(8192)
                        var total = 0
                        val maxBytes = 6 * 1024 * 1024
                        stream.use { input ->
                            while (true) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                total += read
                                if (total > maxBytes) {
                                    conn.disconnect()
                                    return payload.put("ok", false).put("status", 413).put("error", "Response exceeds 6MB limit.").toString()
                                }
                                out.write(buf, 0, read)
                            }
                        }
                    }
                    conn.disconnect()

                    val body = out.toString("UTF-8")
                    payload.put("ok", status in 200..299)
                    payload.put("status", status)
                    payload.put("body", body)
                    if (status !in 200..299) {
                        payload.put("error", "Remote server returned HTTP $status.")
                    }
                    return payload.toString()
                }

                return payload.put("ok", false).put("status", 400).put("error", "Too many redirects.").toString()
            } catch (e: Exception) {
                return payload
                    .put("ok", false)
                    .put("status", 0)
                    .put("error", e.message ?: "Network error while fetching URL.")
                    .toString()
            }
        }

        @JavascriptInterface
        fun showUnityInterstitial() {
            runOnUiThread {
                // Unity Ads Interstitial Hook:
                // After adding com.unity3d.ads:unity-ads to app/build.gradle.kts and initializing
                // UnityAds in onCreate(), show your interstitial here:
                // UnityAds.show(this@MainActivity, "Interstitial_Android")
            }
        }
    }
}
