package com.magvig.lodgelink.di

import android.content.Context
import com.example.BuildConfig
import com.magvig.lodgelink.call.AndroidAudioController
import com.magvig.lodgelink.call.CallEngine
import com.magvig.lodgelink.call.FirestoreCallSignalling
import com.magvig.lodgelink.call.RealWebRtcAdapter
import com.magvig.lodgelink.core.TurnConfig
import com.magvig.lodgelink.data.ConnectivityMonitor
import com.magvig.lodgelink.data.EncryptedStayStore
import com.magvig.lodgelink.data.FirebaseConfigDetector
import com.magvig.lodgelink.data.FirebaseConfigState
import com.magvig.lodgelink.data.FirebaseLodgeRepository
import com.magvig.lodgelink.data.LodgeRepository
import com.magvig.lodgelink.data.ServerClock
import com.magvig.lodgelink.wifi.WifiAutoConnector
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * Simple manual service locator for LodgeLink.
 * Keeps Firebase instances uninitialized when google-services.json holds the placeholder project ID.
 */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val callSignallingScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val firebaseConfig: FirebaseConfigState = FirebaseConfigDetector.detect(appContext)
    val stayStore: EncryptedStayStore = EncryptedStayStore(appContext)
    val connectivityMonitor: ConnectivityMonitor = ConnectivityMonitor(appContext)
    val wifiConnector: WifiAutoConnector = WifiAutoConnector(appContext)
    val serverClock: ServerClock = ServerClock(projectIdProvider = { firebaseConfig.projectId })

    // Optional TURN server configuration injected via Secrets Gradle Plugin (.env / .env.example).
    val turnConfig: TurnConfig = TurnConfig(
        url = BuildConfig.TURN_URL,
        username = BuildConfig.TURN_USERNAME,
        credential = BuildConfig.TURN_CREDENTIAL,
    )

    val repository: LodgeRepository by lazy {
        FirebaseLodgeRepository()
    }

    val callEngine: CallEngine by lazy {
        CallEngine(
            signalling = FirestoreCallSignalling(repository),
            peerConnectionFactory = { RealWebRtcAdapter(appContext, turnConfig) },
            audioController = AndroidAudioController(appContext),
            scope = appScope,
            signallingScope = callSignallingScope,
            nowMs = { serverClock.nowMs() },
        )
    }
}
