package com.remoteqth.wifilt

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.io.File
import java.io.OutputStream
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

/**
 * The native server as a child process: unpacks the pages, starts it, keeps it
 * running and speaks the line protocol of native/platform/android_net.h.
 *
 * Its standard input is the leash: when this process dies the pipe closes, and
 * the server logs the radio out and exits.
 */
class Server(private val context: Context, private val listener: (State) -> Unit,
             private val radio: (Radio) -> Unit) {
    data class Radio(val tx: Boolean = false, val linked: Boolean = false, val model: String = "")

    sealed interface State {
        data object Starting : State
        data object Ready : State
        data class Failed(val why: String) : State
    }

    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()   // pipe writes, in order
    @Volatile private var process: Process? = null
    @Volatile private var stopping = false
    @Volatile private var netLine = "net 0"
    private var crashes = 0

    /** What a page must show as a cookie; other apps reach 127.0.0.1 as well. */
    val token: String = ByteArray(24).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
    private var lastError = ""

    fun start() {
        listener(State.Starting)
        Thread({ run() }, "server").start()
    }

    private fun run() {
        val www = try { unpack() } catch (e: Exception) {
            return post(State.Failed("cannot unpack the pages: ${e.message}"))
        }
        while (!stopping) {
            val started = System.currentTimeMillis()
            val code = try { runOnce(www) } catch (e: Exception) {
                return post(State.Failed("cannot start the server: ${e.message}"))
            }
            if (stopping) return
            Log.w(TAG, "server ended with $code")
            crashes = if (System.currentTimeMillis() - started > 60_000) 1 else crashes + 1
            if (lastError.isNotEmpty() || crashes > 3)
                return post(State.Failed(lastError.ifEmpty { "the server keeps ending (code $code)" }))
            post(State.Starting)
            Thread.sleep(1000)
        }
    }

    private fun runOnce(www: File): Int {
        val config = File(context.filesDir, "config").apply { mkdirs() }
        val p = ProcessBuilder(
            "${context.applicationInfo.nativeLibraryDir}/libwifilt.so",
            "--port", "$HTTP_PORT", "--dxc-port", "${HTTP_PORT + 2}", "--audio-port", "${HTTP_PORT + 3}",
            "--bind-ip", "127.0.0.1", "--data-dir", www.path, "--config-dir", config.path,
            "--android-control",
        ).redirectErrorStream(true).directory(context.filesDir)
            .apply { environment()["WIFILT_ACCESS_TOKEN"] = token }.start()
        process = p
        p.inputStream.bufferedReader().forEachLine { line ->
            Log.i(TAG, line)
            when {
                line.startsWith("@READY") -> { send(netLine); post(State.Ready) }
                line.startsWith("@RADIO ") -> line.split(" ", limit = 4).let {
                    main.post { radio(Radio(it[1] == "1", it[2] == "1", it.getOrElse(3) { "" }.trim())) }
                }
                line.startsWith("@ERROR ") -> { lastError = line.substring(7); send("quit") }
            }
        }
        main.post { radio(Radio()) }
        return p.waitFor()
    }

    /** "net <handle> <ifname> <ip> <rssi>" or "net 0"; repeated after a restart. */
    fun network(line: String) {
        netLine = line
        send(line)
    }

    private fun send(line: String) {
        val out: OutputStream = process?.outputStream ?: return
        io.execute { runCatching { out.write("$line\n".toByteArray()); out.flush() } }
    }

    /** Un-keys the radio, logs it out and calls [done] once the server is gone. */
    fun stop(done: () -> Unit) {
        stopping = true
        send("quit")
        Thread {
            process?.let { if (!it.waitFor(5, TimeUnit.SECONDS)) it.destroyForcibly() }
            main.post(done)
        }.start()
    }

    private fun post(state: State) { main.post { listener(state) } }

    /** www-<install time>: complete or absent, never half of two versions. */
    private fun unpack(): File {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        val target = File(context.filesDir, "www-${info.lastUpdateTime}")
        if (target.isDirectory) return target
        context.filesDir.listFiles { f -> f.name.startsWith("www-") }?.forEach { it.deleteRecursively() }
        val part = File(context.filesDir, "www-part").apply { mkdirs() }
        ZipInputStream(context.assets.open("www.zip").buffered()).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                val file = File(part, entry.name)
                require(file.canonicalPath.startsWith(part.canonicalPath + "/")) { entry.name }
                if (entry.isDirectory) { file.mkdirs(); continue }
                file.parentFile?.mkdirs()
                file.outputStream().use { zip.copyTo(it) }
            }
        }
        check(part.renameTo(target)) { "rename" }
        return target
    }

    companion object {
        const val TAG = "wifilt"
        // Fixed for good: the browser side keeps the QSO log per address.
        const val HTTP_PORT = 18080
        const val ORIGIN = "http://127.0.0.1:$HTTP_PORT"
    }
}
