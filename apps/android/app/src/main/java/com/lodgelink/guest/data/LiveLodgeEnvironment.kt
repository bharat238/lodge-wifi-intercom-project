package com.lodgelink.guest.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.merge

class LiveLodgeEnvironment(
    appContext: Context,
    private val baseUrlProvider: () -> String = { BuildConfig.BASE_URL.trimEnd('/') },
    private val clockMillis: () -> Long = { System.currentTimeMillis() },
    private val deviceIdProvider: () -> String = { java.util.UUID.randomUUID().toString() }
) : ActivationGateway, CallGateway {

    private val apiUnauthorisedUpdates = MutableSharedFlow<StayStatusResult>(extraBufferCapacity = 4)

    private val apiClient = LodgeApiClient(
        baseUrlProvider = baseUrlProvider,
        onUnauthorisedDetected = {
            apiUnauthorisedUpdates.tryEmit(StayStatusResult.Unauthorised)
        },
        clockMillis = clockMillis
    )

    private val socketWebRtcClient = LodgeSocketWebRtcClient(
        appContext = appContext,
        baseUrlProvider = baseUrlProvider,
        clockMillis = clockMillis
    )

    override suspend fun activate(rawCode: String): ActivationResult {
        val result = apiClient.activate(rawCode, deviceIdProvider())
        if (result is ActivationResult.Success) {
            socketWebRtcClient.connect(result.session.guestToken, result.session)
        }
        return result
    }

    override suspend fun checkStayStatus(currentSession: StaySession): StayStatusResult {
        return apiClient.checkStayStatus(currentSession)
    }

    override suspend fun logout(currentSession: StaySession?) {
        val token = currentSession?.guestToken.orEmpty()
        socketWebRtcClient.disconnect()
        apiClient.logout(token)
    }

    override fun connectSession(session: StaySession) {
        if (session.guestToken.isNotBlank()) {
            socketWebRtcClient.connect(session.guestToken, session)
        }
    }

    override fun disconnectSession() {
        socketWebRtcClient.disconnect()
    }

    override fun observeStayUpdates(): Flow<StayStatusResult> =
        merge(apiUnauthorisedUpdates, socketWebRtcClient.observeStayUpdates())

    override fun observeRequestUpdates(): Flow<Pair<QuickRequestType, QuickRequestStatus>> =
        socketWebRtcClient.observeRequestUpdates()

    override suspend fun loadLodgeInfo(): LodgeInfo? = apiClient.fetchLodgeInfo()

    override fun submitQuickRequest(
        type: QuickRequestType,
        currentSession: StaySession?
    ): Flow<QuickRequestStatus> {
        return apiClient.submitQuickRequest(type, currentSession?.guestToken.orEmpty())
    }

    override fun startCall(): Flow<CallSignal> = socketWebRtcClient.startCall()

    override suspend fun endCall() {
        socketWebRtcClient.endCall()
    }

    override suspend fun setMuted(muted: Boolean) {
        socketWebRtcClient.setMuted(muted)
    }

    override suspend fun setSpeaker(speakerOn: Boolean) {
        socketWebRtcClient.setSpeaker(speakerOn)
    }

    override suspend fun requestCallback(): Boolean {
        return socketWebRtcClient.requestCallback()
    }

    fun release() {
        socketWebRtcClient.release()
    }
}

class NetworkMonitor(context: Context) {
    private val connectivityManager =
        context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager

    private val _isOffline = MutableStateFlow(computeIsOffline())
    val isOffline: StateFlow<Boolean> = _isOffline.asStateFlow()

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            _isOffline.value = computeIsOffline()
        }

        override fun onLost(network: Network) {
            _isOffline.value = computeIsOffline()
        }

        override fun onCapabilitiesChanged(
            network: Network,
            networkCapabilities: NetworkCapabilities
        ) {
            _isOffline.value = computeIsOffline()
        }
    }

    init {
        runCatching {
            connectivityManager?.registerDefaultNetworkCallback(networkCallback)
        }
    }

    fun refresh(): Boolean {
        val offline = computeIsOffline()
        _isOffline.value = offline
        return offline
    }

    private fun computeIsOffline(): Boolean {
        val cm = connectivityManager ?: return false
        val activeNetwork = cm.activeNetwork ?: return true
        val caps = cm.getNetworkCapabilities(activeNetwork) ?: return true
        val hasTransport = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        return !hasTransport
    }

    fun stop() {
        runCatching {
            connectivityManager?.unregisterNetworkCallback(networkCallback)
        }
    }
}
