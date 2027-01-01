package com.remoteqth.wifilt

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.util.Base64
import android.util.Log
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Toast
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File
import java.time.LocalDate
import java.util.concurrent.Executors

/**
 * Files in and out of the pages: "save as" for their downloads, the file picker
 * for their uploads, and the daily copy of the QSO log -- which lives in the
 * WebView's storage and dies with the app. The page side is assets/bridge.js.
 */
class PageFiles(private val activity: Activity) {
    private class Incoming(val kind: String, val name: String, val file: File)

    private val io = Executors.newSingleThreadExecutor()
    private val script = activity.assets.open("bridge.js").bufferedReader().use { it.readText() }
    private val prefs = activity.getSharedPreferences("app", Context.MODE_PRIVATE)
    private val incoming = HashMap<String, Incoming>()
    private val waiting = ArrayDeque<Incoming>()    // for the one "save as" at a time
    private var saving: Incoming? = null
    private var choosing: ValueCallback<Array<Uri>>? = null
    private var number = 0
    private var asked = false

    init {
        val dir = File(activity.cacheDir, "save")
        io.execute { dir.deleteRecursively(); dir.mkdirs() }
    }

    /** The version in the topbar: true = tapped, false = a page asks what to show. */
    var updates: (Boolean) -> Unit = {}

    fun attach(web: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        // Only the app's own pages get either of them, never an embedded map.
        val own = setOf(Server.ORIGIN)
        WebViewCompat.addWebMessageListener(web, "wifiltApp", own) { _, message, _, _, _ ->
            runCatching { receive(JSONObject(message.data ?: "{}")) }.onFailure { Log.e(Server.TAG, "bridge", it) }
        }
        WebViewCompat.addDocumentStartJavaScript(web, script, own)
    }

    private fun receive(m: JSONObject) {
        val id = m.optString("id")
        when (m.getString("t")) {
            "begin" -> incoming[id] = Incoming(m.getString("kind"), m.getString("name"),
                File(activity.cacheDir, "save/${++number}"))
            "part" -> {
                val to = incoming[id] ?: return
                val data = m.getString("data")
                io.execute { runCatching { to.file.appendBytes(Base64.decode(data, Base64.DEFAULT)) }.onFailure { fail(it) } }
            }
            "end" -> {
                val got = incoming.remove(id) ?: return
                val size = m.getLong("size")
                io.execute {
                    if (size == 0L) got.file.createNewFile()
                    if (got.file.length() != size) return@execute fail(Exception("incomplete"))
                    if (got.kind == "backup") backUp(got) else activity.runOnUiThread { waiting += got; askWhere() }
                }
            }
            "update" -> updates(m.optBoolean("open"))
            "log" -> if (m.getInt("qsos") > 0) offerBackup()
            "failed" -> fail(Exception(m.optString("why")), quiet = m.optString("kind") == "backup")
        }
    }

    private fun fail(why: Throwable, quiet: Boolean = false) {
        Log.e(Server.TAG, "file not saved", why)
        if (!quiet) toast("Not saved: ${why.message}")
    }

    private fun toast(text: String) =
        activity.runOnUiThread { Toast.makeText(activity, text, Toast.LENGTH_LONG).show() }

    // --- save as -----------------------------------------------------------

