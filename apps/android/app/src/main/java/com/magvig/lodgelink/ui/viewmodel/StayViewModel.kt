package com.magvig.lodgelink.ui.viewmodel

import android.Manifest
import android.app.Application
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.FirebaseException
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.firestore.FirebaseFirestoreException
import com.magvig.lodgelink.LodgeLinkApp
import com.magvig.lodgelink.call.CallState
import com.magvig.lodgelink.call.CallUiPhase
import com.magvig.lodgelink.core.CallDoc
import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.RequestType
import com.magvig.lodgelink.core.SavedStaySession
import com.magvig.lodgelink.core.Stay
import com.magvig.lodgelink.core.StayPhase
import com.magvig.lodgelink.core.WifiNetwork
import com.magvig.lodgelink.data.ClockState
import com.magvig.lodgelink.data.GuestClaim
import com.magvig.lodgelink.data.NetworkSnapshot
import com.magvig.lodgelink.data.StayNotFoundException
import com.magvig.lodgelink.data.StayObserveEvent
import com.magvig.lodgelink.service.CheckoutAlarmScheduler
import com.magvig.lodgelink.service.NotificationHelper
import com.magvig.lodgelink.service.StayCleanupManager
import com.magvig.lodgelink.service.StayCleanupPolicy
import com.magvig.lodgelink.service.StayService
import java.io.IOException
import com.magvig.lodgelink.wifi.WifiAutoState
import com.magvig.lodgelink.wifi.WifiSuggestionOutcome
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlin.math.max

enum class RootRoute {
    NOT_CONFIGURED,
    LOADING,
    ACTIVATE,
    WAITING,
    HOME,
    THANK_YOU,
}

enum class ActivateError {
    NONE,
    PHONE_INVALID,
    CODE_INVALID,
    DENIED,
    OFFLINE,
    AUTH_FAILED,
    GENERIC,
}

enum class WifiUiStatus {
    IDLE,
    LOADING,
    NEEDS_APPROVAL,
    CONNECTED_SSID,
    CONNECTED_GENERIC,
    CONNECTING,
    NOT_CONNECTED,
    EMPTY,
    OFFLINE,
}

data class LodgeUiState(
    val route: RootRoute = RootRoute.LOADING,
    val placeholderProjectId: String = Contract.PLACEHOLDER_PROJECT_ID,
    val authUid: String? = null,
    val hotelName: String = "",
    val stay: Stay? = null,
    val stayPhase: StayPhase = StayPhase.BEFORE,
    val countdownMs: Long = 0L,
    val clockState: ClockState = ClockState(),
    val network: NetworkSnapshot = NetworkSnapshot(),

    // Activate state
    val phoneInput: String = "",
    val codeInput: String = "",
    val isActivating: Boolean = false,
    val activateError: ActivateError = ActivateError.NONE,
    val failedAttempts: Int = 0,
    val lockoutRemainingSec: Int = 0,

    // Prompt flags
    val shouldPromptNotifications: Boolean = false,

    // WiFi state (passwords stay ONLY in ViewModel memory inside activeNetworks)
    val wifiStatus: WifiUiStatus = WifiUiStatus.IDLE,
    val wifiConnectedSsid: String? = null,
    val wifiAutoState: WifiAutoState = WifiAutoState(),
    val showWifiPrePermission: Boolean = false,
    val showWifiFallbackCard: Boolean = false,
    val hasActiveWifiNetworks: Boolean = false,

    // Requests state
    val sendingRequestType: RequestType? = null,
    val requestCooldownSec: Map<RequestType, Int> = emptyMap(),
    val requestFeedback: RequestFeedback = RequestFeedback.NONE,

    // Call state
    val callState: CallState = CallState(),
    val callDurationSec: Long = 0L,
)

enum class RequestFeedback {
    NONE,
    SENT,
    OFFLINE,
    PERMISSION_DENIED,
    ERROR,
}

internal fun shouldEndStayAfterRequestDenied(serverNowMs: Long, refreshedStay: Stay?): Boolean {
    if (refreshedStay == null) return false
    return refreshedStay.status == "cancelled" || serverNowMs >= refreshedStay.checkOutAtMs
}

internal const val WIFI_CONNECT_TIMEOUT_MS = 60_000L

