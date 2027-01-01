# WIFILT for Android

One APK with the native server (`native/`, the same source as on Linux and Windows)
and the pages of `data/`. The app starts the server as a child process and shows its
pages in WebViews, so the phone talks to a networked ICOM directly.

For users: [manual](../manual/en/android.md). Public edition only, without add-ons.

```
android/gradlew -p android assembleDebug                          # phones
android/gradlew -p android assembleDebug -Pabis=arm64-v8a,x86_64  # and the emulator
```

Needs JDK 21, the Android SDK (platform 37, build tools) and an NDK in
`~/Android/Sdk/ndk/`; Gradle runs `make -C native android` and `dist-assets` itself.

| Where | What |
|---|---|
| `app/.../Server.kt` | unpacks the pages, runs the server, restarts it |
| `app/.../ServerService.kt` | foreground service: WiFi, locks, notification |
| `app/.../MainActivity.kt` | the pages as tabs |
| `app/.../PageFiles.kt`, `assets/bridge.js` | saving and opening files, the log backup |
| `app/.../Updater.kt` | updates from the download page |
| `release-cert.sha256` | fingerprint of the release key (`tools/android-key.sh`) |
| `native/platform/android_net.h` | the protocol between the two, socket routing |

The address `http://127.0.0.1:18080` and the application id must never change: the
browser side keeps the QSO log per address, Android keeps data per id.
