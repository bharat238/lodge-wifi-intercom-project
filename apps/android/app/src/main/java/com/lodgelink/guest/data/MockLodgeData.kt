package com.lodgelink.guest.data

import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StayCodeFormatter
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.atomic.AtomicBoolean

enum class MockCallOutcome {
    ACCEPT,
    DECLINE,
    BUSY,
    NO_ANSWER,
    RECONNECTING
}

object MockLodgeData {
    const val MOCK_LODGE_NAME = "Demo Lodge"
    const val MOCK_ROOM = "Room 101"
    const val MOCK_GUEST_NAME = "Asha Patel"
    const val MOCK_WIFI_TOKEN = "7KQ4M9TX"
    const val MOCK_WIFI_SSID = "LodgeLink-Guest"
    const val MOCK_CAPTIVE_PORTAL_URL = "http://wifi.lodgelink.local/login"

    val MOCK_LODGE_INFO = LodgeInfo(
        lodgeName = MOCK_LODGE_NAME,
        wifiSsid = MOCK_WIFI_SSID,
        receptionHours = "07:00 – 23:00 IST",
        helpText = "Join $MOCK_WIFI_SSID, then enter your Wi-Fi token on the login page."
    )

    const val CODE_VALID_DEMO = "DEMO2345"
    val EXTRA_VALID_CODES = setOf("NEWSTAY1", "NEWSTAY2", "STAY2026")
    const val CODE_EXPIRED = "EXPIRED1"
    const val CODE_USED = "USEDCODE"
    const val CODE_LIMIT = "LIMIT000"
    const val CODE_OFFLINE = "OFFLINE0"
    const val CODE_ERROR = "ERROR000"

    const val CALL_RINGING_MS = 1_600L
    const val CALL_CONNECTING_MS = 1_200L
    const val CALL_NO_ANSWER_TIMEOUT_MS = 30_000L
    const val ACTIVATION_SIMULATED_DELAY_MS = 450L
    const val QUICK_REQUEST_SEND_MS = 450L
    const val QUICK_REQUEST_CONFIRM_MS = 2_000L

    fun defaultCheckoutMillis(fromMillis: Long = System.currentTimeMillis()): Long {
        val zone = ZoneId.of("Asia/Kolkata")
        val activationDate = Instant.ofEpochMilli(fromMillis).atZone(zone).toLocalDate()
        return activationDate
            .plusDays(1)
            .atTime(11, 0)
            .atZone(zone)
            .toInstant()
            .toEpochMilli()
    }
}

