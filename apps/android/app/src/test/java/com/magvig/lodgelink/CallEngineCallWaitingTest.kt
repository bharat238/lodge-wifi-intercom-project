package com.magvig.lodgelink.call

import com.magvig.lodgelink.core.CallDirection
import com.magvig.lodgelink.core.CallDoc
import com.magvig.lodgelink.core.CallStatus
import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.IceCandidateData
import com.magvig.lodgelink.core.SdpData
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CallEngineCallWaitingTest {

    private class FakeAudio : AudioController {
        override fun startCallAudio(speakerOn: Boolean) {}
        override fun setSpeakerOn(speakerOn: Boolean) {}
        override fun stopCallAudio() {}
    }

    private class FakePeer : PeerConnectionAdapter {
        var releaseCount = 0
        override fun initialize(
            onLocalIceCandidate: (IceCandidateData) -> Unit,
            onConnectionFailed: () -> Unit,
            onConnected: () -> Unit,
            onControlMessage: (String) -> Unit,
        ): Result<Unit> = Result.success(Unit)
        override suspend fun createOffer(): Result<SdpData> = Result.success(SdpData("offer", "sdp"))
        override suspend fun createAnswer(): Result<SdpData> = Result.success(SdpData("answer", "sdp"))
        override suspend fun setLocalDescription(sdp: SdpData): Result<Unit> = Result.success(Unit)
        override suspend fun setRemoteDescription(sdp: SdpData): Result<Unit> = Result.success(Unit)
        override fun addIceCandidate(candidate: IceCandidateData) {}
        override fun setMuted(muted: Boolean) {}
        override fun release() { releaseCount++ }
    }

    private class FakeSignalling : CallSignalling {
        val docs = mutableMapOf<String, MutableStateFlow<CallDoc?>>()
        val statusUpdates = mutableListOf<Pair<String, CallStatus>>()

        fun updateDoc(doc: CallDoc) {
            docs.getOrPut(doc.id) { MutableStateFlow(null) }.value = doc
        }

        override suspend fun createOutgoingCall(
            stayId: String,
            roomNumber: String,
            hotelName: String,
            offer: SdpData,
        ): Result<String> {
            val doc = CallDoc(
                id = "call_wait_1",
                stayId = stayId,
                roomNumber = roomNumber,
                hotelName = hotelName,
                direction = CallDirection.GUEST_TO_RECEPTION,
                status = CallStatus.RINGING,
                offer = offer,
                lineBusy = false,
            )
            updateDoc(doc)
            return Result.success(doc.id)
        }

        override fun observeCall(callId: String): Flow<CallDoc?> =
            docs.getOrPut(callId) { MutableStateFlow(null) }

        override suspend fun answerCall(callId: String, answer: SdpData): Result<Unit> = Result.success(Unit)

        override suspend fun updateCallStatus(
            callId: String,
            status: CallStatus,
            setEndedAt: Boolean,
        ): Result<Unit> {
            statusUpdates.add(callId to status)
            val flow = docs.getOrPut(callId) { MutableStateFlow(null) }
            flow.value = flow.value?.copy(status = status)
            return Result.success(Unit)
        }

        override suspend fun addIceCandidate(
            callId: String,
            isCaller: Boolean,
            candidate: IceCandidateData,
        ): Result<Unit> = Result.success(Unit)

        override fun observeIceCandidates(callId: String, fromCaller: Boolean): Flow<IceCandidateData> =
            emptyFlow()
    }

    @Test
    fun timeoutConstants_are45sAnd5Minutes() {
        assertEquals(45_000L, Contract.CALL_RING_TIMEOUT_MS)
        assertEquals(300_000L, Contract.CALL_WAITING_TIMEOUT_MS)
    }

    @Test
    fun outgoingWithoutLineBusy_timesOutAt45sAsMissed() = runTest {
        val sig = FakeSignalling()
        val peer = FakePeer()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = FakeAudio(),
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()
        assertFalse(engine.state.value.isLineBusy)

        advanceTimeBy(44_999L)
        runCurrent()
        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)

        advanceTimeBy(1L)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.MISSED, engine.state.value.endReason)
        assertEquals(listOf("call_wait_1" to CallStatus.MISSED), sig.statusUpdates)

        advanceTimeBy(1_499L)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.MISSED, engine.state.value.endReason)

        advanceTimeBy(1L)
        runCurrent()
        assertEquals(CallUiPhase.IDLE, engine.state.value.phase)
    }

    @Test
    fun lineBusyTrue_extendsTimeoutTo5Minutes_andMarksMissedWithBusyTimeout() = runTest {
        val sig = FakeSignalling()
        val peer = FakePeer()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = FakeAudio(),
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()

        val initial = sig.docs["call_wait_1"]!!.value!!
        sig.updateDoc(initial.copy(lineBusy = true, status = CallStatus.RINGING))
        runCurrent()

        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)
        assertTrue(engine.state.value.isLineBusy)

        // Past normal 45s timeout — must keep waiting
        advanceTimeBy(45_000L)
        runCurrent()
        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)
        assertTrue(engine.state.value.isLineBusy)
        assertTrue(sig.statusUpdates.isEmpty())

        // Duplicate lineBusy snapshot must NOT reset the 5-minute timer
        advanceTimeBy(100_000L)
        runCurrent()
        sig.updateDoc(initial.copy(lineBusy = true, status = CallStatus.RINGING))
        runCurrent()

        // Remaining time to 300_000L is 155_000L
        advanceTimeBy(154_999L)
        runCurrent()
        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)

        advanceTimeBy(1L)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.BUSY_TIMEOUT, engine.state.value.endReason)
        assertEquals(listOf("call_wait_1" to CallStatus.MISSED), sig.statusUpdates)

        advanceTimeBy(4_999L)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.BUSY_TIMEOUT, engine.state.value.endReason)

        advanceTimeBy(1L)
        runCurrent()
        assertEquals(CallUiPhase.IDLE, engine.state.value.phase)
    }

    @Test
    fun lineBusyThenAnswered_connectsNormallyAndCancelsTimeout() = runTest {
        val sig = FakeSignalling()
        val peer = FakePeer()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = FakeAudio(),
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()

        val initial = sig.docs["call_wait_1"]!!.value!!
        sig.updateDoc(initial.copy(lineBusy = true, status = CallStatus.RINGING))
        runCurrent()
        assertTrue(engine.state.value.isLineBusy)

        advanceTimeBy(90_000L)
        runCurrent()
        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)

        sig.updateDoc(
            initial.copy(
                lineBusy = false,
                status = CallStatus.ANSWERED,
                answer = SdpData("answer", "sdp-answer"),
            ),
        )
        runCurrent()
        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)
        assertFalse(engine.state.value.isLineBusy)

        // Advancing well past 5 minutes does not end connected call
        advanceTimeBy(400_000L)
        runCurrent()
        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)
        assertTrue(sig.statusUpdates.isEmpty())
    }

    @Test
    fun lineBusyThenHangUp_marksEndedImmediately() = runTest {
        val sig = FakeSignalling()
        val peer = FakePeer()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = FakeAudio(),
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()

        val initial = sig.docs["call_wait_1"]!!.value!!
        sig.updateDoc(initial.copy(lineBusy = true, status = CallStatus.RINGING))
        runCurrent()
        assertTrue(engine.state.value.isLineBusy)

        engine.hangUp()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.LOCAL_END, engine.state.value.endReason)
        runCurrent()
        assertEquals(listOf("call_wait_1" to CallStatus.ENDED), sig.statusUpdates)

        advanceTimeBy(1_499L)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)

        advanceTimeBy(1L)
        runCurrent()
        assertEquals(CallUiPhase.IDLE, engine.state.value.phase)
    }

    @Test
    fun lineBusyClearsWhileRinging_clearsUiFlagAndKeepsExtendedTimeout() = runTest {
        val sig = FakeSignalling()
        val peer = FakePeer()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = FakeAudio(),
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()

        val initial = sig.docs["call_wait_1"]!!.value!!
        sig.updateDoc(initial.copy(lineBusy = true, status = CallStatus.RINGING))
        runCurrent()
        assertTrue(engine.state.value.isLineBusy)

        advanceTimeBy(60_000L)
        sig.updateDoc(initial.copy(lineBusy = false, status = CallStatus.RINGING))
        runCurrent()
        assertFalse(engine.state.value.isLineBusy)
        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)
    }
}
