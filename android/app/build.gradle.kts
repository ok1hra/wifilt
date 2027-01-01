// WIFILT for Android: the native server (native/Makefile, target "android") and
// the pages of data/ in one APK, with a WebView in front. See ../README.md.
import java.util.Properties

plugins { id("com.android.application") }

val repo = rootDir.parentFile

// One version for every target: REV and REV_BUILD of the sketch.
fun sketchDefine(name: String): Int =
    Regex("(?m)^\\s*#define $name\\s+(\\d+)").find(File(repo, "wifilt.ino").readText())!!
        .groupValues[1].toInt()
val rev = (findProperty("testRev") as String?)?.toInt() ?: sketchDefine("REV")
val revBuild = sketchDefine("REV_BUILD")

// The key every release is signed with, made by tools/android-key.sh. It is not in
// the repository; without it there are only debug builds.
val signing = Properties().apply {
    val f = File((findProperty("signing") as String?) ?: "${System.getProperty("user.home")}/.config/wifilt-android/signing.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.remoteqth.wifilt"
    compileSdk = 37
    defaultConfig {
        applicationId = "com.remoteqth.wifilt"
        minSdk = 26
        targetSdk = 36
        // Updater.kt compares with the same formula. 0-9 only, or it would run into the next day.
        require(revBuild in 0..9) { "REV_BUILD $revBuild: at most nine more releases a day" }
        versionCode = rev * 10 + revBuild
        versionName = if (revBuild > 0) "$rev.$revBuild" else "$rev"
        buildConfigField("String", "PAGE_URL", "\"https://ok1hra.github.io/wifilt/\"")
        buildConfigField("String", "UPDATE_URL", "PAGE_URL")
    }
    buildFeatures { buildConfig = true }
    signingConfigs {
        if (signing.isNotEmpty()) create("release") {
            storeFile = File(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"      // beside a released one, which cannot replace it
            // For tests: -PupdateUrl=http://10.0.2.2:8099/ -PtestRev=20270101
            buildConfigField("String", "UPDATE_URL", "\"${findProperty("updateUrl") ?: ""}\"")
        }
        release { signingConfig = signingConfigs.findByName("release") }
    }
    // The server is started as a process, so it has to be a real file on disk.
    packaging {
        jniLibs {
            useLegacyPackaging = true
            keepDebugSymbols += "**/libwifilt.so"
        }
    }
    androidResources { noCompress += "zip" }
    sourceSets["main"].jniLibs.directories.add("$projectDir/build/server/lib")
    sourceSets["main"].assets.directories.add("$projectDir/build/server/assets")
}

dependencies { implementation("androidx.webkit:webkit:1.15.0") }

// x86_64 is only for the emulator: -Pabis=arm64-v8a,x86_64
val abis = (findProperty("abis") as String? ?: "arm64-v8a").split(",")
val native = File(repo, "native")

val serverBinaries = abis.map { abi ->
    tasks.register<Exec>("server-$abi") {
        workingDir = native
        commandLine("make", "-j${Runtime.getRuntime().availableProcessors() / 2 + 1}", "android", "ANDROID_ABI=$abi")
    }
}
val collectLibs = tasks.register<Sync>("collectLibs") {
    dependsOn(serverBinaries)
    for (abi in abis) from(File(native, "build-android/$abi/libwifilt.so")) { into(abi) }
    into(layout.projectDirectory.dir("build/server/lib"))
}
val webAssets = tasks.register<Exec>("webAssets") {
    workingDir = native
    commandLine("make", "dist-assets", "NO_ADDONS=1", "DIST=build-android")
}
// One zip, not loose files: the packager would strip ".gz" from their names.
val zipAssets = tasks.register<Zip>("zipAssets") {
    dependsOn(webAssets)
    from(File(native, "build-android/assets"))
    archiveFileName = "www.zip"
    destinationDirectory = layout.projectDirectory.dir("build/server/assets")
    isPreserveFileTimestamps = false
    isReproducibleFileOrder = true
}
tasks.named("preBuild") { dependsOn(collectLibs, zipAssets) }
