package com.remoteqth.wifilt

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The pages, one WebView per tab, stacked: a covered tab stays laid out and
 * visible as far as its page knows, because that page may be the modem.
 */
class MainActivity : Activity() {
    private lateinit var stack: FrameLayout
    private lateinit var bar: LinearLayout
    private lateinit var barScroll: View
    private lateinit var message: TextView
    private val tabs = mutableListOf<LiveWebView>()
    private var serviceEnds = false
    private val inbox = Messenger(Handler(Looper.getMainLooper()) { m ->
        when (m.what) {
            ServerService.MSG_STATE -> show(m.data.getString("text").orEmpty())
            ServerService.MSG_QUIT -> { serviceEnds = true; finishAndRemoveTask() }
        }
        true
    })

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        buildViews()
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        ServerService.start(this)
        bindService(Intent(this, ServerService::class.java), connection, Context.BIND_AUTO_CREATE)
    }

    private fun buildViews() {
        stack = FrameLayout(this)
        bar = LinearLayout(this)
        barScroll = HorizontalScrollView(this).apply { addView(bar); visibility = View.GONE }
        message = TextView(this).apply {
            setTextColor(Color.WHITE); gravity = Gravity.CENTER
            setPadding(48, 48, 48, 48)
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(barScroll, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(stack, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        stack.addView(message, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        if (Build.VERSION.SDK_INT >= 30) root.setOnApplyWindowInsetsListener { v, insets ->
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or
                                     WindowInsets.Type.displayCutout())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsets.CONSUMED
        }
        setContentView(root)
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            val hello = Message.obtain(null, ServerService.MSG_HELLO)
            hello.replyTo = inbox
            runCatching { Messenger(binder).send(hello) }
        }
        // The server's process died; START_NOT_STICKY, so bring it back.
        override fun onServiceDisconnected(name: ComponentName) {
            if (!isFinishing && !serviceEnds) runCatching { ServerService.start(this@MainActivity) }
        }
    }

    private fun show(state: String) {
        when {
            state == "starting" -> if (tabs.isEmpty()) say("Starting…")
            // After a restart the pages find the server again by themselves.
            state.startsWith("ready ") -> signIn(state.substring(6)) {
                if (tabs.isEmpty()) newTab().loadUrl("${Server.ORIGIN}/setup")
            }
            state.startsWith("failed ") -> say("WIFILT could not start:\n\n${state.substring(7)}")
        }
    }

    // A new server process (the service's, not a mere restart) has a new token,
    // and the open pages go on with it. Session cookie: gone with the app.
    private fun signIn(token: String, then: () -> Unit) =
        CookieManager.getInstance().setCookie(Server.ORIGIN,
            "wifilt_token=$token; Path=/; HttpOnly; SameSite=Strict") { then() }

    private fun say(text: String) { message.text = text; message.bringToFront() }

    @SuppressLint("SetJavaScriptEnabled")
    private fun newTab(): LiveWebView {
        val web = LiveWebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            builtInZoomControls = true
            displayZoomControls = false
        }
        // The page has to keep running however little of it is on the screen.
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        web.webViewClient = pages
        web.webChromeClient = chrome
        web.setBackgroundColor(getColor(R.color.bg))
        tabs += web
        stack.addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        select(web)
        return web
    }

    private fun current() = stack.getChildAt(stack.childCount - 1) as? LiveWebView

    private fun select(web: WebView) {
        web.bringToFront()
        web.requestFocus()
        drawBar()
    }

    private fun close(web: WebView) {
        tabs.remove(web)
        stack.removeView(web)
        web.destroy()
        tabs.lastOrNull()?.let { select(it) }
    }

    private fun drawBar() {
        barScroll.visibility = if (tabs.size > 1) View.VISIBLE else View.GONE
        bar.removeAllViews()
        val pad = (10 * resources.displayMetrics.density).toInt()
        for (web in tabs) bar.addView(TextView(this).apply {
            val on = web === current()
            text = tabName(web) + if (on && tabs.size > 1) "  ✕" else ""
            setTextColor(if (on) 0xFF7CFFB2.toInt() else 0xFF8BA59D.toInt())
            setPadding(pad + pad / 2, pad, pad + pad / 2, pad)
            setOnClickListener { if (on) close(web) else select(web) }
        })
    }

    private fun tabName(web: WebView): String =
        Uri.parse(web.url ?: "").path.orEmpty().trim('/').removeSuffix(".html").uppercase().ifEmpty { "…" }

    private fun isOwn(uri: Uri) = uri.toString().startsWith(Server.ORIGIN + "/")

    private val pages = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false
            val fresh = view.url == null || view.url == "about:blank"
            if (isOwn(request.url)) {
                // A second "open QRPlog" shows the one already open.
                val open = tabs.firstOrNull { it !== view && Uri.parse(it.url ?: "").path == request.url.path }
                if (!fresh || open == null) return false
                view.post { close(view); select(open) }
                return true
            }
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
            if (fresh && tabs.size > 1) view.post { close(view) }
            return true
        }
        override fun onPageFinished(view: WebView, url: String) = drawBar()
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.e(Server.TAG, "page process gone, crashed=${detail.didCrash()}")
            // All tabs share it. The server's dead-man has un-keyed the radio.
            tabs.toList().forEach { stack.removeView(it); it.destroy() }
            tabs.clear()
            newTab().loadUrl("${Server.ORIGIN}/setup")
            return true
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: Message): Boolean {
            (result.obj as WebView.WebViewTransport).webView = newTab()
            result.sendToTarget()
            return true
        }
        override fun onCloseWindow(window: WebView) = close(window)
        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            Log.d(Server.TAG, "js ${m.sourceId().substringAfterLast('/')}:${m.lineNumber()} ${m.message()}")
            return true
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val web = current()
        when {
            web?.canGoBack() == true -> web.goBack()
            web != null && tabs.size > 1 -> close(web)
            else -> moveTaskToBack(true)    // leaving is the notification's button
        }
    }

    override fun onDestroy() {
        if (isFinishing && !serviceEnds) runCatching {
            startService(Intent(this, ServerService::class.java).setAction(ServerService.ACTION_STOP))
        }
        runCatching { unbindService(connection) }
        tabs.forEach { it.destroy() }
        super.onDestroy()
    }
}

/**
 * A WebView that never learns that its window went away. Pages stop a running
 * transmission when they are hidden, and the browser engine slows their timers
 * down; here the foreground service keeps the whole app alive instead.
 */
class LiveWebView(context: Context) : WebView(context) {
    override fun onWindowVisibilityChanged(visibility: Int) = super.onWindowVisibilityChanged(View.VISIBLE)
    // Attached under the lock screen it asks for the state itself, instead.
    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        super.onWindowVisibilityChanged(View.VISIBLE)
    }
}
