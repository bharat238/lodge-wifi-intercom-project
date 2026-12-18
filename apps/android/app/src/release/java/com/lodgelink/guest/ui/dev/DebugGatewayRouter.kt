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

/**
 * Release counterpart of the debug gateway router. There is no sandbox in a release build, so
 * every call is delegated straight to the live lodge environment and the dev-only switches are
 * inert. It keeps the same shape as the debug router so the shared ViewModel compiles unchanged.
 */
class DebugGatewayRouter(
    private val liveEnvironment: LiveLodgeEnvironment,
    @Suppress("UNUSED_PARAMETER") mockEnvironment: MockLodgeEnvironment
) : ActivationGateway, CallGateway {

    private val _useMockSandbox = MutableStateFlow(false)
    val useMockSandbox: StateFlow<Boolean> = _useMockSandbox

    private val _customBaseUrl = MutableStateFlow(BuildConfig.BASE_URL.trimEnd('/'))
    val customBaseUrl: StateFlow<String> = _customBaseUrl

    fun setUseMockSandbox(@Suppress("UNUSED_PARAMETER") enabled: Boolean) = Unit

    fun setBaseUrl(@Suppress("UNUSED_PARAMETER") url: String) = Unit

    override suspend fun activate(rawCode: String): ActivationResult =
        liveEnvironment.activate(rawCode)

    override suspend fun checkStayStatus(currentSession: StaySession): StayStatusResult =
        liveEnvironment.checkStayStatus(currentSession)

    override suspend fun logout(currentSession: StaySession?) =
        liveEnvironment.logout(currentSession)

    override fun connectSession(session: StaySession) = liveEnvironment.connectSession(session)

    override fun disconnectSession() = liveEnvironment.disconnectSession()

    override fun observeStayUpdates(): Flow<StayStatusResult> = liveEnvironment.observeStayUpdates()

    override fun observeRequestUpdates(): Flow<Pair<QuickRequestType, QuickRequestStatus>> =
        liveEnvironment.observeRequestUpdates()

    override suspend fun loadLodgeInfo(): LodgeInfo? = liveEnvironment.loadLodgeInfo()

    override fun submitQuickRequest(
        type: QuickRequestType,
        currentSession: StaySession?
    ): Flow<QuickRequestStatus> = liveEnvironment.submitQuickRequest(type, currentSession)

    override fun startCall(): Flow<CallSignal> = liveEnvironment.startCall()

    override suspend fun endCall() = liveEnvironment.endCall()

    override suspend fun setMuted(muted: Boolean) = liveEnvironment.setMuted(muted)

    override suspend fun setSpeaker(speakerOn: Boolean) = liveEnvironment.setSpeaker(speakerOn)

    override suspend fun requestCallback(): Boolean = liveEnvironment.requestCallback()
}
