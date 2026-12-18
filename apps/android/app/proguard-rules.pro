# R8 / ProGuard keep rules for the LodgeLink guest app release build.

# Keep line numbers for readable crash reports, hide the original source file name.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# --- Socket.IO client -------------------------------------------------------
# The client reflects on its own classes and builds packet names at runtime.
-keep class io.socket.** { *; }
-dontwarn io.socket.**
-keep class org.json.** { *; }

# --- WebRTC (stream-webrtc-android / org.webrtc) ----------------------------
# JNI native code looks up Java methods by name, so the whole package must survive.
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
-keepclassmembers class org.webrtc.** { *; }

# --- OkHttp --------------------------------------------------------------
# OkHttp ships optional platform integrations that are absent at runtime.
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# --- kotlinx.coroutines ----------------------------------------------------
-dontwarn kotlinx.coroutines.**
