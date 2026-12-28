package com.magvig.lodgelink.call

import com.magvig.lodgelink.core.CallDoc
import com.magvig.lodgelink.core.CallStatus
import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.IceCandidateData
import com.magvig.lodgelink.core.SdpData
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

enum class CallUiPhase {
    IDLE,
    OUTGOING_RINGING,
    INCOMING_RINGING,
    CONNECTING,
    CONNECTED,
    ENDED,
}

enum class CallEndReason {
    NONE,
    LOCAL_END,
    REMOTE_END,
    DECLINED,
    MISSED,
    BUSY_TIMEOUT,
    MIC_UNAVAILABLE,
    CONNECTION_FAILED,
}

data class CallState(
    val phase: CallUiPhase = CallUiPhase.IDLE,
    val callId: String? = null,
    val hotelName: String = "",
    val isOutgoing: Boolean = false,
    val isMuted: Boolean = false,
    val isSpeakerOn: Boolean = true,
    val isLineBusy: Boolean = false,
    val connectedAtMs: Long? = null,
    val endReason: CallEndReason = CallEndReason.NONE,
)

interface CallSignalling {
    suspend fun createOutgoingCall(
        stayId: String,
        roomNumber: String,
        hotelName: String,
        offer: SdpData,
    ): Result<String>
    fun observeCall(callId: String): Flow<CallDoc?>
    suspend fun answerCall(callId: String, answer: SdpData): Result<Unit>
    suspend fun updateCallStatus(callId: String, status: CallStatus, setEndedAt: Boolean): Result<Unit>
    suspend fun addIceCandidate(
        callId: String,
        isCaller: Boolean,
        candidate: IceCandidateData,
    ): Result<Unit>
    fun observeIceCandidates(callId: String, fromCaller: Boolean): Flow<IceCandidateData>
}

interface PeerConnectionAdapter {
    fun initialize(
        onLocalIceCandidate: (IceCandidateData) -> Unit,
        onConnectionFailed: () -> Unit,
        onConnected: () -> Unit,
        onControlMessage: (String) -> Unit = {},
    ): Result<Unit>
    suspend fun createOffer(): Result<SdpData>
    suspend fun createAnswer(): Result<SdpData>
    suspend fun setLocalDescription(sdp: SdpData): Result<Unit>
    suspend fun setRemoteDescription(sdp: SdpData): Result<Unit>
    fun addIceCandidate(candidate: IceCandidateData)
    fun setMuted(muted: Boolean)
    fun sendControlMessage(message: String): Boolean = false
    fun release()
}

interface AudioController {
    fun startCallAudio(speakerOn: Boolean)
    fun setSpeakerOn(speakerOn: Boolean)
    fun stopCallAudio()
}

/**
 * Pure call state machine and WebRTC signalling coordinator with zero UI dependencies.
 * Testable via fake CallSignalling, PeerConnectionAdapter, and AudioController.
 */
