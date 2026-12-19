package com.lodgelink.guest.ui

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.data.ActivationGateway
import com.lodgelink.guest.data.CallGateway
import com.lodgelink.guest.data.CallSignal
import com.lodgelink.guest.data.EncryptedStayStorage
import com.lodgelink.guest.data.LiveLodgeEnvironment
import com.lodgelink.guest.data.MockCallOutcome
import com.lodgelink.guest.data.MockLodgeEnvironment
import com.lodgelink.guest.data.NetworkMonitor
import com.lodgelink.guest.data.StaySessionStorage
import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.ActivationUiState
import com.lodgelink.guest.model.AppScreen
import com.lodgelink.guest.model.CallError
import com.lodgelink.guest.model.CallUiState
import com.lodgelink.guest.model.HomeUiState
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StayCodeFormatter
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.dev.DebugGatewayRouter
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class LodgeViewModel(
    application: Application,
    private val storage: StaySessionStorage,
    private val activationGateway: ActivationGateway,
    private val callGateway: CallGateway,
    private val mockEnvironment: MockLodgeEnvironment?,
    private val clockMillis: () -> Long = { System.currentTimeMillis() },
    enableBackgroundWatcher: Boolean = true,
    private val networkMonitor: NetworkMonitor? = null,
    private val debugRouter: DebugGatewayRouter? = null,
    private val liveEnvironmentToRelease: LiveLodgeEnvironment? = null
) : AndroidViewModel(application) {

    constructor(application: Application) : this(
        application = application,
        bundle = createDefaultBundle(application)
    )

    private class GatewayBundle(
        val storage: StaySessionStorage,
        val activationGateway: ActivationGateway,
        val callGateway: CallGateway,
        val mockEnvironment: MockLodgeEnvironment?,
        val networkMonitor: NetworkMonitor,
        val debugRouter: DebugGatewayRouter?,
        val liveEnvironment: LiveLodgeEnvironment
    )

    private constructor(
        application: Application,
        bundle: GatewayBundle
    ) : this(
        application = application,
        storage = bundle.storage,
        activationGateway = bundle.activationGateway,
        callGateway = bundle.callGateway,
        mockEnvironment = bundle.mockEnvironment,
        networkMonitor = bundle.networkMonitor,
        debugRouter = bundle.debugRouter,
        liveEnvironmentToRelease = bundle.liveEnvironment
    )

    private val _screen = MutableStateFlow<AppScreen>(AppScreen.Activation)
    val screen: StateFlow<AppScreen> = _screen.asStateFlow()

    private val _codeInput = MutableStateFlow("")
    val codeInput: StateFlow<String> = _codeInput.asStateFlow()

    private val _activationUiState = MutableStateFlow<ActivationUiState>(ActivationUiState.Idle)
    val activationUiState: StateFlow<ActivationUiState> = _activationUiState.asStateFlow()

    private val _cameraPermissionDeniedMessage = MutableStateFlow<String?>(null)
    val cameraPermissionDeniedMessage: StateFlow<String?> = _cameraPermissionDeniedMessage.asStateFlow()

    private val _showQrScanner = MutableStateFlow(false)
    val showQrScanner: StateFlow<Boolean> = _showQrScanner.asStateFlow()

    private val _homeUiState = MutableStateFlow<HomeUiState>(HomeUiState.Loading)
    val homeUiState: StateFlow<HomeUiState> = _homeUiState.asStateFlow()

    private val _callUiState = MutableStateFlow<CallUiState>(CallUiState.Idle)
    val callUiState: StateFlow<CallUiState> = _callUiState.asStateFlow()

    private val _homeCallError = MutableStateFlow<CallError?>(null)
    val homeCallError: StateFlow<CallError?> = _homeCallError.asStateFlow()

    private val _isOffline = MutableStateFlow(networkMonitor?.isOffline?.value ?: false)
    val isOffline: StateFlow<Boolean> = _isOffline.asStateFlow()

    private val _quickRequests = MutableStateFlow(initialQuickRequests())
    val quickRequests: StateFlow<Map<QuickRequestType, QuickRequestStatus>> = _quickRequests.asStateFlow()

    private val _isCallMinimized = MutableStateFlow(false)
    val isCallMinimized: StateFlow<Boolean> = _isCallMinimized.asStateFlow()

    private val _callbackRequested = MutableStateFlow(false)
    val callbackRequested: StateFlow<Boolean> = _callbackRequested.asStateFlow()

    private val _checkoutWarningDismissed = MutableStateFlow(false)
    val checkoutWarningDismissed: StateFlow<Boolean> = _checkoutWarningDismissed.asStateFlow()

    private val _lodgeInfo = MutableStateFlow(EMPTY_LODGE_INFO)
    val lodgeInfo: StateFlow<LodgeInfo> = _lodgeInfo.asStateFlow()

    private val _themeMode = MutableStateFlow(ThemeMode.SYSTEM)
    val themeMode: StateFlow<ThemeMode> = _themeMode.asStateFlow()

    private val _currentTimeMillis = MutableStateFlow(clockMillis())
    val currentTimeMillis: StateFlow<Long> = _currentTimeMillis.asStateFlow()

    /** Check-in time reported by the server with 403 NOT_YET_CHECKED_IN, for the not-started screen. */
    private val _notYetCheckedInCheckInAt = MutableStateFlow<Long?>(null)
    val notYetCheckedInCheckInAt: StateFlow<Long?> = _notYetCheckedInCheckInAt.asStateFlow()

    val debugUseMockSandbox: StateFlow<Boolean> =
        debugRouter?.useMockSandbox ?: MutableStateFlow(false)
    val debugBaseUrl: StateFlow<String> =
        debugRouter?.customBaseUrl ?: MutableStateFlow(BuildConfig.BASE_URL)

    private var activeSession: StaySession? = null
    private var callJob: Job? = null
    private var callTimerJob: Job? = null
    private var callTimeoutJob: Job? = null
    private val quickRequestJobs = mutableMapOf<QuickRequestType, Job>()
    private var isMutedState = false
    private var isSpeakerState = false
    private var connectedSeconds = 0

    // Offset between the server clock and this phone, learned from `serverTime` in guest responses.
    // The countdown uses serverNow() so a wrong phone clock can never end or extend a stay.
    private var serverTimeOffsetMillis = 0L

    private fun serverNow(): Long = clockMillis() + serverTimeOffsetMillis

    private fun applyServerTime(serverTimeMillis: Long?) {
        if (serverTimeMillis != null) {
            serverTimeOffsetMillis = serverTimeMillis - clockMillis()
        }
    }

    init {
        initializeFromStorage()
        refreshLodgeInfo()
        observeStayUpdates()
        observeRequestUpdates()
        observeConnectivity()
        if (enableBackgroundWatcher) {
            startCheckoutWatcher()
        }
    }

    /** Loads the lodge name, Wi-Fi SSID and help text from GET /api/guest/lodge-info. */
    private fun refreshLodgeInfo() {
        viewModelScope.launch {
            activationGateway.loadLodgeInfo()?.let { info ->
                _lodgeInfo.value = info
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        networkMonitor?.stop()
        liveEnvironmentToRelease?.release()
        activationGateway.disconnectSession()
    }

    private fun initialQuickRequests(): Map<QuickRequestType, QuickRequestStatus> {
        return QuickRequestType.entries.associateWith { QuickRequestStatus.Idle }
    }

    private fun initializeFromStorage() {
        _currentTimeMillis.value = serverNow()
        val saved = storage.loadSession()
        if (saved != null) {
            // The server is the only authority on the stay window. Restore and refresh; never
            // end a stay from the phone clock.
            activeSession = saved
            activationGateway.connectSession(saved)
            _screen.value = AppScreen.Home
            _homeUiState.value = HomeUiState.Ready(
                session = saved,
                isOffline = _isOffline.value,
                quickRequests = _quickRequests.value
            )
            refreshStayStatus()
        } else if (storage.isStayEnded()) {
            _screen.value = AppScreen.StayEnded
            _homeUiState.value = HomeUiState.NoActiveStay
        } else {
            _screen.value = AppScreen.Activation
            _homeUiState.value = HomeUiState.NoActiveStay
        }
    }

    private fun observeStayUpdates() {
        viewModelScope.launch {
            activationGateway.observeStayUpdates().collect { status ->
                handleStayStatusResult(status)
            }
        }
    }

    private fun observeRequestUpdates() {
        viewModelScope.launch {
            activationGateway.observeRequestUpdates().collect { (type, status) ->
                val updated = _quickRequests.value.toMutableMap()
                updated[type] = status
                _quickRequests.value = updated
                syncQuickRequestsToHome()
            }
        }
    }

    private fun observeConnectivity() {
        val monitor = networkMonitor ?: return
        viewModelScope.launch {
            monitor.isOffline.collect { offline ->
                if (BuildConfig.DEBUG && debugRouter?.useMockSandbox?.value == true) {
                    return@collect
                }
                _isOffline.value = offline
                val ready = _homeUiState.value as? HomeUiState.Ready
                if (ready != null) {
                    _homeUiState.value = ready.copy(isOffline = offline)
                }
                if (offline &&
                    _callUiState.value !is CallUiState.Idle &&
                    _callUiState.value !is CallUiState.Failed
                ) {
                    stopCallJobs()
                    viewModelScope.launch { callGateway.endCall() }
                    _isCallMinimized.value = false
                    _callUiState.value = CallUiState.Failed(CallError.Offline)
                    _screen.value = AppScreen.Calling
                }
            }
        }
    }

    private fun startCheckoutWatcher() {
        viewModelScope.launch {
            while (isActive) {
                delay(STAY_POLL_INTERVAL_MS)
                _currentTimeMillis.value = serverNow()
                pollStayStatus()
            }
        }
    }

    fun onAppResumed() {
        _currentTimeMillis.value = serverNow()
        val session = activeSession ?: storage.loadSession()
        if (session != null && _screen.value != AppScreen.StayEnded) {
            activationGateway.connectSession(session)
            refreshStayStatus()
        }
    }

    /** Asks the server whether the stay is still valid. Never decides from the phone clock. */
    fun pollStayStatus() {
        refreshStayStatus()
    }

    fun onCodeChanged(raw: String) {
        val normalized = StayCodeFormatter.normalize(raw)
        _codeInput.value = normalized
        if (_activationUiState.value is ActivationUiState.Error) {
            _activationUiState.value = ActivationUiState.Idle
        }
    }

    fun clearActivationError() {
        if (_activationUiState.value is ActivationUiState.Error) {
            _activationUiState.value = ActivationUiState.Idle
        }
        _cameraPermissionDeniedMessage.value = null
    }

    fun onScanQrClicked(hasCameraPermission: Boolean) {
        _cameraPermissionDeniedMessage.value = null
        if (hasCameraPermission) {
            _showQrScanner.value = true
        }
    }

    fun onCameraPermissionResult(granted: Boolean) {
        if (granted) {
            _cameraPermissionDeniedMessage.value = null
            _showQrScanner.value = true
        } else {
            _showQrScanner.value = false
            _cameraPermissionDeniedMessage.value =
                "Camera access is off. Open Settings to allow camera scanning, or type your code below."
        }
    }

    fun dismissQrScanner() {
        _showQrScanner.value = false
    }

    fun onQrCodeScanned(rawPayload: String) {
        val extracted = StayCodeFormatter.extractFromQrPayload(rawPayload) ?: return
        _showQrScanner.value = false
        _codeInput.value = extracted
        submitActivationCode(extracted)
    }

    fun onDeepLinkIntent(uri: Uri?) {
        val extracted = StayCodeFormatter.extractFromDeepLink(uri) ?: return
        val existing = activeSession ?: storage.loadSession()
        // If a stay is already on this phone, let the server refresh it instead of re-activating.
        if (existing != null && !storage.isStayEnded()) {
            return
        }
        _codeInput.value = extracted
        _screen.value = AppScreen.Activation
        submitActivationCode(extracted)
    }

    fun submitActivationCode(codeOverride: String? = null) {
        if (_activationUiState.value is ActivationUiState.Loading) return

        val candidate = StayCodeFormatter.normalize(codeOverride ?: _codeInput.value)
        if (!StayCodeFormatter.isValidLength(candidate)) {
            _activationUiState.value = ActivationUiState.Error(ActivationError.InvalidCode)
            return
        }

        _activationUiState.value = ActivationUiState.Loading
        viewModelScope.launch {
            val result = withTimeoutOrNull(LOADING_TIMEOUT_MS) {
                activationGateway.activate(candidate)
            } ?: ActivationResult.Failure(ActivationError.Generic)

            when (result) {
                is ActivationResult.Success -> {
                    applyServerTime(result.serverTimeMillis)
                    _currentTimeMillis.value = serverNow()
                    storage.clearStayEnded()
                    storage.markCodeUsed(result.session.activationCodeHash)
                    storage.saveSession(result.session)
                    activeSession = result.session
                    activationGateway.connectSession(result.session)
                    _activationUiState.value = ActivationUiState.Idle
                    _cameraPermissionDeniedMessage.value = null
                    _homeCallError.value = null
                    _callbackRequested.value = false
                    _checkoutWarningDismissed.value = false
                    _notYetCheckedInCheckInAt.value = null
                    _quickRequests.value = initialQuickRequests()
                    _homeUiState.value = HomeUiState.Ready(
                        session = result.session,
                        isOffline = _isOffline.value,
                        quickRequests = _quickRequests.value
                    )
                    _screen.value = AppScreen.Home
                }

                is ActivationResult.NotYetCheckedIn -> {
                    _activationUiState.value = ActivationUiState.Idle
                    _notYetCheckedInCheckInAt.value = result.checkInAtMillis
                    _homeUiState.value = HomeUiState.NoActiveStay
                    _screen.value = AppScreen.NotYetCheckedIn
                }

                ActivationResult.StayEnded -> {
                    _activationUiState.value = ActivationUiState.Idle
                    storage.markStayEnded()
                    _notYetCheckedInCheckInAt.value = null
                    _homeUiState.value = HomeUiState.NoActiveStay
                    _screen.value = AppScreen.StayEnded
                }

                is ActivationResult.Failure -> {
                    _activationUiState.value = ActivationUiState.Error(result.error)
                }
            }
        }
    }

    fun refreshStayStatus() {
        val session = activeSession ?: storage.loadSession()
        if (session == null) {
            if (storage.isStayEnded()) {
                _screen.value = AppScreen.StayEnded
            } else if (_screen.value != AppScreen.NotYetCheckedIn) {
                _homeUiState.value = HomeUiState.NoActiveStay
            }
            return
        }
        _currentTimeMillis.value = serverNow()

        viewModelScope.launch {
            val result = withTimeoutOrNull(LOADING_TIMEOUT_MS) {
                activationGateway.checkStayStatus(session)
            } ?: StayStatusResult.Error

            handleStayStatusResult(result)
        }
    }

    private fun handleStayStatusResult(status: StayStatusResult) {
        when (status) {
            is StayStatusResult.Active -> {
                applyServerTime(status.serverTimeMillis)
                _currentTimeMillis.value = serverNow()
                _isOffline.value = false
                activeSession = status.session
                storage.saveSession(status.session)

                if (status.syncedRequests != null) {
                    _quickRequests.value = QuickRequestType.entries.associateWith { type ->
                        status.syncedRequests[type] ?: QuickRequestStatus.Idle
                    }
                }

                val previousReady = _homeUiState.value as? HomeUiState.Ready
                _homeUiState.value = HomeUiState.Ready(
                    session = status.session,
                    isOffline = false,
                    stayExtendedNotice = status.wasExtended || (previousReady?.stayExtendedNotice == true),
                    callEndedNotice = previousReady?.callEndedNotice == true,
                    quickRequests = _quickRequests.value
                )
                _notYetCheckedInCheckInAt.value = null
                if (_screen.value == AppScreen.NotYetCheckedIn || _screen.value == AppScreen.Activation) {
                    _screen.value = AppScreen.Home
                }
                if (_homeCallError.value == CallError.Offline) {
                    _homeCallError.value = null
                }
            }

            is StayStatusResult.NotYetCheckedIn -> {
                // Server says the stay has not started. Show only the not-started screen.
                _notYetCheckedInCheckInAt.value = status.checkInAtMillis
                _homeUiState.value = HomeUiState.NoActiveStay
                _screen.value = AppScreen.NotYetCheckedIn
            }

            is StayStatusResult.Offline -> {
                _isOffline.value = true
                val session = activeSession ?: storage.loadSession()
                if (session != null) {
                    _homeUiState.value = HomeUiState.Ready(
                        session = session,
                        isOffline = true,
                        stayExtendedNotice = (_homeUiState.value as? HomeUiState.Ready)?.stayExtendedNotice == true,
                        callEndedNotice = false,
                        quickRequests = _quickRequests.value
                    )
                }
                if (_callUiState.value !is CallUiState.Idle && _callUiState.value !is CallUiState.Failed) {
                    stopCallJobs()
                    _isCallMinimized.value = false
                    _callUiState.value = CallUiState.Failed(CallError.Offline)
                    _screen.value = AppScreen.Calling
                }
            }

            StayStatusResult.CheckedOut, StayStatusResult.Unauthorised -> {
                endStayAndWipe(activeSession ?: storage.loadSession())
            }

            StayStatusResult.Error -> {
                if (activeSession != null) {
                    _homeUiState.value = HomeUiState.Error("Could not refresh your stay. Try again.")
                } else {
                    _homeUiState.value = HomeUiState.NoActiveStay
                }
            }
        }
    }

    fun submitQuickRequest(type: QuickRequestType) {
        val current = _quickRequests.value[type] ?: QuickRequestStatus.Idle
        if (current !is QuickRequestStatus.Idle) return

        val session = activeSession ?: storage.loadSession() ?: return
        quickRequestJobs[type]?.cancel()
        quickRequestJobs[type] = viewModelScope.launch {
            activationGateway.submitQuickRequest(type, session).collect { status ->
                val updated = _quickRequests.value.toMutableMap()
                updated[type] = status
                _quickRequests.value = updated
                syncQuickRequestsToHome()
            }
        }
    }

    private fun syncQuickRequestsToHome() {
        val current = _homeUiState.value as? HomeUiState.Ready ?: return
        _homeUiState.value = current.copy(quickRequests = _quickRequests.value)
    }

    fun dismissCheckoutWarning() {
        _checkoutWarningDismissed.value = true
    }

    fun dismissCallbackBanner() {
        _callbackRequested.value = false
    }

    fun dismissStayExtendedNotice() {
        val current = _homeUiState.value as? HomeUiState.Ready ?: return
        _homeUiState.value = current.copy(stayExtendedNotice = false)
    }

    fun dismissHomeCallError() {
        _homeCallError.value = null
    }

    fun signOut() {
        val previousSession = activeSession ?: storage.loadSession()
        stopCallJobs()
        quickRequestJobs.values.forEach { it.cancel() }
        quickRequestJobs.clear()
        viewModelScope.launch {
            callGateway.endCall()
            activationGateway.logout(previousSession)
        }
        storage.clearSession()
        storage.clearStayEnded()
        activeSession = null
        _isCallMinimized.value = false
        _callbackRequested.value = false
        _checkoutWarningDismissed.value = false
        _quickRequests.value = initialQuickRequests()
        _codeInput.value = ""
        _activationUiState.value = ActivationUiState.Idle
        _homeCallError.value = null
        _homeUiState.value = HomeUiState.NoActiveStay
        _screen.value = AppScreen.Activation
    }

    fun startReceptionCall(hasAudioPermission: Boolean) {
        if (_callUiState.value is CallUiState.Ringing ||
            _callUiState.value is CallUiState.Connecting ||
            _callUiState.value is CallUiState.Connected ||
            _callUiState.value is CallUiState.Reconnecting
        ) {
            restoreMinimizedCall()
            return
        }
        val session = activeSession ?: storage.loadSession() ?: return

        if (!hasAudioPermission) {
            _homeCallError.value = CallError.MicrophoneOff
            return
        }

        val networkOffline = if (BuildConfig.DEBUG && debugRouter?.useMockSandbox?.value == true) {
            _isOffline.value
        } else {
            _isOffline.value || (networkMonitor?.refresh() == true)
        }
        if (networkOffline) {
            _isOffline.value = true
            _homeCallError.value = CallError.Offline
            return
        }

        activationGateway.connectSession(session)

        _homeCallError.value = null
        _callbackRequested.value = false
        _isCallMinimized.value = false
        clearCallEndedBanner()
        isMutedState = false
        isSpeakerState = false
        connectedSeconds = 0
        // Show Connecting until the server confirms the call with call:ringing, then Ringing.
        _callUiState.value = CallUiState.Connecting
        _screen.value = AppScreen.Calling

        stopCallJobs()

        callTimeoutJob = viewModelScope.launch {
            delay(CALL_NO_ANSWER_TIMEOUT_MS)
            val state = _callUiState.value
            if (state is CallUiState.Ringing || state is CallUiState.Connecting) {
                callGateway.endCall()
                callJob?.cancel()
                _isCallMinimized.value = false
                _callUiState.value = CallUiState.Failed(CallError.NoAnswer)
                _screen.value = AppScreen.Calling
            }
        }

        callJob = viewModelScope.launch {
            callGateway.startCall().collect { signal ->
                when (signal) {
                    CallSignal.Ringing -> {
                        _callUiState.value = CallUiState.Ringing
                        if (!_isCallMinimized.value) {
                            _screen.value = AppScreen.Calling
                        }
                    }

                    CallSignal.Connecting -> {
                        _callUiState.value = CallUiState.Connecting
                        if (!_isCallMinimized.value) {
                            _screen.value = AppScreen.Calling
                        }
                    }

                    CallSignal.Connected -> {
                        callTimeoutJob?.cancel()
                        _callUiState.value = CallUiState.Connected(
                            elapsedSeconds = connectedSeconds,
                            isMuted = isMutedState,
                            isSpeakerOn = isSpeakerState
                        )
                        if (!_isCallMinimized.value) {
                            _screen.value = AppScreen.InCall
                        }
                        startCallTimerIfNeeded()
                    }

                    CallSignal.Reconnecting -> {
                        callTimerJob?.cancel()
                        _callUiState.value = CallUiState.Reconnecting(
                            elapsedSeconds = connectedSeconds,
                            isMuted = isMutedState,
                            isSpeakerOn = isSpeakerState
                        )
                        if (!_isCallMinimized.value) {
                            _screen.value = AppScreen.InCall
                        }
                    }

                    CallSignal.Declined -> {
                        stopCallJobs()
                        _isCallMinimized.value = false
                        _callUiState.value = CallUiState.Failed(CallError.Declined)
                        _screen.value = AppScreen.Calling
                    }

                    CallSignal.Busy -> {
                        stopCallJobs()
                        _isCallMinimized.value = false
                        _callUiState.value = CallUiState.Failed(CallError.Busy)
                        _screen.value = AppScreen.Calling
                    }

                    CallSignal.NoAnswer -> {
                        stopCallJobs()
                        _isCallMinimized.value = false
                        _callUiState.value = CallUiState.Failed(CallError.NoAnswer)
                        _screen.value = AppScreen.Calling
                    }

                    CallSignal.Offline -> {
                        stopCallJobs()
                        _isOffline.value = true
                        _isCallMinimized.value = false
                        _callUiState.value = CallUiState.Failed(CallError.Offline)
                        _screen.value = AppScreen.Calling
                    }

                    CallSignal.EndedByRemote -> {
                        finishCallAndReturnHome(showCallEnded = true)
                    }
                }
            }
        }
    }

    fun minimizeCall() {
        val state = _callUiState.value
        if (state is CallUiState.Idle || state is CallUiState.Failed) {
            returnHomeFromCallError()
            return
        }
        _isCallMinimized.value = true
        _screen.value = AppScreen.Home
    }

    fun restoreMinimizedCall() {
        val state = _callUiState.value
        _isCallMinimized.value = false
        _screen.value = when (state) {
            is CallUiState.Connected, is CallUiState.Reconnecting -> AppScreen.InCall
            is CallUiState.Ringing, is CallUiState.Connecting, is CallUiState.Failed -> AppScreen.Calling
            CallUiState.Idle -> AppScreen.Home
        }
    }

    fun requestCallbackFromCallError() {
        viewModelScope.launch {
            val accepted = callGateway.requestCallback()
            _callbackRequested.value = accepted
            stopCallJobs()
            _isCallMinimized.value = false
            _callUiState.value = CallUiState.Idle
            _screen.value = if (activeSession != null) AppScreen.Home else AppScreen.Activation
        }
    }

    fun onMicrophonePermissionResult(granted: Boolean) {
        if (granted) {
            startReceptionCall(hasAudioPermission = true)
        } else {
            _homeCallError.value = CallError.MicrophoneOff
        }
    }

    fun toggleMute() {
        isMutedState = !isMutedState
        viewModelScope.launch { callGateway.setMuted(isMutedState) }
        updateConnectedFlags()
    }

    fun toggleSpeaker() {
        isSpeakerState = !isSpeakerState
        viewModelScope.launch { callGateway.setSpeaker(isSpeakerState) }
        updateConnectedFlags()
    }

    private fun updateConnectedFlags() {
        when (_callUiState.value) {
            is CallUiState.Connected -> {
                _callUiState.value = CallUiState.Connected(
                    elapsedSeconds = connectedSeconds,
                    isMuted = isMutedState,
                    isSpeakerOn = isSpeakerState
                )
            }

            is CallUiState.Reconnecting -> {
                _callUiState.value = CallUiState.Reconnecting(
                    elapsedSeconds = connectedSeconds,
                    isMuted = isMutedState,
                    isSpeakerOn = isSpeakerState
                )
            }

            else -> Unit
        }
    }

    fun cancelOutgoingCall() {
        finishCallAndReturnHome(showCallEnded = false)
    }

    fun endActiveCall() {
        finishCallAndReturnHome(showCallEnded = true)
    }

    fun returnHomeFromCallError() {
        stopCallJobs()
        _isCallMinimized.value = false
        _callUiState.value = CallUiState.Idle
        _screen.value = if (activeSession != null) AppScreen.Home else AppScreen.Activation
    }

    private fun finishCallAndReturnHome(showCallEnded: Boolean) {
        stopCallJobs()
        _isCallMinimized.value = false
        viewModelScope.launch { callGateway.endCall() }
        _callUiState.value = CallUiState.Idle
        if (storage.isStayEnded() || activeSession == null) {
            _screen.value = if (storage.isStayEnded()) AppScreen.StayEnded else AppScreen.Activation
            return
        }
        val session = activeSession!!
        _homeUiState.value = HomeUiState.Ready(
            session = session,
            isOffline = _isOffline.value,
            stayExtendedNotice = (_homeUiState.value as? HomeUiState.Ready)?.stayExtendedNotice == true,
            callEndedNotice = showCallEnded,
            quickRequests = _quickRequests.value
        )
        _screen.value = AppScreen.Home
    }

    fun dismissCallEndedNotice() {
        clearCallEndedBanner()
    }

    private fun clearCallEndedBanner() {
        val current = _homeUiState.value as? HomeUiState.Ready ?: return
        if (current.callEndedNotice) {
            _homeUiState.value = current.copy(callEndedNotice = false)
        }
    }

    private fun startCallTimerIfNeeded() {
        if (callTimerJob?.isActive == true) return
        callTimerJob = viewModelScope.launch {
            while (isActive) {
                delay(1_000L)
                if (_callUiState.value is CallUiState.Connected) {
                    connectedSeconds += 1
                    _callUiState.value = CallUiState.Connected(
                        elapsedSeconds = connectedSeconds,
                        isMuted = isMutedState,
                        isSpeakerOn = isSpeakerState
                    )
                }
            }
        }
    }

    private fun stopCallJobs() {
        callTimeoutJob?.cancel()
        callTimeoutJob = null
        callTimerJob?.cancel()
        callTimerJob = null
        callJob?.cancel()
        callJob = null
    }

    // Strict F16 post-checkout wipe: ends any active WebRTC call, disconnects Socket.IO,
    // wipes all encrypted session data, and navigates to StayEndedScreen with zero booking details.
    private fun endStayAndWipe(sessionSnapshot: StaySession? = activeSession ?: storage.loadSession()) {
        stopCallJobs()
        quickRequestJobs.values.forEach { it.cancel() }
        quickRequestJobs.clear()
        _isCallMinimized.value = false
        viewModelScope.launch { callGateway.endCall() }
        activationGateway.disconnectSession()

        if (sessionSnapshot != null) {
            storage.markCodeUsed(sessionSnapshot.activationCodeHash)
        }
        storage.markStayEnded()

        activeSession = null
        _codeInput.value = ""
        _quickRequests.value = initialQuickRequests()
        _callUiState.value = CallUiState.Idle
        _homeCallError.value = null
        _callbackRequested.value = false
        _checkoutWarningDismissed.value = false
        _notYetCheckedInCheckInAt.value = null
        serverTimeOffsetMillis = 0L
        _homeUiState.value = HomeUiState.NoActiveStay
        _showQrScanner.value = false
        _screen.value = AppScreen.StayEnded
    }

    fun activateNewStayFromEnded() {
        storage.clearStayEnded()
        _codeInput.value = ""
        _activationUiState.value = ActivationUiState.Idle
        _quickRequests.value = initialQuickRequests()
        _callbackRequested.value = false
        _checkoutWarningDismissed.value = false
        _homeUiState.value = HomeUiState.NoActiveStay
        _screen.value = AppScreen.Activation
    }

    /** Re-ask the server whether the stay has started (not-started screen primary action). */
    fun retryStayStartCheck() {
        if (activeSession != null) {
            refreshStayStatus()
        } else if (StayCodeFormatter.isValidLength(_codeInput.value)) {
            submitActivationCode()
        } else {
            goToActivationFromNotYet()
        }
    }

    fun goToActivationFromNotYet() {
        _codeInput.value = ""
        _activationUiState.value = ActivationUiState.Idle
        _notYetCheckedInCheckInAt.value = null
        _homeUiState.value = HomeUiState.NoActiveStay
        _screen.value = AppScreen.Activation
    }

    fun setThemeMode(mode: ThemeMode) {
        _themeMode.value = mode
    }

    // --- Debug / Dev switch controls (only reachable when BuildConfig.DEBUG) ---

    fun devSetUseMockSandbox(enabled: Boolean) {
        if (!BuildConfig.DEBUG) return
        debugRouter?.setUseMockSandbox(enabled)
        if (!enabled) {
            _isOffline.value = networkMonitor?.refresh() ?: false
            activeSession?.let { activationGateway.connectSession(it) }
        }
    }

    fun devSetBaseUrl(url: String) {
        if (!BuildConfig.DEBUG) return
        debugRouter?.setBaseUrl(url)
        debugRouter?.setUseMockSandbox(false)
        activeSession?.let { activationGateway.connectSession(it) }
    }

    fun devGoToActivation(resetAll: Boolean = false) {
        if (resetAll) {
            stopCallJobs()
            quickRequestJobs.values.forEach { it.cancel() }
            quickRequestJobs.clear()
            viewModelScope.launch { callGateway.endCall() }
            activationGateway.disconnectSession()
            storage.clearAllForDev()
            mockEnvironment?.resetMockState()
            activeSession = null
            _isOffline.value = false
            _isCallMinimized.value = false
            _callbackRequested.value = false
            _checkoutWarningDismissed.value = false
            _quickRequests.value = initialQuickRequests()
            _codeInput.value = ""
            _activationUiState.value = ActivationUiState.Idle
            _homeCallError.value = null
            _callUiState.value = CallUiState.Idle
            _homeUiState.value = HomeUiState.NoActiveStay
        }
        _screen.value = AppScreen.Activation
    }

    fun devSetActivationState(state: ActivationUiState, presetCode: String? = null) {
        debugRouter?.setUseMockSandbox(true)
        _screen.value = AppScreen.Activation
        if (presetCode != null) {
            _codeInput.value = StayCodeFormatter.normalize(presetCode)
        }
        _activationUiState.value = state
    }

    fun devGoToHomeWithPreview(
        offline: Boolean = false,
        homeError: String? = null,
        noActiveStay: Boolean = false
    ) {
        debugRouter?.setUseMockSandbox(true)
        stopCallJobs()
        _isCallMinimized.value = false
        _callUiState.value = CallUiState.Idle
        _homeCallError.value = null
        if (noActiveStay) {
            activeSession = null
            _homeUiState.value = HomeUiState.NoActiveStay
            _screen.value = AppScreen.Home
            return
        }
        val session = activeSession ?: storage.loadSession()
            ?: mockEnvironment?.createPreviewSession(clockMillis())
        if (session != null) {
            _currentTimeMillis.value = clockMillis()
            storage.clearStayEnded()
            storage.saveSession(session)
            activeSession = session
            _isOffline.value = offline
            mockEnvironment?.setOffline(offline)
            _homeUiState.value = if (homeError != null) {
                HomeUiState.Error(homeError)
            } else {
                HomeUiState.Ready(
                    session = session,
                    isOffline = offline,
                    quickRequests = _quickRequests.value
                )
            }
            _screen.value = AppScreen.Home
        }
    }

    fun devShowHomeLoading() {
        _homeUiState.value = HomeUiState.Loading
        _screen.value = AppScreen.Home
        viewModelScope.launch {
            delay(1_500L)
            refreshStayStatus()
        }
    }

    fun devJumpToCalling(outcome: MockCallOutcome) {
        debugRouter?.setUseMockSandbox(true)
        devEnsureActiveSessionForDev()
        mockEnvironment?.setOffline(false)
        _isOffline.value = false
        mockEnvironment?.setNextCallOutcome(outcome)
        startReceptionCall(hasAudioPermission = true)
    }

    fun devJumpToInCall(reconnecting: Boolean = false) {
        debugRouter?.setUseMockSandbox(true)
        devEnsureActiveSessionForDev()
        stopCallJobs()
        _isOffline.value = false
        _isCallMinimized.value = false
        mockEnvironment?.setOffline(false)
        connectedSeconds = 42
        isMutedState = false
        isSpeakerState = false
        _callUiState.value = if (reconnecting) {
            CallUiState.Reconnecting(elapsedSeconds = connectedSeconds, isMuted = false, isSpeakerOn = false)
        } else {
            CallUiState.Connected(elapsedSeconds = connectedSeconds, isMuted = false, isSpeakerOn = false)
        }
        _screen.value = AppScreen.InCall
        if (!reconnecting) {
            startCallTimerIfNeeded()
        }
    }

    fun devTriggerCallError(error: CallError) {
        debugRouter?.setUseMockSandbox(true)
        devEnsureActiveSessionForDev()
        stopCallJobs()
        _isCallMinimized.value = false
        _callUiState.value = CallUiState.Failed(error)
        _screen.value = AppScreen.Calling
    }

    fun devTriggerAcceptCallNow() {
        if (_screen.value == AppScreen.Calling || _isCallMinimized.value) {
            stopCallJobs()
            connectedSeconds = 0
            isMutedState = false
            isSpeakerState = false
            _callUiState.value = CallUiState.Connected(0, isMuted = false, isSpeakerOn = false)
            if (!_isCallMinimized.value) {
                _screen.value = AppScreen.InCall
            }
            startCallTimerIfNeeded()
        } else {
            devJumpToInCall(reconnecting = false)
        }
    }

    fun devTriggerReconnecting() {
        if (_screen.value == AppScreen.InCall || (_isCallMinimized.value && _callUiState.value is CallUiState.Connected)) {
            mockEnvironment?.triggerCallSignal(CallSignal.Reconnecting)
            callTimerJob?.cancel()
            _callUiState.value = CallUiState.Reconnecting(
                elapsedSeconds = connectedSeconds,
                isMuted = isMutedState,
                isSpeakerOn = isSpeakerState
            )
        } else {
            devJumpToInCall(reconnecting = true)
        }
    }

    fun devTriggerExtendStay() {
        debugRouter?.setUseMockSandbox(true)
        devEnsureActiveSessionForDev()
        mockEnvironment?.triggerExtendStay()
        _checkoutWarningDismissed.value = false
        _screen.value = AppScreen.Home
    }

    fun devTriggerTwoHourWarning() {
        debugRouter?.setUseMockSandbox(true)
        devEnsureActiveSessionForDev()
        _checkoutWarningDismissed.value = false
        _currentTimeMillis.value = clockMillis()
        mockEnvironment?.triggerTwoHourWarningWindow()
        _screen.value = AppScreen.Home
    }

    fun devResetQuickRequests() {
        quickRequestJobs.values.forEach { it.cancel() }
        quickRequestJobs.clear()
        _quickRequests.value = initialQuickRequests()
        syncQuickRequestsToHome()
    }

    fun devTriggerCheckOut() {
        mockEnvironment?.triggerCheckOut()
        endStayAndWipe()
    }

    fun devTriggerUnauthorised() {
        mockEnvironment?.triggerUnauthorised()
        endStayAndWipe()
    }

    fun devTriggerExpireCheckoutNow() {
        mockEnvironment?.triggerExpireCheckoutNow()
        pollStayStatus()
    }

    fun devToggleOffline() {
        debugRouter?.setUseMockSandbox(true)
        val next = !_isOffline.value
        _isOffline.value = next
        mockEnvironment?.setOffline(next)
        if (!next && activeSession != null) {
            val session = activeSession!!
            _homeUiState.value = HomeUiState.Ready(
                session = session,
                isOffline = false,
                stayExtendedNotice = (_homeUiState.value as? HomeUiState.Ready)?.stayExtendedNotice == true,
                quickRequests = _quickRequests.value
            )
        }
    }

    private fun devEnsureActiveSessionForDev() {
        if (activeSession == null) {
            val loaded = storage.loadSession() ?: mockEnvironment?.createPreviewSession(clockMillis())
            if (loaded != null) {
                storage.clearStayEnded()
                storage.saveSession(loaded)
                activeSession = loaded
                _homeUiState.value = HomeUiState.Ready(
                    session = loaded,
                    isOffline = _isOffline.value,
                    quickRequests = _quickRequests.value
                )
            }
        }
    }

    companion object {
        private const val LOADING_TIMEOUT_MS = 10_000L
        private const val CALL_NO_ANSWER_TIMEOUT_MS = 30_000L
        private const val STAY_POLL_INTERVAL_MS = 30_000L
        const val TWO_HOURS_MILLIS = 2L * 3_600_000L

        /** Shown until GET /api/guest/lodge-info returns the real lodge details. */
        private val EMPTY_LODGE_INFO = LodgeInfo(
            lodgeName = "",
            wifiSsid = "",
            receptionHours = "",
            helpText = ""
        )

        private fun createDefaultBundle(application: Application): GatewayBundle {
            val context = application.applicationContext
            val storage = EncryptedStayStorage(context)
            val networkMonitor = NetworkMonitor(context)
            return if (BuildConfig.DEBUG) {
                lateinit var router: DebugGatewayRouter
                val liveEnv = LiveLodgeEnvironment(
                    appContext = context,
                    baseUrlProvider = { router.customBaseUrl.value },
                    deviceIdProvider = { storage.getOrCreateDeviceId() }
                )
                val mockEnv = MockLodgeEnvironment(storage)
                router = DebugGatewayRouter(liveEnvironment = liveEnv, mockEnvironment = mockEnv)
                GatewayBundle(
                    storage = storage,
                    activationGateway = router,
                    callGateway = router,
                    mockEnvironment = mockEnv,
                    networkMonitor = networkMonitor,
                    debugRouter = router,
                    liveEnvironment = liveEnv
                )
            } else {
                val liveEnv = LiveLodgeEnvironment(
                    appContext = context,
                    baseUrlProvider = { BuildConfig.BASE_URL.trimEnd('/') },
                    deviceIdProvider = { storage.getOrCreateDeviceId() }
                )
                GatewayBundle(
                    storage = storage,
                    activationGateway = liveEnv,
                    callGateway = liveEnv,
                    mockEnvironment = null,
                    networkMonitor = networkMonitor,
                    debugRouter = null,
                    liveEnvironment = liveEnv
                )
            }
        }
    }
}
