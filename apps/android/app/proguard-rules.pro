# Preserve line numbers for anonymized crash reporting
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# LodgeLink Firestore models
-keep @androidx.annotation.Keep class com.magvig.lodgelink.** { *; }
-keep class com.magvig.lodgelink.core.** { *; }

# Firebase Firestore
-keepattributes Signature,*Annotation*,EnclosingMethod,InnerClasses
-keep class com.google.firebase.firestore.** { *; }
-dontwarn com.google.firebase.firestore.**

# WebRTC (org.webrtc + io.getstream)
-keep class org.webrtc.** { *; }
-keep class io.getstream.webrtc.** { *; }
-dontwarn org.webrtc.**
-dontwarn io.getstream.webrtc.**

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
