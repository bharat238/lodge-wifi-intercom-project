import com.google.gms.googleservices.GoogleServicesPlugin.MissingGoogleServicesStrategy
import java.util.Properties

plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
  alias(libs.plugins.google.devtools.ksp)
  alias(libs.plugins.secrets)
  alias(libs.plugins.google.services)
}

android {
  namespace = "com.example"
  compileSdk { version = release(37) { minorApiLevel = 0 } }

  defaultConfig {
    applicationId = "com.magvig.lodgelink"
    minSdk = 29
    targetSdk = 37
    versionCode = 1
    versionName = "1.0"

    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

    // Secrets Gradle Plugin 2.0.1 emits invalid Java (`= ;`) for empty values in .env.example.
    // Load TURN_* from .env first, then System.getenv, then .env.example, with safe string escaping.
    val localEnvProps = Properties().apply {
      val localFile = rootProject.file(".env")
      if (localFile.isFile) localFile.inputStream().use { load(it) }
    }
    val exampleEnvProps = Properties().apply {
      val defaultFile = rootProject.file(".env.example")
      if (defaultFile.isFile) defaultFile.inputStream().use { load(it) }
    }
    fun resolveTurnValue(key: String): String {
      val fromLocal = localEnvProps.getProperty(key)?.trim()?.removeSurrounding("\"")
      if (!fromLocal.isNullOrBlank()) return fromLocal
      val fromSystem = System.getenv(key)?.trim()?.removeSurrounding("\"")
      if (!fromSystem.isNullOrBlank()) return fromSystem
      val fromExample = exampleEnvProps.getProperty(key)?.trim()?.removeSurrounding("\"")
      if (!fromExample.isNullOrBlank()) return fromExample
      return ""
    }
    fun quoteLiteral(value: String): String {
      val escaped = value.replace("\\", "\\\\").replace("\"", "\\\"")
      return "\"$escaped\""
    }
    val turnUrl = resolveTurnValue("TURN_URL")
    val turnUsername = resolveTurnValue("TURN_USERNAME")
    val turnCredential = resolveTurnValue("TURN_CREDENTIAL")
    val turnConfigured = turnUrl.isNotBlank() && turnUsername.isNotBlank() && turnCredential.isNotBlank()
    println("TURN configured: $turnConfigured")
    buildConfigField("String", "TURN_URL", quoteLiteral(turnUrl))
    buildConfigField("String", "TURN_USERNAME", quoteLiteral(turnUsername))
    buildConfigField("String", "TURN_CREDENTIAL", quoteLiteral(turnCredential))
  }

  // Do not remove or modify these signingConfigs. They are necessary for building, installing,
  // and updating Android apps in AI Studio.
  signingConfigs {
    create("release") {
      val keystorePath = System.getenv("KEYSTORE_PATH") ?: "${rootDir}/my-upload-key.jks"
      storeFile = file(keystorePath)
      storePassword = System.getenv("STORE_PASSWORD")
      keyAlias = "upload"
      keyPassword = System.getenv("KEY_PASSWORD")
    }
    create("debugConfig") {
      storeFile = file("${rootDir}/debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
  }

  buildTypes {
    release {
      isCrunchPngs = false
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      // Do not remove or modify this signingConfig assignment. It is necessary for Android apps in
      // AI Studio.
      signingConfig = signingConfigs.getByName("release")
    }
    debug {
      // Do not remove or modify this signingConfig assignment. It is necessary for Android apps in
      // AI Studio.
      signingConfig = signingConfigs.getByName("debugConfig")
    }
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_11
    targetCompatibility = JavaVersion.VERSION_11
  }
  buildFeatures {
    compose = true
    buildConfig = true
  }
  testOptions { unitTests { isIncludeAndroidResources = true } }
  dependenciesInfo {
    includeInApk = false
    includeInBundle = true
  }
}

// Configure the Secrets Gradle Plugin to use .env and .env.example files
// to match the convention used in Web projects.
secrets {
  propertiesFileName = ".env"
  defaultPropertiesFileName = ".env.example"
  ignoreList.add("FIREBASE_APPCHECK_DEBUG_TOKEN")
  ignoreList.add("TURN_URL")
  ignoreList.add("TURN_USERNAME")
  ignoreList.add("TURN_CREDENTIAL")
}

googleServices { missingGoogleServicesStrategy = MissingGoogleServicesStrategy.WARN }

dependencies {
  implementation(platform(libs.androidx.compose.bom))
  implementation(platform(libs.firebase.bom))
  implementation(libs.androidx.activity.compose)
  implementation(libs.androidx.compose.material.icons.core)
  implementation(libs.androidx.compose.material.icons.extended)
  implementation(libs.androidx.compose.material3)
  implementation(libs.androidx.compose.ui)
  implementation(libs.androidx.compose.ui.graphics)
  implementation(libs.androidx.compose.ui.tooling.preview)
  implementation(libs.androidx.core.ktx)
  implementation(libs.androidx.datastore.preferences)
  implementation(libs.androidx.lifecycle.runtime.compose)
  implementation(libs.androidx.lifecycle.runtime.ktx)
  implementation(libs.androidx.lifecycle.viewmodel.compose)
  // Firebase Authentication & Cloud Firestore (Spark plan)
  implementation(libs.firebase.auth)
  implementation(libs.firebase.firestore)
  // WebRTC audio intercom
  implementation(libs.stream.webrtc.android)
  // Coroutines & HTTP client for ServerClock HEAD request
  implementation(libs.kotlinx.coroutines.android)
  implementation(libs.kotlinx.coroutines.core)
  implementation(libs.okhttp)
  // Unused template dependencies commented out to keep APK compact:
  // implementation(libs.androidx.room.ktx)
  // implementation(libs.androidx.room.runtime)
  // implementation(libs.converter.moshi)
  // implementation(libs.firebase.ai)
  // implementation(libs.firebase.appcheck.recaptcha)
  // implementation(libs.firebase.appcheck.debug)
  // implementation(libs.logging.interceptor)
  // implementation(libs.moshi.kotlin)
  // implementation(libs.retrofit)
  // "ksp"(libs.androidx.room.compiler)
  // "ksp"(libs.moshi.kotlin.codegen)
  testImplementation(libs.androidx.compose.ui.test.junit4)
  testImplementation(libs.androidx.core)
  testImplementation(libs.androidx.junit)
  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  testImplementation(libs.robolectric)
  androidTestImplementation(platform(libs.androidx.compose.bom))
  androidTestImplementation(libs.androidx.compose.ui.test.junit4)
  androidTestImplementation(libs.androidx.espresso.core)
  androidTestImplementation(libs.androidx.junit)
  androidTestImplementation(libs.androidx.runner)
  debugImplementation(libs.androidx.compose.ui.test.manifest)
  debugImplementation(libs.androidx.compose.ui.tooling)
}