internal fun computeWifiUiStatus(
    net: NetworkSnapshot,
    ws: WifiAutoState,
    activeNetworkSsids: Set<String>,
    hasLoadedEmptyNetworks: Boolean,
    suggestionsAlreadyAddedForStay: Boolean,
    connectTimedOut: Boolean,
): WifiUiStatus {
    val knownSsids = activeNetworkSsids + ws.suggestedSsids
    val suggestionsSucceeded = suggestionsAlreadyAddedForStay ||
        ws.outcome == WifiSuggestionOutcome.SUCCESS ||
        ws.outcome == WifiSuggestionOutcome.DUPLICATE
    val onLodgeSsid = net.isOnWifi && net.currentSsid != null &&
        (knownSsids.isEmpty() || net.currentSsid in knownSsids)
    val onUnknownSsidWifiAfterSuggestions = net.isOnWifi && net.currentSsid == null &&
        (suggestionsSucceeded || ws.connectedViaSuggestion || ws.outcome == WifiSuggestionOutcome.SPECIFIER_CONNECTED)

    return when {
        onLodgeSsid -> WifiUiStatus.CONNECTED_SSID
        ws.outcome == WifiSuggestionOutcome.SPECIFIER_CONNECTED ->
            if (net.currentSsid != null) WifiUiStatus.CONNECTED_SSID else WifiUiStatus.CONNECTED_GENERIC
        ws.connectedViaSuggestion && net.isOnWifi ->
            if (net.currentSsid != null && (knownSsids.isEmpty() || net.currentSsid in knownSsids)) {
                WifiUiStatus.CONNECTED_SSID
            } else {
                WifiUiStatus.CONNECTED_GENERIC
            }
        onUnknownSsidWifiAfterSuggestions -> WifiUiStatus.CONNECTED_GENERIC
        ws.outcome == WifiSuggestionOutcome.SPECIFIER_CONNECTING ->
            if (connectTimedOut) WifiUiStatus.NOT_CONNECTED else WifiUiStatus.CONNECTING
        ws.outcome == WifiSuggestionOutcome.DISALLOWED ||
            ws.outcome == WifiSuggestionOutcome.REMOVED_BY_USER -> WifiUiStatus.NEEDS_APPROVAL
        hasLoadedEmptyNetworks && activeNetworkSsids.isEmpty() -> WifiUiStatus.EMPTY
        suggestionsSucceeded ->
            if (connectTimedOut) WifiUiStatus.NOT_CONNECTED else WifiUiStatus.CONNECTING
        !net.isOnline && activeNetworkSsids.isEmpty() -> WifiUiStatus.OFFLINE
        else -> WifiUiStatus.NOT_CONNECTED
    }
}

internal enum class GuestClaimAction {
    CLAIM,
    SKIP_CLAIM,
    RESET_AND_RECLAIM,
}

internal sealed class ClaimPrepResult {
    data class Ready(val uid: String) : ClaimPrepResult()
    data class AuthFailed(val error: Throwable?) : ClaimPrepResult()
    data class Failed(val error: Throwable?) : ClaimPrepResult()
}

internal fun decideGuestClaimAction(
    existing: GuestClaim?,
    targetStayId: String,
    targetPhone: String,
): GuestClaimAction {
    return when {
        existing == null -> GuestClaimAction.CLAIM
        existing.stayId == targetStayId && existing.phone == targetPhone -> GuestClaimAction.SKIP_CLAIM
        else -> GuestClaimAction.RESET_AND_RECLAIM
    }
}

internal fun isNetworkFailure(error: Throwable?): Boolean {
    var current = error
    var depth = 0
    while (current != null && depth < 8) {
        when (current) {
            is FirebaseNetworkException -> return true
            is IOException -> return true
            is FirebaseFirestoreException -> {
                if (current.code == FirebaseFirestoreException.Code.UNAVAILABLE ||
                    current.code == FirebaseFirestoreException.Code.DEADLINE_EXCEEDED
                ) {
                    return true
                }
            }
        }
        current = current.cause
        depth++
    }
    return false
}

internal fun classifyActivationError(isOnline: Boolean, error: Throwable?): ActivateError {
    return when {
        !isOnline || isNetworkFailure(error) -> ActivateError.OFFLINE
        error is FirebaseFirestoreException &&
            error.code == FirebaseFirestoreException.Code.PERMISSION_DENIED -> ActivateError.DENIED
        error is FirebaseException -> ActivateError.DENIED
        else -> ActivateError.GENERIC
    }
}

internal suspend fun prepareGuestClaim(
    currentUid: String,
    targetStayId: String,
    targetPhone: String,
    fetchGuestClaimFromServer: suspend (String) -> Result<GuestClaim?>,
    resetBeforeSignOut: suspend () -> Unit,
    signOut: () -> Unit,
    signInAnonymously: suspend () -> Result<String>,
    claimStay: suspend (uid: String, stayId: String, phone: String) -> Result<Unit>,
): ClaimPrepResult {
    val existingResult = fetchGuestClaimFromServer(currentUid)
    if (existingResult.isFailure) {
        return ClaimPrepResult.Failed(existingResult.exceptionOrNull())
    }
    return when (decideGuestClaimAction(existingResult.getOrNull(), targetStayId, targetPhone)) {
        GuestClaimAction.CLAIM -> {
            val claimResult = claimStay(currentUid, targetStayId, targetPhone)
            if (claimResult.isFailure) {
                ClaimPrepResult.Failed(claimResult.exceptionOrNull())
            } else {
                ClaimPrepResult.Ready(currentUid)
            }
        }
        GuestClaimAction.SKIP_CLAIM -> {
            ClaimPrepResult.Ready(currentUid)
        }
        GuestClaimAction.RESET_AND_RECLAIM -> {
            resetBeforeSignOut()
            signOut()
            val newUid = signInAnonymously().getOrElse { err ->
                return ClaimPrepResult.AuthFailed(err)
            }
            val claimResult = claimStay(newUid, targetStayId, targetPhone)
            if (claimResult.isFailure) {
                ClaimPrepResult.Failed(claimResult.exceptionOrNull())
            } else {
                ClaimPrepResult.Ready(newUid)
            }
        }
    }
}

class StayViewModel(application: Application) : AndroidViewModel(application) {

    companion object {
        private const val TAG = "StayViewModel"
    }

    private val app = application as LodgeLinkApp
    private val container = app.container
    private val repo get() = container.repository
    private val stayStore = container.stayStore
    private val serverClock = container.serverClock
    private val wifiConnector = container.wifiConnector
    private val callEngine = container.callEngine
    private val connectivityMonitor = container.connectivityMonitor

