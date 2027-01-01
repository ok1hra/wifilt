package com.remoteqth.wifilt

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.PowerManager
import android.os.SystemClock
import java.net.Inet4Address
import kotlin.system.exitProcess

/**
 * Keeps the server, the WiFi and the processor awake while WIFILT is in use.
 *
 * Runs in its own process (see the manifest) and watches the one with the pages:
 * when that dies, there is nobody at the controls, so the radio is let go.
 * Messages: [MSG_HELLO] from the activity, [MSG_STATE], [MSG_RADIO], [MSG_QUIT] and
 * [MSG_GONE] (the radio is released, an update may be installed) to it.
 */
class ServerService : Service() {
    private lateinit var server: Server
    private var wifiLock: WifiManager.WifiLock? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var network: Network? = null
    private var link: LinkProperties? = null
    private var rssi = -999

    private var state: Server.State = Server.State.Starting
    private var client: Messenger? = null
    private var ending = false
    private var ended = false
    private var wantedAgain = false
    private var radio = Server.Radio()

    private val inbox = Messenger(Handler(Looper.getMainLooper()) { m ->
        // Opened again during the goodbye: the activity starts a new service as soon
        // as this process is gone, see its onServiceDisconnected.
        if (m.what == MSG_HELLO && ending) { wantedAgain = true; if (ended) exitProcess(0) }
        else if (m.what == MSG_HELLO) {
            val c = m.replyTo
            client = c
            holdPages()
            runCatching { c.binder.linkToDeath({ main.post { if (client === c) shutDown(CRASHED) } }, 0) }
                .onFailure { shutDown(CRASHED) }
            tellState()
            tellRadio()
        }
        true
    })
    private val main = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder = inbox.binder

    private fun tell(what: Int, text: String? = null) {
        val m = Message.obtain(null, what)
        m.data = Bundle().apply { putString("text", text); putLong("at", SystemClock.uptimeMillis()) }
        runCatching { client?.send(m) }
    }

    private fun tellState() = tell(MSG_STATE, when (val s = state) {
        Server.State.Starting -> "starting"
        Server.State.Ready -> "ready ${server.token}"
        is Server.State.Failed -> "failed ${s.why}"
    })

    private fun tellRadio() = tell(MSG_RADIO, "${if (radio.tx) 1 else 0}${if (radio.linked) 1 else 0}")

