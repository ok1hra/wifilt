package com.remoteqth.wifilt

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Keeps the app up to date from the project's own download page; there is no
 * store behind it. latest.json (tools/update-manifest.sh) names the newest APK.
 *
 * It downloads by itself, but installing ends the app and with it the radio
 * session, so that waits: Android 12+ installs it without a question once the
 * operator has closed the app (see [installAfterExit]), older ones have to ask
 * and are offered it at the next start. Any of them first wants the operator to
 * allow the app, once, to install anything at all ([allowed]).
 */
class Updater(private val activity: Activity, private val changed: () -> Unit,
              private val restart: () -> Unit) {
    enum class Phase { IDLE, CHECKING, AVAILABLE, DOWNLOADING, READY, INSTALLING }
    private class Release(val version: String, val code: Long, val name: String, val size: Long, val sha256: String)

    private val prefs = activity.getSharedPreferences("app", Context.MODE_PRIVATE)
    private val dir = File(activity.filesDir, DIR).apply { mkdirs() }
    private var phase = Phase.IDLE
    @Volatile private var release: Release? = null
    @Volatile private var percent = 0
    @Volatile private var problem = ""
    @Volatile private var refused = 0L          // downloaded once and found bad: not again by itself
    private var worker: Thread? = null
    private var dialog: AlertDialog? = null
    private val soon = Handler(Looper.getMainLooper())

    // From the activity: the download shares the WiFi with the radio's audio.
    @Volatile var transmitting = false
    @Volatile var linked = false

    private val mode get() = prefs.getInt("updates", AUTO)
    private val mobile get() = prefs.getBoolean("updatesMobile", false)

    /** For the topbar: the version on offer and what is going on with it. */
    fun badge(): Pair<String, String>? = release?.let {
        it.version to when (phase) {
            Phase.DOWNLOADING -> "$percent %"
            Phase.READY, Phase.INSTALLING -> "✓"
            else -> ""
        }
    }

    // --- when --------------------------------------------------------------

    /** At the start: what the last run left behind. */
    fun started() {
        val mine = BuildConfig.VERSION_CODE
        val before = prefs.getInt("lastVersion", mine)
        if (before != mine) toast("WIFILT updated to ${BuildConfig.VERSION_NAME}")
        prefs.edit().putInt("lastVersion", mine).apply()
        if (before != mine) dir.listFiles()?.forEach { it.delete() }
        val asks = File(dir, ASK).exists() || Build.VERSION.SDK_INT < 31 || !allowed()
        val left = runCatching { parse(File(dir, MANIFEST).readText()) }.getOrNull() ?: return
        if (left.code <= mine) return
        release = left
        phase = if (apk(left).exists()) Phase.READY else Phase.AVAILABLE    // interrupted: tick() goes on
        changed()
        if (phase == Phase.READY && asks && mode == AUTO) show()
    }

    /** Every few minutes; decides itself whether anything is due. */
    fun tick() {
        if (BuildConfig.UPDATE_URL.isEmpty() || mode == OFF || worker != null) return
        val since = System.currentTimeMillis() - prefs.getLong("updateCheck", 0)
        when {
            phase == Phase.INSTALLING -> {}
            since !in 0..DAY -> check()
            phase == Phase.AVAILABLE && mode == AUTO && mayDownload() && release?.code != refused -> download()
        }
    }

    private fun mayDownload() =
        mobile || !activity.getSystemService(ConnectivityManager::class.java).isActiveNetworkMetered

    // --- check and download ------------------------------------------------

    private fun check() = work(Phase.CHECKING) {
        val text = connect(MANIFEST, 0).use { c -> c.stream().bufferedReader().use { it.readText() } }
        val found = parse(text)
        activity.runOnUiThread { prefs.edit().putLong("updateCheck", System.currentTimeMillis()).apply() }
        if (found == null || found.code <= BuildConfig.VERSION_CODE) {
            // Also a release that was withdrawn after it had been downloaded.
            dir.listFiles()?.filter { it.name != ASK }?.forEach { it.delete() }
            release = null
            Phase.IDLE
        } else if (found.sha256 == release?.sha256 && apk(found).exists()) {
            Phase.READY
        } else {
            File(dir, ON_EXIT).delete()
            File(dir, MANIFEST).writeText(text)
            release = found
            Phase.AVAILABLE
        }
    }

    private fun parse(text: String): Release? {
        val all = JSONObject(text)
        val a = all.getJSONObject("assets").optJSONObject("android") ?: return null
        val name = a.getString("name")
        val sum = a.getString("sha256")
        require(Regex("wifilt-[0-9.]+-android\\.apk").matches(name) && Regex("[0-9a-f]{64}").matches(sum)) { "bad entry" }
        // The same formula as versionCode in build.gradle.kts.
        return Release(all.getString("version"), all.getString("rev").toLong() * 10 + all.optInt("build"),
            name, a.getLong("size"), sum)
    }

    private fun apk(r: Release) = File(dir, r.name)

    private fun download() = work(Phase.DOWNLOADING) {
        val r = release!!
        val part = File(dir, r.name + ".part")
        dir.listFiles()?.filter { it.name.endsWith(".part") && it != part || it.name.endsWith(".apk") }?.forEach { it.delete() }
        if (part.length() > r.size) part.delete()
        // Goes on where an interrupted one stopped, if the server agrees.
        if (part.length() < r.size) connect(r.name, part.length()).use { c ->
            val from = if (c.http.responseCode == 206) part.length() else 0
            RandomAccessFile(part, "rw").use { out ->
                out.setLength(from)
                out.seek(from)
                val block = ByteArray(32 * 1024)
                var at = from
                var since = 0
                c.stream().use { input ->
                    while (true) {
                        while (transmitting) Thread.sleep(500)
                        val n = input.read(block)
                        if (n < 0) break
                        at += n
                        if (at > r.size) throw IOException("longer than announced")
                        out.write(block, 0, n)
                        since += n
                        if (since >= block.size) {          // about 250 kB/s beside a live radio
                            if (linked) Thread.sleep(since * 1000L / 256_000)
                            since = 0
                        }
                        val now = (at * 100 / r.size).toInt()
                        if (now != percent) { percent = now; activity.runOnUiThread { refresh() } }
                    }
                }
            }
        }
        if (part.length() != r.size) throw IOException("connection lost, will go on later")
        try { verify(part, r) } catch (e: Exception) { part.delete(); refused = r.code; throw e }
        part.renameTo(apk(r)) || throw IOException("rename")
        markForExit(r)
        Phase.READY
    }

    private fun verify(file: File, r: Release) {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { i -> val b = ByteArray(65536); while (true) { val n = i.read(b); if (n < 0) break; digest.update(b, 0, n) } }
        if (digest.digest().joinToString("") { "%02x".format(it) } != r.sha256) throw IOException("the download is damaged (SHA-256)")
        val pm = activity.packageManager
        @Suppress("DEPRECATION")
        val new = pm.getPackageArchiveInfo(file.path, SIGNERS) ?: throw IOException("not an app package")
        @Suppress("DEPRECATION")
        val own = pm.getPackageInfo(activity.packageName, SIGNERS)
        if ((new.applicationInfo?.minSdkVersion ?: 0) > Build.VERSION.SDK_INT) throw IOException("needs a newer Android")
        if (new.packageName != activity.packageName) throw IOException("another app: ${new.packageName}")
        if (code(new) <= code(own)) throw IOException("not newer than this one")
        // Android refuses it as well, but only after the app was closed for it.
        if (signers(new).isEmpty() || signers(new) != signers(own)) throw IOException("not signed by the author of this app")
    }

    @Suppress("DEPRECATION")
    private fun code(p: PackageInfo) = if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()

    @Suppress("DEPRECATION")
    private fun signers(p: PackageInfo): Set<String> =
        // Android 9 leaves signingInfo out for a file that is not installed.
        ((if (Build.VERSION.SDK_INT >= 28) p.signingInfo?.apkContentsSigners else null) ?: p.signatures)
            .orEmpty().map { it.toCharsString() }.toSet()

    private class Connection(val http: HttpURLConnection) : AutoCloseable {
        fun stream() = http.inputStream
        override fun close() = http.disconnect()
    }

    private fun connect(name: String, from: Long): Connection {
        val http = URL(BuildConfig.UPDATE_URL + name).openConnection() as HttpURLConnection
        http.connectTimeout = 15_000
        http.readTimeout = 30_000
        http.setRequestProperty("Accept-Encoding", "identity")
        if (from > 0) http.setRequestProperty("Range", "bytes=$from-")
        val c = Connection(http)
        if (http.responseCode != 200 && http.responseCode != 206) { c.close(); throw IOException("HTTP ${http.responseCode}") }
        return c
    }

    private fun work(doing: Phase, job: () -> Phase) {
        if (worker != null) return
        val before = phase
        phase = doing
        problem = ""
        percent = 0
        worker = Thread({
            var after = if (doing == Phase.DOWNLOADING) Phase.AVAILABLE else before
            try { after = job() } catch (e: Exception) {
                Log.w(Server.TAG, "update: $e")
                // No internet, as in the field, is no news when the update is already here.
                if (before != Phase.READY) problem = e.message ?: e.toString()
            }
            Log.i(Server.TAG, "update: $after ${release?.version ?: ""}")
            activity.runOnUiThread {
                worker = null; phase = after
                refresh()
                // Straight on with a release just found; a download that failed waits for the next tick.
                if (doing == Phase.CHECKING && problem.isEmpty()) tick()
                // WiFi that went for a moment: sooner, as long as it gets any further.
                if (doing == Phase.DOWNLOADING && after == Phase.AVAILABLE && percent > 0) soon.postDelayed(::tick, 60_000)
            }
        }, "update").apply { start() }
        refresh()
    }

    private fun refresh() {
        changed()
        if (dialog?.isShowing == true) show()
    }

    // --- install -----------------------------------------------------------

    private fun markForExit(r: Release) {
        val mark = File(dir, ON_EXIT)
        if (mode == AUTO && Build.VERSION.SDK_INT >= 31 && !File(dir, ASK).exists()) mark.writeText(r.name) else mark.delete()
    }

    private fun allowed() = activity.packageManager.canRequestPackageInstalls()

    private fun installNow() {
        if (transmitting) return toast("The radio is transmitting.")
        if (!allowed()) return allow()
        phase = Phase.INSTALLING
        dialog?.dismiss()
        changed()
        ending()
    }

    // Before the server is ended: Android may close the app when this is switched.
    private fun allow() {
        AlertDialog.Builder(activity).setTitle("Allow updates, once")
            .setMessage("Android has to be told that WIFILT may install its own updates.\n\n" +
                "Switch on \"Allow from this source\", come back and choose \"Install now\" again.")
            .setPositiveButton("Open settings") { _, _ ->
                runCatching { activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.packageName))) }.onFailure { toast("Settings: ${it.message}") }
            }
            .setNegativeButton("Cancel", null).show()
    }

    /** Set by the activity: ends the server, then calls [serverGone]. */
    var ending: () -> Unit = {}
    val installing get() = phase == Phase.INSTALLING

    fun serverGone() {
        val r = release ?: return
        Thread {
            runCatching { commit(activity, apk(r)) }.onFailure { failed(it.message ?: "$it") }
        }.start()
    }

    /**
     * Back in the app in the middle of it: Android's question was accepted, then this
     * process ends in a moment -- or put away without an answer, which nobody reports.
     */
    fun resumed() {
        if (phase == Phase.INSTALLING) soon.postDelayed({ if (phase == Phase.INSTALLING) failed("not confirmed") }, 15_000)
    }

    fun gone() = soon.removeCallbacksAndMessages(null)

    /** The system's answer, when there is one: on success this process is gone. */
    fun failed(why: String) = activity.runOnUiThread {
        phase = Phase.READY
        problem = why
        restart()
        show()
    }

    // --- what the operator sees --------------------------------------------

    fun show() {
        dialog?.dismiss()
        if (activity.isFinishing) return
        val r = release
        val b = AlertDialog.Builder(activity).setTitle("WIFILT ${BuildConfig.VERSION_NAME}")
        var text = when {
            BuildConfig.UPDATE_URL.isEmpty() -> "This build does not update itself."
            phase == Phase.CHECKING -> "Looking for a new version…"
            r == null -> if (prefs.contains("updateCheck")) "This is the newest version." else "Not checked yet."
            phase == Phase.DOWNLOADING -> "Downloading ${r.version}: $percent %"
            phase == Phase.READY -> "Version ${r.version} is downloaded and checked.\n\nInstalling closes the app and the " +
                "connection to the radio. The log and the settings stay." +
                if (File(dir, ON_EXIT).exists() && allowed()) "\n\nOtherwise it is installed after you close the app." else ""
            else -> "Version ${r.version} is available (%.0f MB).".format(r.size / 1e6) +
                if (!mayDownload()) "\n\nThe phone is on mobile data." else ""
        }
        if (problem.isNotEmpty()) text += "\n\nLast attempt: $problem"
        b.setMessage(text).setNegativeButton("Close", null)
        if (BuildConfig.UPDATE_URL.isNotEmpty()) {
            b.setNeutralButton("Settings") { _, _ -> settings() }
            when {
                worker != null -> {}
                phase == Phase.READY -> b.setPositiveButton("Install now") { _, _ -> installNow() }
                r != null -> b.setPositiveButton("Download") { _, _ -> download(); show() }
                else -> b.setPositiveButton("Check now") { _, _ -> check(); show() }
            }
        }
        dialog = b.show()
    }

    private fun settings() {
        val data = CheckBox(activity).apply { text = "Also over mobile data"; isChecked = mobile }
        val pad = (20 * activity.resources.displayMetrics.density).toInt()
        var picked = mode
        AlertDialog.Builder(activity).setTitle("Updates")
            .setSingleChoiceItems(arrayOf("Download and install by itself", "Only tell me", "Off"), picked) { _, i -> picked = i }
            .setView(FrameLayout(activity).apply { setPadding(pad, 0, pad, 0); addView(data, WRAP_CONTENT, WRAP_CONTENT) })
            .setPositiveButton("Save") { _, _ ->
                prefs.edit().putInt("updates", picked).putBoolean("updatesMobile", data.isChecked).apply()
                release?.let { if (phase == Phase.READY) markForExit(it) }
                tick()
            }
            .setNegativeButton("Cancel", null).show()
    }

    private fun toast(text: String) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()

    companion object {
        private const val DIR = "update"
        private const val MANIFEST = "latest.json"
        private const val ON_EXIT = "install-on-exit"   // files, not preferences: read in the service's process
        private const val ASK = "ask-first"
        private const val AUTO = 0
        private const val OFF = 2
        private const val DAY = 24 * 3_600_000L
        @Suppress("DEPRECATION")
        private val SIGNERS = PackageManager.GET_SIGNATURES or
            if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else 0

        /** The one this process waits for; the end of an abandoned one is reported as well. */
        @Volatile var session = -1
            private set

        private fun commit(context: Context, apk: File) {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(context.packageName)
            params.setSize(apk.length())
            if (Build.VERSION.SDK_INT >= 31)
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            val older = installer.mySessions
            val id = installer.createSession(params)
            session = id
            older.forEach { runCatching { installer.abandonSession(it.sessionId) } }
            installer.openSession(id).use { s ->
                s.openWrite("wifilt.apk", 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out) }
                    s.fsync(out)
                }
                val answer = PendingIntent.getBroadcast(context, id, Intent(context, InstallAnswer::class.java),
                    PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                s.commit(answer.intentSender)
            }
        }

        /** The service, once the operator closed the app and the radio is logged out. */
        fun installAfterExit(context: Context) {
            val dir = File(context.filesDir, DIR)
            val mark = File(dir, ON_EXIT)
            if (!mark.exists() || !context.packageManager.canRequestPackageInstalls()) return
            val apk = File(dir, mark.readText())
            mark.delete()                       // one try; what fails is asked about next time
            File(dir, ASK).createNewFile()
            runCatching { commit(context, apk) }.onFailure { Log.w(Server.TAG, "update after exit", it) }
        }
    }
}

/** What Android says to an installation: a question for the operator, or a failure. */
class InstallAnswer : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val said = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        Log.i(Server.TAG, "update: installer says $status ${said ?: ""}")
        if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != Updater.session) return
        val shown = MainActivity.current()
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val question = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            // With nobody looking it could not be shown; the next start offers it.
            shown?.let { runCatching { it.startActivity(question) } }
        } else if (status != PackageInstaller.STATUS_SUCCESS)
            shown?.updateFailed(if (status == PackageInstaller.STATUS_FAILURE_ABORTED) "cancelled" else said ?: "Android refused it ($status)")
    }
}

/** After an update nobody may be looking any more: say so where it can be tapped. */
class Updated : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED && MainActivity.current() == null)
            ServerService.sayUpdated(context)
    }
}