    private val _uiState = MutableStateFlow(LodgeUiState())
    val uiState: StateFlow<LodgeUiState> = _uiState.asStateFlow()

    // Kept strictly in memory during ACTIVE stay; cleared in endStay().
    private var activeWifiNetworks: List<WifiNetwork> = emptyList()
    private var wifiSuggestionsAttemptedForStay: String? = null
    private var wifiSuggestionsAddedForCurrentStay: Boolean = false
    private var wifiConnectTimedOut: Boolean = false
    private var wifiConnectTimeoutJob: Job? = null
    private var stayObserverJob: Job? = null
    private var boundaryTimerJob: Job? = null
    private var countdownTickerJob: Job? = null
    private var incomingCallsJob: Job? = null
    private var callTimerJob: Job? = null
    private var lockoutJob: Job? = null
    private var cooldownJobs: MutableMap<RequestType, Job> = mutableMapOf()
    private var activeStayId: String? = null
    private var hasEndedStay = false
    private var pendingAutoAnswerCallId: String? = null
    private var lastAlarmStayId: String? = null
    private var lastAlarmCheckOutAtMs: Long = 0L
    private var lastAlarmOffsetMs: Long = Long.MIN_VALUE

    init {
        observeEnvironment()
        bootstrap()
    }

    private fun observeEnvironment() {
        viewModelScope.launch {
            serverClock.state.collect { cs ->
                _uiState.update { it.copy(clockState = cs) }
                _uiState.value.stay?.let { applyStayPhase(it) }
            }
        }
        viewModelScope.launch {
            connectivityMonitor.state.collect { net ->
                _uiState.update { it.copy(network = net) }
                recomputeWifiStatus(net, wifiConnector.state.value)
            }
        }
        viewModelScope.launch {
            wifiConnector.state.collect { ws ->
                _uiState.update { it.copy(wifiAutoState = ws) }
                recomputeWifiStatus(connectivityMonitor.state.value, ws)
            }
        }
        viewModelScope.launch {
            callEngine.state.collect { cs ->
                _uiState.update { it.copy(callState = cs) }
                when (cs.phase) {
                    CallUiPhase.CONNECTED -> {
                        StayService.setCallMode(app, inCall = true)
                        startCallDurationTimer(cs.connectedAtMs ?: serverClock.nowMs())
                    }
                    CallUiPhase.OUTGOING_RINGING,
                    CallUiPhase.CONNECTING,
                    -> {
                        StayService.setCallMode(app, inCall = true)
                        stopCallDurationTimer()
                    }
                    CallUiPhase.INCOMING_RINGING -> {
                        stopCallDurationTimer()
                    }
                    CallUiPhase.ENDED,
                    CallUiPhase.IDLE,
                    -> {
                        StayService.setCallMode(app, inCall = false)
                        NotificationHelper.cancelCallNotification(app)
                        stopCallDurationTimer()
                    }
                }
            }
        }
    }

    private fun bootstrap() {
        if (!container.firebaseConfig.isConfigured) {
            _uiState.update {
                it.copy(
                    route = RootRoute.NOT_CONFIGURED,
                    placeholderProjectId = container.firebaseConfig.projectId,
                )
            }
            return
        }

        viewModelScope.launch {
            // Refresh server time on startup (non-blocking if offline)
            launch { serverClock.refresh() }

            val saved = stayStore.load()
            val uidResult = repo.ensureAnonymousSignIn()
            if (uidResult.isFailure) {
                if (saved != null) {
                    _uiState.update {
                        it.copy(
                            route = RootRoute.ACTIVATE,
                            hotelName = saved.hotelName,
                            activateError = if (!connectivityMonitor.isCurrentlyOnline()) {
                                ActivateError.OFFLINE
                            } else {
                                ActivateError.AUTH_FAILED
                            },
                        )
                    }
                } else {
                    _uiState.update {
                        it.copy(
                            route = RootRoute.ACTIVATE,
                            activateError = if (!connectivityMonitor.isCurrentlyOnline()) {
                                ActivateError.OFFLINE
                            } else {
                                ActivateError.AUTH_FAILED
                            },
                        )
                    }
                }
                return@launch
            }

            val uid = uidResult.getOrThrow()
            _uiState.update { it.copy(authUid = uid) }

            if (saved == null) {
                _uiState.update { it.copy(route = RootRoute.ACTIVATE) }
                return@launch
            }

            // Validate saved stay session before entering Waiting / Home / Thank you.
            val hotelName = repo.fetchHotelName().getOrNull()
                ?.takeIf { it.isNotBlank() }
                ?: saved.hotelName
            if (hotelName.isNotBlank()) {
                stayStore.updateHotelName(hotelName)
                _uiState.update { it.copy(hotelName = hotelName) }
            }

            val stayResult = repo.fetchStayOnce(saved.stayId)
            val stay = stayResult.getOrNull()
            if (stay != null) {
                if (stay.checkOutAtMs > 0L) {
                    stayStore.updateCheckOutAtMs(stay.checkOutAtMs)
                }
                hasEndedStay = false
                attachToStay(stay)
            } else {
                val err = stayResult.exceptionOrNull()
                val action = StayCleanupPolicy.decideOnStartupFetchFailure(
                    isPermissionDenied = isPermissionDenied(err),
                    isStayNotFound = err is StayNotFoundException ||
                        (err is IllegalStateException && err.message == "Stay not found"),
                    isNetworkError = !connectivityMonitor.isCurrentlyOnline() || isNetworkFailure(err),
                )
                if (action == StayCleanupPolicy.StartupAction.CLEANUP) {
                    // Removes WiFi suggestions BEFORE clearing saved storage.
                    StayCleanupManager.cleanupStay(app, container)
                    resetAlarmTracking()
                    _uiState.update {
                        it.copy(route = RootRoute.ACTIVATE, stay = null)
                    }
                } else {
                    // Offline or transient error: never remove WiFi suggestions.
                    _uiState.update {
                        it.copy(
                            route = RootRoute.ACTIVATE,
                            activateError = classifyActivationError(
                                connectivityMonitor.isCurrentlyOnline(),
                                err,
                            ),
                        )
                    }
                }
            }
        }
    }

