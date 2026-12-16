package com.lodgelink.guest.ui.dev

import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.data.ActivationGateway
import com.lodgelink.guest.data.CallGateway
import com.lodgelink.guest.data.CallSignal
import com.lodgelink.guest.data.LiveLodgeEnvironment
import com.lodgelink.guest.data.MockLodgeEnvironment
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.merge

class DebugGatewayRouter(
    private val liveEnvironment: LiveLodgeEnvironment,
    val mockEnvironment: MockLodgeEnvironment
) : ActivationGateway, CallGateway {

    private val _useMockSandbox = MutableStateFlow(false)
    val useMockSandbox: StateFlow<Boolean> = _useMockSandbox.asStateFlow()

    private val _customBaseUrl = MutableStateFlow(BuildConfig.BASE_URL.trimEnd('/'))
    val customBaseUrl: StateFlow<String> = _customBaseUrl.asStateFlow()

    private fun activeActivation(): ActivationGateway =
        if (BuildConfig.DEBUG && _useMockSandbox.value) mockEnvironment else liveEnvironment

    private fun activeCall(): CallGateway =
        if (BuildConfig.DEBUG && _useMockSandbox.value) mockEnvironment else liveEnvironment

    fun setUseMockSandbox(enabled: Boolean) {
        if (!BuildConfig.DEBUG) return
        if (_useMockSandbox.value != enabled) {
            liveEnvironment.disconnectSession()
            _useMockSandbox.value = enabled
        }
    }

    fun setBaseUrl(url: String) {
        if (!BuildConfig.DEBUG) return
        val cleaned = url.trim().trimEnd('/')
        if (cleaned.startsWith("https://") || cleaned.startsWith("http://")) {
            _customBaseUrl.value = cleaned
        }
    }

    override suspend fun activate(rawCode: String): ActivationResult =
        activeActivation().activate(rawCode)

    override suspend fun checkStayStatus(currentSession: StaySession): StayStatusResult =
        activeActivation().checkStayStatus(currentSession)

    override suspend fun logout(currentSession: StaySession?) =
        activeActivation().logout(currentSession)

    override fun connectSession(session: StaySession) =
        activeActivation().connectSession(session)

    override fun disconnectSession() {
        liveEnvironment.disconnectSession()
        mockEnvironment.disconnectSession()
    }

    override fun observeStayUpdates(): Flow<StayStatusResult> =
        merge(liveEnvironment.observeStayUpdates(), mockEnvironment.observeStayUpdates())

    override fun observeRequestUpdates(): Flow<Pair<QuickRequestType, QuickRequestStatus>> =
        merge(liveEnvironment.observeRequestUpdates(), mockEnvironment.observeRequestUpdates())

    override suspend fun loadLodgeInfo(): LodgeInfo? = activeActivation().loadLodgeInfo()

    override fun submitQuickRequest(
        type: QuickRequestType,
        currentSession: StaySession?
    ): Flow<QuickRequestStatus> = activeActivation().submitQuickRequest(type, currentSession)

    override fun startCall(): Flow<CallSignal> = activeCall().startCall()

    override suspend fun endCall() = activeCall().endCall()

    override suspend fun setMuted(muted: Boolean) = activeCall().setMuted(muted)

    override suspend fun setSpeaker(speakerOn: Boolean) = activeCall().setSpeaker(speakerOn)

    override suspend fun requestCallback(): Boolean = activeCall().requestCallback()

    fun release() {
        liveEnvironment.release()
    }
}