class CallEngine(
    private val signalling: CallSignalling,
    private val peerConnectionFactory: () -> PeerConnectionAdapter,
    private val audioController: AudioController,
    private val scope: CoroutineScope,
    private val signallingScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val nowMs: () -> Long = { System.currentTimeMillis() },
    private val ringTimeoutMs: Long = Contract.CALL_RING_TIMEOUT_MS,
    private val busyWaitTimeoutMs: Long = Contract.CALL_WAITING_TIMEOUT_MS,
    private val endedAutoDismissMs: Long = 1_500L,
    private val busyTimeoutAutoDismissMs: Long = 5_000L,
    private val byeCloseDelayMs: Long = 200L,
    private val mainDispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) {
    companion object {
        const val CONTROL_CHANNEL_NAME = "control"
        const val CONTROL_MESSAGE_BYE = "bye"
    }

    private val _state = MutableStateFlow(CallState())
    val state: StateFlow<CallState> = _state.asStateFlow()

    private var peer: PeerConnectionAdapter? = null
    private var callObserverJob: Job? = null
    private var iceObserverJob: Job? = null
    private var ringTimeoutJob: Job? = null
    private var endedDismissJob: Job? = null

    private var pendingIncomingDoc: CallDoc? = null
    private var remoteDescriptionSet = false
    private val bufferedRemoteCandidates = mutableListOf<IceCandidateData>()
    private var isLocalEnding = false
    private var callEnded = false
    private var callIsCaller = false
    private var busyTimeoutExtended = false

    val isBusy: Boolean
        get() = when (_state.value.phase) {
            CallUiPhase.IDLE, CallUiPhase.ENDED -> false
            else -> true
        }

    fun startOutgoingCall(stayId: String, roomNumber: String, hotelName: String) {
        if (isBusy) return
        endedDismissJob?.cancel()
        endedDismissJob = null
        resetInternalState()
        callIsCaller = true
        isLocalEnding = false
        callEnded = false

        _state.value = CallState(
            phase = CallUiPhase.OUTGOING_RINGING,
            hotelName = hotelName,
            isOutgoing = true,
            isSpeakerOn = true,
        )
        audioController.startCallAudio(speakerOn = true)

        val adapter = peerConnectionFactory()
        peer = adapter
        var createdCallId: String? = null
        val queuedLocalCandidates = mutableListOf<IceCandidateData>()

        val initResult = adapter.initialize(
            onLocalIceCandidate = { candidate ->
                val cid = createdCallId
                if (cid != null) {
                    signallingScope.launch { signalling.addIceCandidate(cid, isCaller = true, candidate) }
                } else {
                    synchronized(queuedLocalCandidates) { queuedLocalCandidates.add(candidate) }
                }
            },
            onConnectionFailed = {
                scope.launch(mainDispatcher) {
                    if (adapter !== peer) return@launch
                    endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
                }
            },
            onConnected = {
                scope.launch(mainDispatcher) {
                    if (adapter !== peer) return@launch
                    val cur = _state.value
                    if (!callEnded &&
                        (cur.phase == CallUiPhase.CONNECTING || cur.phase == CallUiPhase.OUTGOING_RINGING)
                    ) {
                        _state.value = cur.copy(
                            phase = CallUiPhase.CONNECTED,
                            isLineBusy = false,
                            connectedAtMs = cur.connectedAtMs ?: nowMs(),
                        )
                    }
                }
            },
            onControlMessage = { message ->
                scope.launch(mainDispatcher) {
                    if (adapter !== peer) return@launch
                    if (message == CONTROL_MESSAGE_BYE) {
                        handleRemoteBye()
                    }
                }
            },
        )

        if (initResult.isFailure) {
            finishLocally(CallEndReason.MIC_UNAVAILABLE, delayPeerRelease = false)
            return
        }

        scope.launch {
            try {
                val offer = adapter.createOffer().getOrElse {
                    finishLocally(CallEndReason.CONNECTION_FAILED, delayPeerRelease = false)
                    return@launch
                }
                adapter.setLocalDescription(offer).getOrElse {
                    finishLocally(CallEndReason.CONNECTION_FAILED, delayPeerRelease = false)
                    return@launch
                }
                val callId = signalling.createOutgoingCall(stayId, roomNumber, hotelName, offer)
                    .getOrElse {
                        finishLocally(CallEndReason.CONNECTION_FAILED, delayPeerRelease = false)
                        return@launch
                    }
                if (callEnded) {
                    signallingScope.launch {
                        signalling.updateCallStatus(callId, CallStatus.ENDED, setEndedAt = true)
                    }
                    return@launch
                }
                createdCallId = callId
                _state.value = _state.value.copy(callId = callId)

                // Flush any ICE candidates generated before Firestore returned callId
                val toFlush = synchronized(queuedLocalCandidates) {
                    val copy = queuedLocalCandidates.toList()
                    queuedLocalCandidates.clear()
                    copy
                }
                toFlush.forEach { cand ->
                    signallingScope.launch { signalling.addIceCandidate(callId, isCaller = true, cand) }
                }

                startRingTimeout(callId)
                observeCallDocument(callId)
                observeRemoteCandidates(callId, fromCaller = false)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                finishLocally(CallEndReason.CONNECTION_FAILED, delayPeerRelease = false)
            }
        }
    }

    /**
     * Surface an incoming call if the device is idle (including during the ENDED grace period).
     * Per contract: ignore any second ringing call while busy.
     */
    fun onIncomingRingingCall(call: CallDoc): Boolean {
        if (isBusy) return false
        if (pendingIncomingDoc?.id == call.id) return false
        endedDismissJob?.cancel()
        endedDismissJob = null
        resetInternalState()
        pendingIncomingDoc = call
        callIsCaller = false
        isLocalEnding = false
        callEnded = false

        _state.value = CallState(
            phase = CallUiPhase.INCOMING_RINGING,
            callId = call.id,
            hotelName = call.hotelName,
            isOutgoing = false,
            isSpeakerOn = true,
        )
        observeCallDocument(call.id)
        return true
    }

    fun answerIncomingCall() {
        val doc = pendingIncomingDoc ?: return
        val offer = doc.offer ?: run {
            finishLocally(CallEndReason.CONNECTION_FAILED, delayPeerRelease = false)
            return
        }
        if (_state.value.phase != CallUiPhase.INCOMING_RINGING) return

        _state.value = _state.value.copy(phase = CallUiPhase.CONNECTING, isSpeakerOn = true)
        audioController.startCallAudio(speakerOn = true)

        val adapter = peerConnectionFactory()
        peer = adapter
        val initResult = adapter.initialize(
            onLocalIceCandidate = { candidate ->
                signallingScope.launch { signalling.addIceCandidate(doc.id, isCaller = false, candidate) }
            },
            onConnectionFailed = {
                scope.launch(mainDispatcher) {
                    if (adapter !== peer) return@launch
                    endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
                }
            },
            onConnected = {
                scope.launch(mainDispatcher) {
                    if (adapter !== peer) return@launch
                    val cur = _state.value
                    if (!callEnded && cur.phase == CallUiPhase.CONNECTING) {
                        _state.value = cur.copy(
                            phase = CallUiPhase.CONNECTED,
                            connectedAtMs = cur.connectedAtMs ?: nowMs(),
                        )
                    }
                }
            },
            onControlMessage = { message ->
                scope.launch(mainDispatcher) {
                    if (adapter !== peer) return@launch
                    if (message == CONTROL_MESSAGE_BYE) {
                        handleRemoteBye()
                    }
                }
            },
        )
        if (initResult.isFailure) {
            endCurrentCall(CallEndReason.MIC_UNAVAILABLE, CallStatus.DECLINED, sendBye = false)
            return
        }

        observeRemoteCandidates(doc.id, fromCaller = true)

        scope.launch {
            try {
                adapter.setRemoteDescription(offer).getOrElse {
                    endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
                    return@launch
                }
                remoteDescriptionSet = true
                flushBufferedRemoteCandidates(adapter)

                val answer = adapter.createAnswer().getOrElse {
                    endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
                    return@launch
                }
                adapter.setLocalDescription(answer).getOrElse {
                    endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
                    return@launch
                }
                if (callEnded) return@launch
                signalling.answerCall(doc.id, answer).getOrElse {
                    endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
                    return@launch
                }
                val cur = _state.value
                if (!callEnded && cur.phase == CallUiPhase.CONNECTING) {
                    _state.value = cur.copy(
                        phase = CallUiPhase.CONNECTED,
                        connectedAtMs = cur.connectedAtMs ?: nowMs(),
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                endCurrentCall(CallEndReason.CONNECTION_FAILED, CallStatus.ENDED, sendBye = false)
            }
        }
    }

    fun declineIncomingCall() {
        val callId = _state.value.callId ?: pendingIncomingDoc?.id ?: return
        if (callEnded || _state.value.phase == CallUiPhase.ENDED) return
        isLocalEnding = true
        finishLocally(CallEndReason.DECLINED, delayPeerRelease = false)
        signallingScope.launch {
            signalling.updateCallStatus(callId, CallStatus.DECLINED, setEndedAt = true)
        }
    }

    fun hangUp() {
        val phase = _state.value.phase
        if (callEnded || phase == CallUiPhase.IDLE || phase == CallUiPhase.ENDED) return
        if (phase == CallUiPhase.INCOMING_RINGING && _state.value.callId != null) {
            declineIncomingCall()
            return
        }
        endCurrentCall(CallEndReason.LOCAL_END, CallStatus.ENDED, sendBye = true)
    }

    fun toggleMute() {
        val next = !_state.value.isMuted
        peer?.setMuted(next)
        _state.value = _state.value.copy(isMuted = next)
    }

    fun toggleSpeaker() {
        val next = !_state.value.isSpeakerOn
        audioController.setSpeakerOn(next)
        _state.value = _state.value.copy(isSpeakerOn = next)
    }

    fun dismissEndedState() {
        if (_state.value.phase == CallUiPhase.ENDED) {
            endedDismissJob?.cancel()
            endedDismissJob = null
            _state.value = CallState(phase = CallUiPhase.IDLE)
        }
    }

    fun forceStopForStayEnd() {
        endedDismissJob?.cancel()
        endedDismissJob = null
        val callId = _state.value.callId
        val wasBusy = isBusy
        val byeSent = if (wasBusy) {
            peer?.sendControlMessage(CONTROL_MESSAGE_BYE) == true
        } else {
            false
        }
        callEnded = true
        isLocalEnding = true
        if (callId != null && wasBusy) {
            signallingScope.launch {
                signalling.updateCallStatus(callId, CallStatus.ENDED, setEndedAt = true)
            }
        }
        resetInternalState(delayPeerRelease = byeSent)
        _state.value = CallState(phase = CallUiPhase.IDLE)
    }

    private fun handleRemoteBye() {
        if (callEnded || isLocalEnding) return
        val phase = _state.value.phase
        if (phase == CallUiPhase.IDLE || phase == CallUiPhase.ENDED) return
        finishLocally(CallEndReason.REMOTE_END, delayPeerRelease = false)
    }

    private fun startRingTimeout(callId: String, timeoutMs: Long = ringTimeoutMs) {
        ringTimeoutJob?.cancel()
        ringTimeoutJob = scope.launch {
            delay(timeoutMs)
            if (!callEnded &&
                _state.value.callId == callId &&
                _state.value.phase == CallUiPhase.OUTGOING_RINGING
            ) {
                isLocalEnding = true
                val reason = if (busyTimeoutExtended) {
                    CallEndReason.BUSY_TIMEOUT
                } else {
                    CallEndReason.MISSED
                }
                finishLocally(reason, delayPeerRelease = false)
                signallingScope.launch {
                    signalling.updateCallStatus(callId, CallStatus.MISSED, setEndedAt = true)
                }
            }
        }
    }

    private fun observeCallDocument(callId: String) {
        callObserverJob?.cancel()
        callObserverJob = scope.launch {
            signalling.observeCall(callId).collect { doc ->
                if (callEnded) return@collect
                if (doc == null) {
                    if (!isLocalEnding && isBusy) {
                        finishLocally(CallEndReason.REMOTE_END, delayPeerRelease = false)
                    }
                    return@collect
                }
                when (doc.status) {
                    CallStatus.ANSWERED -> {
                        if (callIsCaller && !remoteDescriptionSet && doc.answer != null) {
                            ringTimeoutJob?.cancel()
                            val adapter = peer ?: return@collect
                            adapter.setRemoteDescription(doc.answer).onSuccess {
                                remoteDescriptionSet = true
                                flushBufferedRemoteCandidates(adapter)
                                if (!callEnded) {
                                    _state.value = _state.value.copy(
                                        phase = CallUiPhase.CONNECTED,
                                        isLineBusy = false,
                                        connectedAtMs = _state.value.connectedAtMs ?: nowMs(),
                                    )
                                }
                            }.onFailure {
                                endCurrentCall(
                                    CallEndReason.CONNECTION_FAILED,
                                    CallStatus.ENDED,
                                    sendBye = true,
                                )
                            }
                        }
                    }
                    CallStatus.ENDED -> {
                        if (!isLocalEnding) {
                            finishLocally(CallEndReason.REMOTE_END, delayPeerRelease = false)
                        }
                    }
                    CallStatus.DECLINED -> {
                        if (!isLocalEnding) {
                            finishLocally(CallEndReason.DECLINED, delayPeerRelease = false)
                        }
                    }
                    CallStatus.MISSED -> {
                        if (!isLocalEnding) {
                            val reason = if (busyTimeoutExtended) {
                                CallEndReason.BUSY_TIMEOUT
                            } else {
                                CallEndReason.MISSED
                            }
                            finishLocally(reason, delayPeerRelease = false)
                        }
                    }
                    CallStatus.RINGING -> {
                        if (callIsCaller) {
                            val cur = _state.value
                            if (doc.lineBusy) {
                                if (!cur.isLineBusy) {
                                    _state.value = cur.copy(isLineBusy = true)
                                }
                                if (!busyTimeoutExtended) {
                                    busyTimeoutExtended = true
                                    startRingTimeout(callId, busyWaitTimeoutMs)
                                }
                            } else if (cur.isLineBusy) {
                                _state.value = cur.copy(isLineBusy = false)
                            }
                        } else if (doc.offer != null) {
                            pendingIncomingDoc = doc
                        }
                    }
                }
            }
        }
    }

    private fun observeRemoteCandidates(callId: String, fromCaller: Boolean) {
        iceObserverJob?.cancel()
        iceObserverJob = scope.launch {
            signalling.observeIceCandidates(callId, fromCaller).collect { candidate ->
                if (callEnded) return@collect
                val adapter = peer
                if (remoteDescriptionSet && adapter != null) {
                    adapter.addIceCandidate(candidate)
                } else {
                    synchronized(bufferedRemoteCandidates) {
                        bufferedRemoteCandidates.add(candidate)
                    }
                }
            }
        }
    }

    private fun flushBufferedRemoteCandidates(adapter: PeerConnectionAdapter) {
        val pending = synchronized(bufferedRemoteCandidates) {
            val copy = bufferedRemoteCandidates.toList()
            bufferedRemoteCandidates.clear()
            copy
        }
        pending.forEach { adapter.addIceCandidate(it) }
    }

    private fun endCurrentCall(reason: CallEndReason, status: CallStatus, sendBye: Boolean) {
        if (callEnded || isLocalEnding) return
        val phase = _state.value.phase
        if (phase == CallUiPhase.IDLE || phase == CallUiPhase.ENDED) return
        isLocalEnding = true
        val callId = _state.value.callId
        val byeSent = if (sendBye) {
            peer?.sendControlMessage(CONTROL_MESSAGE_BYE) == true
        } else {
            false
        }
        finishLocally(reason, delayPeerRelease = byeSent)
        if (callId != null) {
            signallingScope.launch {
                signalling.updateCallStatus(
                    callId = callId,
                    status = status,
                    setEndedAt = true,
                )
            }
        }
    }

    private fun finishLocally(reason: CallEndReason, delayPeerRelease: Boolean) {
        if (callEnded) return
        callEnded = true
        val hotelName = _state.value.hotelName
        val isOutgoing = _state.value.isOutgoing
        val isSpeakerOn = _state.value.isSpeakerOn
        resetInternalState(delayPeerRelease = delayPeerRelease)
        _state.value = CallState(
            phase = CallUiPhase.ENDED,
            hotelName = hotelName,
            isOutgoing = isOutgoing,
            isSpeakerOn = isSpeakerOn,
            endReason = reason,
        )
        val dismissDelayMs = if (reason == CallEndReason.BUSY_TIMEOUT) {
            busyTimeoutAutoDismissMs
        } else {
            endedAutoDismissMs
        }
        endedDismissJob?.cancel()
        endedDismissJob = scope.launch {
            delay(dismissDelayMs)
            if (_state.value.phase == CallUiPhase.ENDED) {
                _state.value = CallState(phase = CallUiPhase.IDLE)
            }
        }
    }

    private fun resetInternalState(delayPeerRelease: Boolean = false) {
        ringTimeoutJob?.cancel()
        ringTimeoutJob = null
        callObserverJob?.cancel()
        callObserverJob = null
        iceObserverJob?.cancel()
        iceObserverJob = null
        pendingIncomingDoc = null
        remoteDescriptionSet = false
        busyTimeoutExtended = false
        synchronized(bufferedRemoteCandidates) {
            bufferedRemoteCandidates.clear()
        }
        val activePeer = peer
        peer = null
        if (activePeer != null) {
            if (delayPeerRelease && byeCloseDelayMs > 0L) {
                signallingScope.launch {
                    delay(byeCloseDelayMs)
                    activePeer.release()
                }
            } else {
                activePeer.release()
            }
        }
        audioController.stopCallAudio()
    }
}