    fun onForeground() {
        if (!container.firebaseConfig.isConfigured) return
        viewModelScope.launch {
            serverClock.refresh()
            _uiState.value.stay?.let { applyStayPhase(it) }
        }
        connectivityMonitor.refreshNow()
    }

    fun onPhoneChanged(value: String) {
        _uiState.update { it.copy(phoneInput = value, activateError = ActivateError.NONE) }
    }

    fun onCodeChanged(value: String) {
        _uiState.update { it.copy(codeInput = value, activateError = ActivateError.NONE) }
    }

    fun activate() {
        val state = _uiState.value
        if (state.isActivating || state.lockoutRemainingSec > 0) return

        val normalisedPhone = Contract.normalisePhone(state.phoneInput)
        if (!Contract.isValidPhone(normalisedPhone)) {
            _uiState.update { it.copy(activateError = ActivateError.PHONE_INVALID) }
            return
        }

        val cleanedCode = Contract.cleanAccessCode(state.codeInput)
        if (!Contract.isValidAccessCode(cleanedCode)) {
            _uiState.update { it.copy(activateError = ActivateError.CODE_INVALID) }
            return
        }

        if (!connectivityMonitor.isCurrentlyOnline()) {
            _uiState.update { it.copy(activateError = ActivateError.OFFLINE) }
            return
        }

        viewModelScope.launch {
            _uiState.update { it.copy(isActivating = true, activateError = ActivateError.NONE) }
            val initialUid = state.authUid ?: repo.ensureAnonymousSignIn().getOrElse { err ->
                val errorType = if (!connectivityMonitor.isCurrentlyOnline() || isNetworkFailure(err)) {
                    ActivateError.OFFLINE
                } else {
                    ActivateError.AUTH_FAILED
                }
                _uiState.update { it.copy(isActivating = false, activateError = errorType) }
                return@launch
            }
            _uiState.update { it.copy(authUid = initialUid) }

            val claimPrep = prepareGuestClaim(
                currentUid = initialUid,
                targetStayId = cleanedCode,
                targetPhone = normalisedPhone,
                fetchGuestClaimFromServer = { repo.fetchGuestClaimFromServer(it) },
                resetBeforeSignOut = { stopListenersAndClearSessionForReclaim() },
                signOut = { repo.signOut() },
                signInAnonymously = { repo.ensureAnonymousSignIn() },
                claimStay = { uid, stayId, phone -> repo.claimStay(uid, stayId, phone) },
            )
            val uid = when (claimPrep) {
                is ClaimPrepResult.Ready -> claimPrep.uid
                is ClaimPrepResult.AuthFailed -> {
                    val errorType = if (!connectivityMonitor.isCurrentlyOnline() || isNetworkFailure(claimPrep.error)) {
                        ActivateError.OFFLINE
                    } else {
                        ActivateError.AUTH_FAILED
                    }
                    _uiState.update { it.copy(isActivating = false, activateError = errorType) }
                    return@launch
                }
                is ClaimPrepResult.Failed -> {
                    registerActivationFailure(claimPrep.error)
                    return@launch
                }
            }
            _uiState.update { it.copy(authUid = uid) }

            val stayResult = repo.fetchStayOnce(cleanedCode)
            val stay = stayResult.getOrNull()
            if (stay == null) {
                registerActivationFailure(stayResult.exceptionOrNull())
                return@launch
            }

            val hotelName = repo.fetchHotelName().getOrNull().orEmpty()
            stayStore.save(
                SavedStaySession(
                    stayId = cleanedCode,
                    phone = normalisedPhone,
                    hotelName = hotelName,
                    checkOutAtMs = stay.checkOutAtMs,
                ),
            )
            serverClock.refresh()

            hasEndedStay = false
            _uiState.update {
                it.copy(
                    isActivating = false,
                    activateError = ActivateError.NONE,
                    failedAttempts = 0,
                    hotelName = hotelName,
                    shouldPromptNotifications = true,
                )
            }
            attachToStay(stay)
        }
    }

    fun consumeNotificationPrompt() {
        _uiState.update { it.copy(shouldPromptNotifications = false) }
    }

