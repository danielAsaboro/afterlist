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
        buildConfigField("String", "FIREBASE_API_KEY", prop("firebase.apiKey"))
        buildConfigField("String", "FIREBASE_APP_ID", prop("firebase.appId"))
        buildConfigField("String", "FIREBASE_PROJECT_ID", prop("firebase.projectId"))
        buildConfigField("String", "CLOUD_MODEL", "\"gemini-3.5-flash-lite\"")
    }
    buildFeatures { compose = true; buildConfig = true }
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
    implementation(platform("androidx.compose:compose-bom:2026.11.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("com.google.code.gson:gson:2.13.2")
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
}