class MockLodgeEnvironment(
    private val storage: StaySessionStorage,
    private val clockMillis: () -> Long = { System.currentTimeMillis() }
) : ActivationGateway, CallGateway {

    private val _isOffline = MutableStateFlow(false)
    val isOffline: StateFlow<Boolean> = _isOffline.asStateFlow()

    private val _nextCallOutcome = MutableStateFlow(MockCallOutcome.ACCEPT)
    val nextCallOutcome: StateFlow<MockCallOutcome> = _nextCallOutcome.asStateFlow()

    private val _stayUpdates = MutableSharedFlow<StayStatusResult>(extraBufferCapacity = 8)
    private val _requestUpdates = MutableSharedFlow<Pair<QuickRequestType, QuickRequestStatus>>(extraBufferCapacity = 8)
    private val _callSignals = MutableSharedFlow<CallSignal>(extraBufferCapacity = 8)

    private val activeCallLock = AtomicBoolean(false)
    private var activeSessionCache: StaySession? = null

    override suspend fun activate(rawCode: String): ActivationResult {
        delay(MockLodgeData.ACTIVATION_SIMULATED_DELAY_MS)
        val normalized = StayCodeFormatter.normalize(rawCode)

        if (_isOffline.value || normalized == MockLodgeData.CODE_OFFLINE) {
            return ActivationResult.Failure(ActivationError.Offline)
        }

        if (!StayCodeFormatter.isValidLength(normalized)) {
            return ActivationResult.Failure(ActivationError.InvalidCode)
        }

        val codeHash = StayCodeFormatter.sha256Hex(normalized)
        if (normalized == MockLodgeData.CODE_USED || storage.isCodeUsed(codeHash)) {
            return ActivationResult.Failure(ActivationError.UsedCode)
        }

        return when {
            normalized == MockLodgeData.CODE_EXPIRED ->
                ActivationResult.Failure(ActivationError.ExpiredCode)

            normalized == MockLodgeData.CODE_LIMIT ->
                ActivationResult.Failure(ActivationError.RateLimited)

            normalized == MockLodgeData.CODE_ERROR ->
                ActivationResult.Failure(ActivationError.Generic)

            normalized == MockLodgeData.CODE_VALID_DEMO ||
                normalized in MockLodgeData.EXTRA_VALID_CODES -> {
                val now = clockMillis()
                val session = StaySession(
                    roomLabel = MockLodgeData.MOCK_ROOM,
                    guestName = MockLodgeData.MOCK_GUEST_NAME,
                    checkInTimeMillis = now,
                    validTillMillis = MockLodgeData.defaultCheckoutMillis(now),
                    wifiToken = MockLodgeData.MOCK_WIFI_TOKEN,
                    activationCodeHash = codeHash,
                    guestToken = "mock-guest-token-$codeHash",
                    wifiSsid = MockLodgeData.MOCK_WIFI_SSID,
                    captivePortalUrl = MockLodgeData.MOCK_CAPTIVE_PORTAL_URL
                )
                activeSessionCache = session
                ActivationResult.Success(session)
            }

            else -> ActivationResult.Failure(ActivationError.InvalidCode)
        }
    }

    override suspend fun checkStayStatus(currentSession: StaySession): StayStatusResult {
        val session = activeSessionCache ?: currentSession
        if (clockMillis() >= session.validTillMillis) {
            return StayStatusResult.CheckedOut
        }
        if (_isOffline.value) {
            return StayStatusResult.Offline
        }
        return StayStatusResult.Active(session = session, wasExtended = false)
    }

    override suspend fun logout(currentSession: StaySession?) {
        activeSessionCache = null
    }

    override fun connectSession(session: StaySession) {
        activeSessionCache = session
    }

    override fun disconnectSession() {
        activeSessionCache = null
    }

    override fun observeStayUpdates(): Flow<StayStatusResult> = _stayUpdates.asSharedFlow()

    override fun observeRequestUpdates(): Flow<Pair<QuickRequestType, QuickRequestStatus>> =
        _requestUpdates.asSharedFlow()

    override suspend fun loadLodgeInfo(): LodgeInfo? = MockLodgeData.MOCK_LODGE_INFO

    override fun submitQuickRequest(
        type: QuickRequestType,
        currentSession: StaySession?
    ): Flow<QuickRequestStatus> = flow {
        emit(QuickRequestStatus.Sending)
        delay(MockLodgeData.QUICK_REQUEST_SEND_MS)
        emit(QuickRequestStatus.Requested(clockMillis()))
        delay(MockLodgeData.QUICK_REQUEST_CONFIRM_MS)
        emit(QuickRequestStatus.Confirmed(clockMillis()))
    }

    override fun startCall(): Flow<CallSignal> = flow {
        if (!activeCallLock.compareAndSet(false, true)) {
            emit(CallSignal.Busy)
            return@flow
        }
        try {
            if (_isOffline.value) {
                emit(CallSignal.Offline)
                return@flow
            }

            emit(CallSignal.Ringing)
            val outcome = _nextCallOutcome.value

            when (outcome) {
                MockCallOutcome.DECLINE -> {
                    delay(MockLodgeData.CALL_RINGING_MS)
                    emit(CallSignal.Declined)
                }

                MockCallOutcome.BUSY -> {
                    delay(MockLodgeData.CALL_RINGING_MS)
                    emit(CallSignal.Busy)
                }

                MockCallOutcome.NO_ANSWER -> {
                    delay(MockLodgeData.CALL_NO_ANSWER_TIMEOUT_MS)
                    emit(CallSignal.NoAnswer)
                }

                MockCallOutcome.ACCEPT, MockCallOutcome.RECONNECTING -> {
                    delay(MockLodgeData.CALL_RINGING_MS)
                    if (_isOffline.value) {
                        emit(CallSignal.Offline)
                        return@flow
                    }
                    emit(CallSignal.Connecting)
                    delay(MockLodgeData.CALL_CONNECTING_MS)
                    emit(CallSignal.Connected)

                    if (outcome == MockCallOutcome.RECONNECTING) {
                        delay(2_500L)
                        emit(CallSignal.Reconnecting)
                        delay(2_500L)
                        emit(CallSignal.Connected)
                    }

                    _callSignals.collect { signal ->
                        emit(signal)
                    }
                }
            }
        } finally {
            activeCallLock.set(false)
        }
    }

    override suspend fun endCall() {
        activeCallLock.set(false)
    }

    override suspend fun setMuted(muted: Boolean) = Unit

    override suspend fun setSpeaker(speakerOn: Boolean) = Unit

    override suspend fun requestCallback(): Boolean {
        delay(400L)
        return !_isOffline.value
    }

    // --- Developer switch helpers (Debug builds only) ---

    fun setOffline(offline: Boolean) {
        _isOffline.value = offline
        val session = activeSessionCache ?: storage.loadSession()
        if (session != null) {
            if (offline) {
                _stayUpdates.tryEmit(StayStatusResult.Offline)
            } else {
                _stayUpdates.tryEmit(StayStatusResult.Active(session, wasExtended = false))
            }
        }
    }

    fun setNextCallOutcome(outcome: MockCallOutcome) {
        _nextCallOutcome.value = outcome
    }

    fun triggerCallSignal(signal: CallSignal) {
        _callSignals.tryEmit(signal)
    }

    fun triggerExtendStay(extraHours: Long = 24L) {
        val current = activeSessionCache ?: storage.loadSession() ?: return
        val extended = current.copy(
            validTillMillis = current.validTillMillis + extraHours * 3_600_000L
        )
        activeSessionCache = extended
        storage.saveSession(extended)
        _stayUpdates.tryEmit(StayStatusResult.Active(extended, wasExtended = true))
    }

    fun triggerTwoHourWarningWindow() {
        val current = activeSessionCache ?: storage.loadSession() ?: return
        val now = clockMillis()
        val updated = current.copy(
            checkInTimeMillis = now - 22L * 3_600_000L,
            validTillMillis = now + 75L * 60_000L
        )
        activeSessionCache = updated
        storage.saveSession(updated)
        _stayUpdates.tryEmit(StayStatusResult.Active(updated, wasExtended = false))
    }

    fun triggerCheckOut() {
        activeSessionCache = null
        _stayUpdates.tryEmit(StayStatusResult.CheckedOut)
    }

    fun triggerUnauthorised() {
        activeSessionCache = null
        _stayUpdates.tryEmit(StayStatusResult.Unauthorised)
    }

    fun triggerExpireCheckoutNow() {
        val current = activeSessionCache ?: storage.loadSession() ?: return
        val expired = current.copy(validTillMillis = clockMillis() - 1_000L)
        activeSessionCache = expired
        storage.saveSession(expired)
        _stayUpdates.tryEmit(StayStatusResult.CheckedOut)
    }

    fun createPreviewSession(nowMillis: Long = clockMillis()): StaySession {
        val session = StaySession(
            roomLabel = MockLodgeData.MOCK_ROOM,
            guestName = MockLodgeData.MOCK_GUEST_NAME,
            checkInTimeMillis = nowMillis,
            validTillMillis = MockLodgeData.defaultCheckoutMillis(nowMillis),
            wifiToken = MockLodgeData.MOCK_WIFI_TOKEN,
            activationCodeHash = StayCodeFormatter.sha256Hex(MockLodgeData.CODE_VALID_DEMO),
            guestToken = "mock-preview-token",
            wifiSsid = MockLodgeData.MOCK_WIFI_SSID,
            captivePortalUrl = MockLodgeData.MOCK_CAPTIVE_PORTAL_URL
        )
        activeSessionCache = session
        return session
    }

    fun resetMockState() {
        _isOffline.value = false
        _nextCallOutcome.value = MockCallOutcome.ACCEPT
        activeSessionCache = null
        activeCallLock.set(false)
    }
}