    private suspend fun stopListenersAndClearSessionForReclaim() {
        stayObserverJob?.cancel()
        stayObserverJob = null
        boundaryTimerJob?.cancel()
        boundaryTimerJob = null
        countdownTickerJob?.cancel()
        countdownTickerJob = null
        incomingCallsJob?.cancel()
        incomingCallsJob = null
        callTimerJob?.cancel()
        callTimerJob = null
        cooldownJobs.values.forEach { it.cancel() }
        cooldownJobs.clear()

        activeStayId = null
        activeWifiNetworks = emptyList()
        wifiSuggestionsAttemptedForStay = null
        wifiSuggestionsAddedForCurrentStay = false
        wifiConnectTimedOut = false
        cancelWifiConnectTimeout()
        resetAlarmTracking()
        StayCleanupManager.cleanupStay(app, container)

        _uiState.update {
            it.copy(
                authUid = null,
                stay = null,
                hotelName = "",
                hasActiveWifiNetworks = false,
                showWifiPrePermission = false,
                showWifiFallbackCard = false,
                countdownMs = 0L,
                callDurationSec = 0L,
                sendingRequestType = null,
                requestCooldownSec = emptyMap(),
                requestFeedback = RequestFeedback.NONE,
            )
        }
    }

    private fun registerActivationFailure(error: Throwable?) {
        val errorType = classifyActivationError(connectivityMonitor.isCurrentlyOnline(), error)
        if (errorType == ActivateError.OFFLINE) {
            _uiState.update {
                it.copy(
                    isActivating = false,
                    activateError = errorType,
                )
            }
            return
        }
        val nextFailures = _uiState.value.failedAttempts + 1
        _uiState.update {
            it.copy(
                isActivating = false,
                activateError = errorType,
                failedAttempts = nextFailures,
            )
        }
        if (nextFailures >= Contract.ACTIVATE_MAX_FAILURES) {
            startLockoutCountdown()
        }
    }

    private fun startLockoutCountdown() {
        lockoutJob?.cancel()
        lockoutJob = viewModelScope.launch {
            var remaining = (Contract.ACTIVATE_LOCKOUT_MS / 1000L).toInt()
            while (remaining > 0) {
                _uiState.update { it.copy(lockoutRemainingSec = remaining) }
                delay(1000L)
                remaining--
            }
            _uiState.update { it.copy(lockoutRemainingSec = 0, failedAttempts = 0) }
        }
    }

    private fun attachToStay(stay: Stay) {
        activeStayId = stay.id
        _uiState.update { it.copy(stay = stay) }
        applyStayPhase(stay)

        stayObserverJob?.cancel()
        stayObserverJob = viewModelScope.launch {
            repo.observeStay(stay.id).collect { event ->
                when (event) {
                    is StayObserveEvent.Loaded -> {
                        _uiState.update { it.copy(stay = event.stay) }
                        applyStayPhase(event.stay)
                    }
                    StayObserveEvent.PermissionDenied,
                    StayObserveEvent.NotFound,
                    -> {
                        endStay()
                    }
                    is StayObserveEvent.Error -> {
                        Log.w(TAG, "Stay observer warning")
                    }
                }
            }
        }
    }

    private fun applyStayPhase(stay: Stay) {
        val nowMs = serverClock.nowMs()
        val phase = Contract.stayPhase(nowMs, stay.checkInAtMs, stay.checkOutAtMs, stay.status)
        val previousPhase = _uiState.value.stayPhase
        val nextBoundary = Contract.nextPhaseBoundaryMs(nowMs, stay.checkInAtMs, stay.checkOutAtMs, stay.status)
        val remaining = if (nextBoundary != null) max(0L, nextBoundary - nowMs) else 0L

        val nextRoute = when (phase) {
            StayPhase.BEFORE -> RootRoute.WAITING
            StayPhase.ACTIVE -> RootRoute.HOME
            StayPhase.ENDED -> RootRoute.THANK_YOU
        }

        _uiState.update {
            it.copy(
                stayPhase = phase,
                route = nextRoute,
                countdownMs = remaining,
            )
        }

        when (phase) {
            StayPhase.BEFORE -> {
                stopActiveStayFeatures()
                syncCheckoutAlarmAndPersistence(stay)
                schedulePhaseBoundary(stay)
                startCountdownTicker(nextBoundary)
            }
            StayPhase.ACTIVE -> {
                syncCheckoutAlarmAndPersistence(stay)
                if (previousPhase != StayPhase.ACTIVE || activeStayId == stay.id && incomingCallsJob == null) {
                    startActiveStayFeatures(stay)
                } else {
                    // Refresh StayService check-out deadline if staff updated it
                    StayService.start(app, stay.id, stay.checkOutAtMs)
                }
                schedulePhaseBoundary(stay)
                startCountdownTicker(nextBoundary)
            }
            StayPhase.ENDED -> {
                if (!hasEndedStay) {
                    endStay()
                }
            }
        }
    }

    private fun syncCheckoutAlarmAndPersistence(stay: Stay) {
        if (stay.id.isBlank() || stay.checkOutAtMs <= 0L) return
        val offsetMs = serverClock.state.value.offsetMs
        val checkOutChanged = stay.id != lastAlarmStayId || stay.checkOutAtMs != lastAlarmCheckOutAtMs
        val offsetChanged = offsetMs != lastAlarmOffsetMs
        if (checkOutChanged || offsetChanged) {
            lastAlarmStayId = stay.id
            lastAlarmCheckOutAtMs = stay.checkOutAtMs
            lastAlarmOffsetMs = offsetMs
            CheckoutAlarmScheduler.schedule(
                context = app,
                stayId = stay.id,
                checkOutAtMs = stay.checkOutAtMs,
                serverOffsetMs = offsetMs,
            )
        }
        if (checkOutChanged) {
            viewModelScope.launch {
                stayStore.updateCheckOutAtMs(stay.checkOutAtMs)
            }
        }
    }

