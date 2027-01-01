package com.remoteqth.wifilt

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Color
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.SystemClock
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
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.window.OnBackInvokedDispatcher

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
    private lateinit var files: PageFiles
    private lateinit var updater: Updater
    private var service: Messenger? = null
    private val prefs by lazy { getSharedPreferences("app", MODE_PRIVATE) }
    private val main = Handler(Looper.getMainLooper())
    private var serviceEnds = false
    private var openedAt = 0L
    private var transmitting = false
    private var pagesDied = 0L
    private val inbox = Messenger(Handler(Looper.getMainLooper()) { m ->
        when (m.what) {
            ServerService.MSG_STATE -> show(m.data.getString("text").orEmpty())
            ServerService.MSG_RADIO -> m.data.getString("text").orEmpty().let {
                transmitting = it.startsWith("1")
                updater.transmitting = transmitting
                updater.linked = it.endsWith("1")
                // Without a radio there is nothing to keep an eye on.
                if (it.endsWith("1")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
            ServerService.MSG_GONE -> updater.serverGone()
            // Busy loading a page, this may be read seconds late: opened again since,
            // it stays, and hello() has the service start anew.
            ServerService.MSG_QUIT ->
                if (openedAt > m.data.getLong("at")) hello()
                else { serviceEnds = true; finishAndRemoveTask() }
        }
        true
    })

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        newest = this
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        files = PageFiles(this)
        files.backupNow = ::backUpLog
        updater = Updater(this, ::showUpdate, ::hello)
        updater.ending = {
            startService(Intent(this, ServerService::class.java).setAction(ServerService.ACTION_INSTALL))
        }
        files.updates = { if (it) updater.show() else showUpdate() }
        buildViews()
        // The waterfalls draw on every frame: at 120 Hz twice the work, nothing more to see.
        window.attributes = window.attributes.apply { preferredRefreshRate = 60f }
        catchBack()
        addShortcut()
        checkWebView()
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        ServerService.start(this)
        bindService(Intent(this, ServerService::class.java), connection, Context.BIND_AUTO_CREATE)
        main.postDelayed(hourly, 60_000)
        main.postDelayed(updates, if (BuildConfig.DEBUG) 3_000 else 30_000)
        getSystemService(NotificationManager::class.java).cancel(2)
        updater.started()
        if (intent.action == ACTION_BACKUP) files.chooseFolder()
    }

    override fun onResume() {
        super.onResume()
        updater.resumed()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openedAt = SystemClock.uptimeMillis()
        // The same the other way round: closing already when the opening gets here.
        if (isFinishing) {
            startActivity(Intent(this, MainActivity::class.java).setAction(intent.action)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        }
        if (intent.action == ACTION_BACKUP) files.chooseFolder()
    }

    private val hourly = object : Runnable {
        override fun run() {
            backUpLog()
            main.postDelayed(this, 10 * 60_000)     // PageFiles knows when it is due
        }
    }

    private val updates = object : Runnable {
        override fun run() {
            updater.tick()
            main.postDelayed(this, 10 * 60_000)
        }
    }

    /** The topbar of every page: data/fw-version.js listens. */
    private fun showUpdate() {
        val (version, note) = updater.badge() ?: Pair("", "")
        val script = "window.wifiltUpdate={version:'$version',note:'$note'};" +
            "window.dispatchEvent(new Event('wifilt-update'))"
        tabs.forEach { if (isOwn(Uri.parse(it.url ?: ""))) it.evaluateJavascript(script, null) }
    }

    fun updateFailed(why: String) = updater.failed(why)

    // Reading a large log takes the page a moment, so never while it transmits,
    // and rather in a page that is no modem.
    private fun backUpLog() {
        if (transmitting) return
        val quiet = setOf("/log", "/setup", "/datasync", "/dxc.html")
        (tabs.firstOrNull { path(it) in quiet } ?: current())?.let { if (isOwn(Uri.parse(it.url ?: ""))) files.backup(it) }
    }

    // Long press on the icon: the only way back to a folder once refused.
    private fun addShortcut() = runCatching {
        getSystemService(ShortcutManager::class.java).dynamicShortcuts = listOf(
            ShortcutInfo.Builder(this, "backup").setShortLabel("Log backup folder")
                .setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher))
                .setIntent(Intent(this, MainActivity::class.java).setAction(ACTION_BACKUP)).build())
    }

    private fun checkWebView() {
        val web = WebView.getCurrentWebViewPackage()
        val version = web?.versionName?.substringBefore('.')?.toIntOrNull() ?: return
        if (version >= OLDEST_WEBVIEW) return
        AlertDialog.Builder(this).setTitle("Update Android System WebView")
            .setMessage("WIFILT needs version $OLDEST_WEBVIEW or newer, this phone has $version. " +
                "Pages may look wrong or not work at all.")
            .setPositiveButton("Update") { _, _ ->
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${web.packageName}"))) }
            }
            .setNegativeButton("Continue", null).show()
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
            service = Messenger(binder)
            hello()
        }
        // The server's process died; START_NOT_STICKY, so bring it back.
        override fun onServiceDisconnected(name: ComponentName) {
            if (!isFinishing && !serviceEnds) runCatching { ServerService.start(this@MainActivity) }
        }
    }

    // To a service that has said goodbye it means: start again.
    private fun hello() {
        val hello = Message.obtain(null, ServerService.MSG_HELLO)
        hello.replyTo = inbox
        runCatching { service?.send(hello) }
    }

    private fun show(state: String) {
        when {
            state == "starting" -> if (tabs.isEmpty()) say("Starting…")
            // After a restart the pages find the server again by themselves.
            state.startsWith("ready ") -> signIn(state.substring(6)) {
                if (tabs.isEmpty()) newTab().loadUrl(Server.ORIGIN + prefs.getString("page", "/setup"))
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
        files.attach(web)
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
        rememberPage()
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
            setOnClickListener { if (on) leave { close(web) } else select(web) }
        })
    }

    private fun path(web: WebView) = Uri.parse(web.url ?: "").path.orEmpty()

    /** Where the next start begins. */
    private fun rememberPage() {
        val web = current() ?: return
        if (isOwn(Uri.parse(web.url ?: ""))) prefs.edit().putString("page", path(web)).apply()
    }

    private fun tabName(web: WebView): String =
        path(web).trim('/').removeSuffix(".html").uppercase().ifEmpty { "…" }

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
            // The version in the topbar, on a WebView too old for the bridge.
            if (request.url.toString() == BuildConfig.PAGE_URL) updater.show()
            else runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
            if (fresh && tabs.size > 1) view.post { close(view) }
            return true
        }
        override fun onPageFinished(view: WebView, url: String) {
            drawBar()
            rememberPage()
        }
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.e(Server.TAG, "page process gone, crashed=${detail.didCrash()}")
            // All tabs share it. The server's dead-man has un-keyed the radio.
            // It is told to every tab in turn; the first one does it all, afterwards:
            // a page started from in here never loads.
            if (tabs.isEmpty()) return true
            val dead = tabs.toList()
            tabs.clear()
            // Back to the same page, unless it is that page which kills it.
            val again = SystemClock.elapsedRealtime() - pagesDied < 60_000
            pagesDied = SystemClock.elapsedRealtime()
            val page = if (again) "/setup" else prefs.getString("page", "/setup")
            main.post {
                dead.forEach { stack.removeView(it); it.destroy() }
                if (!isFinishing) newTab().loadUrl(Server.ORIGIN + page)
            }
            return true
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: Message): Boolean {
            (result.obj as WebView.WebViewTransport).webView = newTab()
            result.sendToTarget()
            return true
        }
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) =
            files.choose(callback, params)
        override fun onCloseWindow(window: WebView) = close(window)
        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            Log.d(Server.TAG, "js ${m.sourceId().substringAfterLast('/')}:${m.lineNumber()} ${m.message()}")
            return true
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) = files.result(code, result, data)

    // Android 16 does not call onBackPressed() for an app targeting it any more
    // and would close the activity, which means the whole server.
    private fun catchBack() {
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(
            OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goBack() }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = goBack()

    /** Closing or leaving a page may be closing the modem that is transmitting. */
    private fun leave(action: () -> Unit) {
        if (!transmitting) return action()
        AlertDialog.Builder(this).setTitle("The radio is transmitting")
            .setMessage("Leaving this page may cut the transmission off.")
            .setPositiveButton("Stay", null)
            .setNegativeButton("Leave") { _, _ -> action() }.show()
    }

    // A tab opened by a page may start with an empty one; that is no page to go to.
    private fun hasPageBefore(web: WebView): Boolean {
        val list = web.copyBackForwardList()
        return list.currentIndex > 0 && isOwn(Uri.parse(list.getItemAtIndex(list.currentIndex - 1).url))
    }

    private fun goBack() {
        val web = current()
        when {
            web != null && hasPageBefore(web) -> leave { web.goBack() }
            web != null && tabs.size > 1 -> leave { close(web) }
            else -> moveTaskToBack(true)    // leaving is the notification's button
        }
    }

    override fun onDestroy() {
        main.removeCallbacks(hourly)
        main.removeCallbacks(updates)
        updater.gone()
        // Launched twice at once (Android itself does that after an update), the
        // older activity must not take the newer one's server down with it.
        if (isFinishing && !serviceEnds && newest === this) runCatching {
            startService(Intent(this, ServerService::class.java).setAction(ServerService.ACTION_STOP))
        }
        runCatching { unbindService(connection) }
        tabs.forEach { it.destroy() }
        if (newest === this) newest = null
        super.onDestroy()
    }

    companion object {
        private const val ACTION_BACKUP = "backup"
        // color-mix(), dvh units and AbortSignal.timeout() in data/.
        private const val OLDEST_WEBVIEW = 111
        @SuppressLint("StaticFieldLeak")
        private var newest: MainActivity? = null
        fun current() = newest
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