    override fun onCreate() {
        super.onCreate()
        startInForeground()
        server = Server(applicationContext, { state = it; tellState() }) {
            radio = it
            tellRadio()
            if (!ending) getSystemService(NotificationManager::class.java).notify(1, note())
        }
        holdAwake()
        followWifi()
        server.start()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> shutDown(CLOSED)
            ACTION_INSTALL -> shutDown(INSTALLING)
        }
        return START_NOT_STICKY
    }

    /** Swiped away from the recent apps: no page, so nothing may stay keyed. */
    override fun onTaskRemoved(rootIntent: Intent?) = shutDown(CLOSED)

    // The radio first: until it is released this stays a foreground service, or
    // Android may freeze the process in the middle of the goodbye.
    private fun shutDown(why: Int) {
        if (ending) return
        ending = true
        releasePages()              // first, or Android would start them again
        if (why != INSTALLING) tell(MSG_QUIT)
        server.stop {
            if (why == INSTALLING) tell(MSG_GONE)
            // Still in the foreground, or Android might freeze it half way.
            if (why == CLOSED && !wantedAgain) Thread { Updater.installAfterExit(applicationContext); main.post(::over) }.start()
            else over()
        }
    }

    private fun over() {
        ended = true        // yet still here for as long as an activity is bound
        if (wantedAgain) exitProcess(0)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    // The modems run in the pages. Off the screen their process counts as cached:
    // slowed down, frozen, the first to be killed. Being bound by a foreground
    // service lends it that service's importance.
    private var pages: ServiceConnection? = null

    private fun holdPages() {
        if (pages != null) return
        val c = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: IBinder) {}
            override fun onServiceDisconnected(name: ComponentName) {}
        }
        if (bindService(Intent(this, PagesService::class.java), c, BIND_AUTO_CREATE or BIND_IMPORTANT)) pages = c
    }

    private fun releasePages() {
        pages?.let { runCatching { unbindService(it) } }
        pages = null
    }

    override fun onDestroy() {
        releasePages()
        if (!ending) server.stop {}
        runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(wifiCallback) }
        wifiLock?.release(); multicastLock?.release(); wakeLock?.release()
        super.onDestroy()
    }

    private fun startInForeground() {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "WIFILT is running", NotificationManager.IMPORTANCE_LOW))
        val note = note()
        if (Build.VERSION.SDK_INT >= 29)
            startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        else startForeground(1, note)
    }

    private fun note(): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1,
            Intent(this, ServerService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_wave)
            .setContentTitle("WIFILT")
            .setContentText(radio.model.ifEmpty { "Radio" } +
                if (!radio.linked) ": not connected" else if (radio.tx) ": TX" else ": RX")
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Stop TX and quit", stop).build())
            .build()
    }

    @Suppress("DEPRECATION")
    private fun holdAwake() {
        val wifi = applicationContext.getSystemService(WifiManager::class.java)
        val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                   else WifiManager.WIFI_MODE_FULL_HIGH_PERF
        wifiLock = wifi.createWifiLock(mode, "wifilt:radio").apply { acquire() }
        multicastLock = wifi.createMulticastLock("wifilt:trxnet").apply { acquire() }
        wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wifilt:server").apply { acquire() }
    }

    // Asks for WiFi with or without internet: an IC-705 as the access point has
    // none, and Android would otherwise drop it or route past it.
    private fun followWifi() {
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        getSystemService(ConnectivityManager::class.java).requestNetwork(request, wifiCallback)
    }

    private val wifiCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) { network = n; link = null }
        override fun onLinkPropertiesChanged(n: Network, l: LinkProperties) {
            if (n == network) { link = l; report() }
        }
        override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) {
            if (n != network || Build.VERSION.SDK_INT < 29) return
            val level = c.signalStrength.takeIf { it in -120..-1 } ?: -999
            if (level != rssi) { rssi = level; report() }
        }
        override fun onLost(n: Network) {
            if (n == network) { network = null; link = null; report() }
        }
    }

    private fun report() {
        val n = network
        val name = link?.interfaceName
        val ip = link?.linkAddresses?.firstOrNull { it.address is Inet4Address }?.address?.hostAddress
        server.network(if (n == null || name == null || ip == null) "net 0"
                       else "net ${n.networkHandle} $name $ip $rssi")
    }

    companion object {
        private const val CHANNEL = "server"
        private const val CLOSED = 0
        private const val CRASHED = 1
        private const val INSTALLING = 2
        const val ACTION_STOP = "stop"
        const val ACTION_INSTALL = "install"
        const val MSG_HELLO = 1
        const val MSG_STATE = 2
        const val MSG_QUIT = 3
        const val MSG_RADIO = 4
        const val MSG_GONE = 5

        /** After an update nobody sees the app any more: something to tap. */
        fun sayUpdated(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel("updates", "Updates", NotificationManager.IMPORTANCE_LOW))
            val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            manager.notify(2, Notification.Builder(context, "updates").setSmallIcon(R.drawable.ic_wave)
                .setContentTitle("WIFILT updated to ${BuildConfig.VERSION_NAME}").setContentText("Tap to open")
                .setContentIntent(open).setAutoCancel(true).build())
        }
        fun start(context: Context) {
            context.startForegroundService(Intent(context, ServerService::class.java))
        }
    }
}

/** Does nothing; it exists so that [ServerService] can hold its process. */
class PagesService : Service() {
    override fun onBind(intent: Intent?): IBinder = Binder()
}