    private fun resetAlarmTracking() {
        lastAlarmStayId = null
        lastAlarmCheckOutAtMs = 0L
        lastAlarmOffsetMs = Long.MIN_VALUE
    }

    private fun schedulePhaseBoundary(stay: Stay) {
        boundaryTimerJob?.cancel()
        val nowMs = serverClock.nowMs()
        val boundaryMs = Contract.nextPhaseBoundaryMs(nowMs, stay.checkInAtMs, stay.checkOutAtMs, stay.status)
            ?: return
        val waitMs = max(0L, boundaryMs - nowMs)
        boundaryTimerJob = viewModelScope.launch {
            delay(waitMs + 50L)
            _uiState.value.stay?.let { applyStayPhase(it) }
        }
    }

    private fun startCountdownTicker(targetMs: Long?) {
        countdownTickerJob?.cancel()
        if (targetMs == null) {
            _uiState.update { it.copy(countdownMs = 0L) }
            return
        }
        countdownTickerJob = viewModelScope.launch {
            while (true) {
                val rem = max(0L, targetMs - serverClock.nowMs())
                _uiState.update { it.copy(countdownMs = rem) }
                if (rem <= 0L) break
                delay(1000L)
            }
        }
    }

    private fun startActiveStayFeatures(stay: Stay) {
        // Foreground service keeps incoming call listener alive and handles exact check-out disconnect
        StayService.start(app, stay.id, stay.checkOutAtMs)

        // Incoming call listener while app is open
        incomingCallsJob?.cancel()
        incomingCallsJob = viewModelScope.launch {
            repo.observeIncomingCalls(stay.id).collect { calls ->
                val incoming = calls.firstOrNull() ?: return@collect
                if (!callEngine.isBusy) {
                    callEngine.onIncomingRingingCall(incoming)
                }
                if (pendingAutoAnswerCallId == incoming.id &&
                    callEngine.state.value.callId == incoming.id &&
                    callEngine.state.value.phase == CallUiPhase.INCOMING_RINGING
                ) {
                    pendingAutoAnswerCallId = null
                    if (hasMicrophonePermission()) {
                        callEngine.answerIncomingCall()
                    }
                }
            }
        }

        // Load WiFi networks once when entering ACTIVE
        if (wifiSuggestionsAttemptedForStay != stay.id) {
            loadWifiNetworks()
        }
    }

    private fun stopActiveStayFeatures() {
        incomingCallsJob?.cancel()
        incomingCallsJob = null
        StayService.stop(app)
    }

    fun loadWifiNetworks() {
        val stayId = activeStayId ?: return
        if (_uiState.value.stayPhase != StayPhase.ACTIVE) return
        if (!connectivityMonitor.isCurrentlyOnline()) {
            _uiState.update { it.copy(wifiStatus = WifiUiStatus.OFFLINE) }
            return
        }

        viewModelScope.launch {
            _uiState.update { it.copy(wifiStatus = WifiUiStatus.LOADING) }
            val result = repo.fetchActiveNetworks()
            if (result.isFailure) {
                val err = result.exceptionOrNull()
                if (isPermissionDenied(err)) {
                    endStay()
                } else {
                    _uiState.update {
                        it.copy(
                            wifiStatus = WifiUiStatus.NOT_CONNECTED,
                            showWifiFallbackCard = activeWifiNetworks.isNotEmpty(),
                        )
                    }
                }
                return@launch
            }
            val networks = result.getOrThrow()
            activeWifiNetworks = networks
            wifiSuggestionsAttemptedForStay = stayId
            if (networks.isEmpty()) {
                wifiSuggestionsAddedForCurrentStay = false
                wifiConnectTimedOut = false
                cancelWifiConnectTimeout()
                _uiState.update {
                    it.copy(
                        wifiStatus = WifiUiStatus.EMPTY,
                        hasActiveWifiNetworks = false,
                        showWifiPrePermission = false,
                        showWifiFallbackCard = false,
                    )
                }
            } else {
                val expectedSsids = networks.map { it.ssid }.toSet()
                val osHasSuggestions = wifiConnector.syncExistingSuggestions(expectedSsids)
                val savedFlag = stayStore.hasWifiSuggestionsAddedForStay(stayId)
                val alreadyAdded = osHasSuggestions || savedFlag

                if (alreadyAdded) {
                    wifiSuggestionsAddedForCurrentStay = true
                    wifiConnectTimedOut = false
                    _uiState.update {
                        it.copy(
                            hasActiveWifiNetworks = true,
                            showWifiPrePermission = false,
                            showWifiFallbackCard = false,
                        )
                    }
                    recomputeWifiStatus(connectivityMonitor.state.value, wifiConnector.state.value)
                    if (_uiState.value.wifiStatus == WifiUiStatus.CONNECTING) {
                        startWifiConnectTimeout()
                    }
                } else {
                    wifiSuggestionsAddedForCurrentStay = false
                    wifiConnectTimedOut = false
                    cancelWifiConnectTimeout()
                    _uiState.update {
                        it.copy(
                            wifiStatus = WifiUiStatus.NEEDS_APPROVAL,
                            hasActiveWifiNetworks = true,
                            showWifiPrePermission = true,
                        )
                    }
                }
            }
        }
    }

