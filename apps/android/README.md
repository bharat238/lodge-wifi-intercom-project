# LodgeLink guest app (Android)

Native Android guest app for LodgeLink. Guests activate their stay with the code on their
key card or QR, see their room and WiFi token, send quick requests and call reception over
WebRTC. It runs against the lodge server on the local network and works without internet.

## Modules

- `app/` — the application module (Kotlin + Jetpack Compose).

## Build

Prerequisites: JDK 17+ and an Android SDK (compileSdk 36, minSdk 28).

Server base URL is read at build time from `LODGELINK_BASE_URL` and defaults to
`https://lodge.lan`:

    ./gradlew assembleDebug
    LODGELINK_BASE_URL=https://lodge.lan ./gradlew assembleRelease

Release builds need a signing key supplied purely through environment variables; no keystore
or password is committed:

    KEYSTORE_PATH  STORE_PASSWORD  KEY_ALIAS  KEY_PASSWORD

Release is minified (R8) with resource shrinking, is not debuggable, and ships ABI splits for
`arm64-v8a` and `armeabi-v7a`.

## TLS

The app is HTTPS-only (`cleartextTrafficPermitted="false"`) and trusts the Android system CAs
plus the lodge's internal CA shipped at `app/src/main/res/raw/lodge_ca.pem`. See
`app/README-lodge-ca.md` for how to install the real CA. Never commit a private key.

## Tests

Unit tests run on the JVM and load the shared guest contract fixtures from
`packages/shared/fixtures/guest`:

    ./gradlew testDebugUnitTest