    private fun askWhere() {
        if (saving != null) return
        val next = waiting.removeFirstOrNull() ?: return
        saving = next
        // Any other type and Android appends its idea of the extension.
        start(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, next.name), SAVE)
    }

    private fun start(intent: Intent, code: Int) {
        @Suppress("DEPRECATION")
        runCatching { activity.startActivityForResult(intent, code) }.onFailure { fail(it); result(code, Activity.RESULT_CANCELED, null) }
    }

    private fun copy(from: File, to: Uri) {
        val out = activity.contentResolver.openOutputStream(to, "wt") ?: throw Exception("cannot write there")
        out.use { o -> from.inputStream().use { it.copyTo(o) } }
    }

    // --- uploads -----------------------------------------------------------

    fun choose(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        choosing?.onReceiveValue(null)
        choosing = callback
        // Not params.createIntent(): .adi or .cbr is no type Android knows, and it
        // would grey those files out. The pages check what they are given.
        start(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE), CHOOSE)
        return true
    }

    fun result(code: Int, result: Int, data: Intent?) {
        val uri = data?.data.takeIf { result == Activity.RESULT_OK }
        when (code) {
            SAVE -> {
                val file = saving ?: return
                saving = null
                io.execute {
                    if (uri != null) runCatching { copy(file.file, uri); toast("Saved") }.onFailure { fail(it) }
                    file.file.delete()
                }
                askWhere()
            }
            CHOOSE -> {
                val many = data?.clipData.takeIf { result == Activity.RESULT_OK }
                    ?.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } }
                choosing?.onReceiveValue(many ?: uri?.let { arrayOf(it) })
                choosing = null
            }
            FOLDER -> if (uri != null) {
                activity.contentResolver.takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                prefs.edit().putString("backupFolder", uri.toString()).remove("backupAt").apply()
                backupNow?.invoke()
            }
        }
    }

    // --- the log's daily copy ----------------------------------------------

    /** Set by the activity: runs [backup] on a suitable page. */
    var backupNow: (() -> Unit)? = null

    /**
     * One file a day, written again every hour: a single copy made in the morning
     * would miss the day's QSOs. Without a folder it only counts them, for the offer.
     */
    fun backup(web: WebView) {
        val folder = prefs.getString("backupFolder", null)
        if (folder != null && System.currentTimeMillis() - prefs.getLong("backupAt", 0) in 0..HOUR) return
        if (folder == null && (asked || LocalDate.now().toEpochDay() < prefs.getLong("offerAfter", 0))) return
        web.evaluateJavascript("window.wifiltBackup && wifiltBackup(${folder != null})", null)
    }

    private fun offerBackup() {
        if (asked) return
        asked = true
        AlertDialog.Builder(activity).setTitle("Back up the log?")
            .setMessage("The QSO log is stored inside this app: uninstalling the app deletes it.\n\n" +
                "Choose a folder and WIFILT will keep a copy there, one file per day (ADIF, and JSON for LOGSYNC → IMPORT). " +
                "GIT LOG SYNC in QRPLog is another way.")
            .setPositiveButton("Choose folder") { _, _ -> chooseFolder() }
            .setNegativeButton("Not now") { _, _ -> later(14) }
            .setNeutralButton("Never") { _, _ -> later(36500) }
            .setOnCancelListener { later(1) }
            .show()
    }

    private fun later(days: Long) =
        prefs.edit().putLong("offerAfter", LocalDate.now().toEpochDay() + days).apply()

    // Opened in Documents: Android starts at the top of the storage otherwise, the
    // one place it then refuses to give.
    fun chooseFolder() = start(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).putExtra(DocumentsContract.EXTRA_INITIAL_URI,
        DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents")), FOLDER)

    private fun backUp(got: Incoming) {
        val day = LocalDate.now().toString()
        runCatching {
            val tree = Uri.parse(prefs.getString("backupFolder", null) ?: return)
            val resolver = activity.contentResolver
            val root = DocumentsContract.getTreeDocumentId(tree)
            val old = HashMap<String, Uri>()
            resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, root),
                arrayOf(Document.COLUMN_DISPLAY_NAME, Document.COLUMN_DOCUMENT_ID), null, null, null)!!.use {
                while (it.moveToNext()) old[it.getString(0)] = DocumentsContract.buildDocumentUriUsingTree(tree, it.getString(1))
            }
            val name = "WIFILT-log-$day.${got.name}"
            copy(got.file, old[name] ?: DocumentsContract.createDocument(resolver,
                DocumentsContract.buildDocumentUriUsingTree(tree, root), "application/octet-stream", name)!!)
            // Only files of exactly this name are this app's to delete.
            val mine = Regex("WIFILT-log-\\d{4}-\\d\\d-\\d\\d\\.${got.name}")
            (old.keys + name).filter { mine.matches(it) }.sortedDescending().drop(KEEP)
                .forEach { DocumentsContract.deleteDocument(resolver, old.getValue(it)) }
            // "json" is sent last, so both are there now.
            if (got.name == "json") {
                prefs.edit().putLong("backupAt", System.currentTimeMillis()).apply()
                Log.i(Server.TAG, "log backed up: $name")
            }
        }.onFailure {
            // The folder is gone or its permission taken back: ask again.
            Log.e(Server.TAG, "log backup", it)
            if (it is SecurityException || it is java.io.FileNotFoundException || it is IllegalArgumentException) {
                prefs.edit().remove("backupFolder").apply()
                toast("The log backup folder is not available any more.")
            }
        }
        got.file.delete()
    }

    companion object {
        private const val SAVE = 10
        private const val CHOOSE = 11
        private const val FOLDER = 12
        private const val KEEP = 14
        const val HOUR = 3_600_000L
    }
}