    fun approveAndAddWifiSuggestions() {
        if (activeWifiNetworks.isEmpty()) {
            loadWifiNetworks()
            return
        }
        wifiConnectTimedOut = false
        val outcome = wifiConnector.addSuggestions(activeWifiNetworks)
        val succeeded = outcome == WifiSuggestionOutcome.SUCCESS || outcome == WifiSuggestionOutcome.DUPLICATE
        if (succeeded) {
            wifiSuggestionsAddedForCurrentStay = true
            activeStayId?.let { stayId ->
                viewModelScope.launch {
                    stayStore.markWifiSuggestionsAdded(stayId)
                }
            }
        }
        _uiState.update {
            it.copy(
                showWifiPrePermission = false,
                showWifiFallbackCard = !succeeded,
            )
        }
        recomputeWifiStatus(connectivityMonitor.state.value, wifiConnector.state.value)
        if (succeeded && _uiState.value.wifiStatus == WifiUiStatus.CONNECTING) {
            startWifiConnectTimeout()
        } else if (!succeeded) {
            cancelWifiConnectTimeout()
        }
    }

    fun dismissWifiPrePermission() {
        cancelWifiConnectTimeout()
        _uiState.update {
            it.copy(
                showWifiPrePermission = false,
                showWifiFallbackCard = activeWifiNetworks.isNotEmpty(),
                wifiStatus = WifiUiStatus.NEEDS_APPROVAL,
            )
        }
    }

    fun connectFirstWifiNow() {
        val first = activeWifiNetworks.firstOrNull() ?: run {
            loadWifiNetworks()
            return
        }
        wifiConnectTimedOut = false
        wifiConnector.connectNowWithSpecifier(first)
        startWifiConnectTimeout()
    }

    fun onLocationPermissionGranted() {
        connectivityMonitor.refreshNow()
    }

    private fun startWifiConnectTimeout() {
        wifiConnectTimeoutJob?.cancel()
        wifiConnectTimeoutJob = viewModelScope.launch {
            delay(WIFI_CONNECT_TIMEOUT_MS)
            val current = _uiState.value.wifiStatus
            if (current == WifiUiStatus.CONNECTING) {
                wifiConnectTimedOut = true
                _uiState.update {
                    it.copy(
                        wifiStatus = WifiUiStatus.NOT_CONNECTED,
                        showWifiFallbackCard = activeWifiNetworks.isNotEmpty(),
                    )
                }
            }
        }
    }

    private fun cancelWifiConnectTimeout() {
        wifiConnectTimeoutJob?.cancel()
        wifiConnectTimeoutJob = null
    }

    private fun recomputeWifiStatus(net: NetworkSnapshot, ws: WifiAutoState) {
        if (_uiState.value.stayPhase != StayPhase.ACTIVE) return
        if (_uiState.value.showWifiPrePermission) return

        val activeSsids = activeWifiNetworks.map { it.ssid }.toSet()
        val status = computeWifiUiStatus(
            net = net,
            ws = ws,
            activeNetworkSsids = activeSsids,
            hasLoadedEmptyNetworks = activeWifiNetworks.isEmpty() && wifiSuggestionsAttemptedForStay != null,
            suggestionsAlreadyAddedForStay = wifiSuggestionsAddedForCurrentStay,
            connectTimedOut = wifiConnectTimedOut,
        )

        if (status == WifiUiStatus.CONNECTED_SSID || status == WifiUiStatus.CONNECTED_GENERIC) {
            wifiConnectTimedOut = false
            cancelWifiConnectTimeout()
        }

        _uiState.update {
            it.copy(
                wifiStatus = status,
                wifiConnectedSsid = net.currentSsid,
                showWifiFallbackCard = if (status == WifiUiStatus.CONNECTED_SSID || status == WifiUiStatus.CONNECTED_GENERIC) {
                    false
                } else if (status == WifiUiStatus.NOT_CONNECTED && wifiConnectTimedOut && activeWifiNetworks.isNotEmpty()) {
                    true
                } else {
                    it.showWifiFallbackCard
                },
            )
        }
    }

    fun sendRequest(type: RequestType, note: String? = null) {
        val stay = _uiState.value.stay ?: return
        if (_uiState.value.stayPhase != StayPhase.ACTIVE) return
        if ((_uiState.value.requestCooldownSec[type] ?: 0) > 0) return
        if (_uiState.value.sendingRequestType != null) return

        if (!connectivityMonitor.isCurrentlyOnline()) {
            _uiState.update { it.copy(requestFeedback = RequestFeedback.OFFLINE) }
            return
        }

        viewModelScope.launch {
            _uiState.update { it.copy(sendingRequestType = type, requestFeedback = RequestFeedback.NONE) }
            val result = repo.createRequest(stay.id, stay.roomNumber, type, note)
            if (result.isSuccess) {
                _uiState.update {
                    it.copy(sendingRequestType = null, requestFeedback = RequestFeedback.SENT)
                }
                startRequestCooldown(type)
            } else {
                val err = result.exceptionOrNull()
                if (isPermissionDenied(err)) {
                    val code = (err as? FirebaseFirestoreException)?.code
                    Log.w(TAG, "createRequest denied with Firestore code=$code")
                    val stayRefresh = repo.fetchStayOnce(stay.id, fromServer = true)
                    val refreshedStay = stayRefresh.getOrNull()
                    if (refreshedStay != null) {
                        _uiState.update { it.copy(stay = refreshedStay) }
                    } else {
                        val refreshCode = (stayRefresh.exceptionOrNull() as? FirebaseFirestoreException)?.code
                        Log.w(TAG, "Stay re-read after request denial failed: code=$refreshCode")
                    }
                    if (shouldEndStayAfterRequestDenied(serverClock.nowMs(), refreshedStay)) {
                        _uiState.update { it.copy(sendingRequestType = null) }
                        endStay()
                    } else {
                        _uiState.update {
                            it.copy(
                                sendingRequestType = null,
                                requestFeedback = RequestFeedback.PERMISSION_DENIED,
                            )
                        }
                    }
                } else {
                    _uiState.update {
                        it.copy(
                            sendingRequestType = null,
                            requestFeedback = if (!connectivityMonitor.isCurrentlyOnline()) {
                                RequestFeedback.OFFLINE
                            } else {
                                RequestFeedback.ERROR
                            },
                        )
                    }
                }
            }
        }
    }

