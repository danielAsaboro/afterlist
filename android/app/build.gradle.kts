import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Firebase web-style config read from local.properties (gitignored). Without it the app is on-device only.
val local = Properties().apply { rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }
fun prop(k: String) = "\"${local.getProperty(k, "")}\""

android {
    namespace = "app.afterlist"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "app.afterlist"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "FIREBASE_API_KEY", prop("firebase.apiKey"))
        buildConfigField("String", "FIREBASE_APP_ID", prop("firebase.appId"))
        buildConfigField("String", "FIREBASE_PROJECT_ID", prop("firebase.projectId"))
        // Gemini Nano phones are all 64-bit ARM; x86_64 is for the emulator. Keeps MediaPipe's native code to two copies.
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
        buildConfigField("String", "CLOUD_MODEL", "\"gemini-3.5-flash-lite\"")
    }
    buildTypes {
        // One shared App Check debug token for testers' sideloaded debug APKs, from local.properties
        // (`firebase.appCheckDebugToken`, never committed). The SDK reads R.string.firebase_app_check_debug_token
        // in debuggable builds only. Revoke the token in the Firebase console when testing ends.
        getByName("debug") {
            local.getProperty("firebase.appCheckDebugToken")?.takeIf { it.isNotBlank() }?.let {
                resValue("string", "firebase_app_check_debug_token", it)
            }
        }
    }
    buildFeatures { compose = true; buildConfig = true; resValues = true }
    // The detector and embedder models are shared with the web app; the web-only runtime is left out.
    sourceSets.getByName("main").assets.directories.add("../../public/mediapipe")
    androidResources {
        ignoreAssetsPatterns += "!vision_wasm_*"
        noCompress += "tflite"
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}

kotlin {
    jvmToolchain(21)
    compilerOptions { optIn.add("com.google.firebase.ai.type.PublicPreviewAPI") }
}

dependencies {
    implementation("com.google.firebase:firebase-ai:18.2.0")
    implementation("com.google.firebase:firebase-ai-ondevice:16.0.0-beta08")
    implementation("com.google.firebase:firebase-appcheck-playintegrity:20.1.0")
    implementation("com.google.firebase:firebase-appcheck-debug:20.1.0")
    implementation("com.google.firebase:firebase-config:24.0.1")
    implementation(platform("androidx.compose:compose-bom:2026.11.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("com.google.code.gson:gson:2.13.2")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
    implementation("com.google.mediapipe:tasks-vision:1.2.3")
    testImplementation("junit:junit:4.13.2")
    // Real org.json for JVM tests of reply parsing (android.jar only has stubs).
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
}