    fun clearRequestFeedback() {
        _uiState.update { it.copy(requestFeedback = RequestFeedback.NONE) }
    }

    private fun startRequestCooldown(type: RequestType) {
        cooldownJobs[type]?.cancel()
        cooldownJobs[type] = viewModelScope.launch {
            var remaining = (Contract.REQUEST_COOLDOWN_MS / 1000L).toInt()
            while (remaining > 0) {
                _uiState.update {
                    it.copy(requestCooldownSec = it.requestCooldownSec + (type to remaining))
                }
                delay(1000L)
                remaining--
            }
            _uiState.update {
                it.copy(requestCooldownSec = it.requestCooldownSec - type)
            }
        }
    }

    fun callReception() {
        val stay = _uiState.value.stay ?: return
        if (_uiState.value.stayPhase != StayPhase.ACTIVE) return
        if (!connectivityMonitor.isCurrentlyOnline()) return
        val hotelName = _uiState.value.hotelName.ifBlank { "Lodge" }
        callEngine.startOutgoingCall(stay.id, stay.roomNumber, hotelName)
    }

    fun handleNotificationCallIntent(callId: String?, autoAnswer: Boolean) {
        if (callId.isNullOrBlank()) return
        if (autoAnswer) {
            if (callEngine.state.value.callId == callId &&
                callEngine.state.value.phase == CallUiPhase.INCOMING_RINGING
            ) {
                if (hasMicrophonePermission()) {
                    callEngine.answerIncomingCall()
                }
            } else {
                pendingAutoAnswerCallId = callId
            }
        }
    }

    private fun hasMicrophonePermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            app,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun answerIncomingCall() {
        NotificationHelper.cancelCallNotification(app)
        callEngine.answerIncomingCall()
    }

    fun declineIncomingCall() {
        NotificationHelper.cancelCallNotification(app)
        callEngine.declineIncomingCall()
    }

    fun hangUpCall() {
        NotificationHelper.cancelCallNotification(app)
        callEngine.hangUp()
    }

    fun toggleMute() = callEngine.toggleMute()
    fun toggleSpeaker() = callEngine.toggleSpeaker()
    fun dismissEndedCall() = callEngine.dismissEndedState()

    private fun startCallDurationTimer(connectedAtMs: Long) {
        if (callTimerJob?.isActive == true) return
        callTimerJob = viewModelScope.launch {
            while (true) {
                val elapsed = max(0L, (serverClock.nowMs() - connectedAtMs) / 1000L)
                _uiState.update { it.copy(callDurationSec = elapsed) }
                delay(1000L)
            }
        }
    }

    private fun stopCallDurationTimer() {
        callTimerJob?.cancel()
        callTimerJob = null
        _uiState.update { it.copy(callDurationSec = 0L) }
    }

    /**
     * Single cleanup hook required by the contract when a stay ends or is cancelled.
     * Clears sensitive in-memory state, removes WiFi suggestions, stops listeners, and stops StayService.
     */
    fun endStay() {
        if (hasEndedStay) return
        hasEndedStay = true

        stayObserverJob?.cancel()
        stayObserverJob = null
        boundaryTimerJob?.cancel()
        boundaryTimerJob = null
        countdownTickerJob?.cancel()
        countdownTickerJob = null
        incomingCallsJob?.cancel()
        incomingCallsJob = null
        cooldownJobs.values.forEach { it.cancel() }
        cooldownJobs.clear()

        // Wipe in-memory WiFi passwords and delegate full cleanup to shared StayCleanupManager.
        activeStayId = null
        activeWifiNetworks = emptyList()
        wifiSuggestionsAttemptedForStay = null
        wifiSuggestionsAddedForCurrentStay = false
        wifiConnectTimedOut = false
        cancelWifiConnectTimeout()
        resetAlarmTracking()

        container.appScope.launch {
            StayCleanupManager.cleanupStay(app, container)
        }

        _uiState.update {
            it.copy(
                route = RootRoute.THANK_YOU,
                stayPhase = StayPhase.ENDED,
                hasActiveWifiNetworks = false,
                showWifiPrePermission = false,
                showWifiFallbackCard = false,
                countdownMs = 0L,
            )
        }
    }

    private fun isPermissionDenied(error: Throwable?): Boolean {
        return error is FirebaseFirestoreException &&
            error.code == FirebaseFirestoreException.Code.PERMISSION_DENIED
    }

    override fun onCleared() {
        stayObserverJob?.cancel()
        boundaryTimerJob?.cancel()
        countdownTickerJob?.cancel()
        incomingCallsJob?.cancel()
        callTimerJob?.cancel()
        lockoutJob?.cancel()
        wifiConnectTimeoutJob?.cancel()
        cooldownJobs.values.forEach { it.cancel() }
        super.onCleared()
    }
}
