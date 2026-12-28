package com.magvig.lodgelink.call

import com.magvig.lodgelink.core.CallDirection
import com.magvig.lodgelink.core.CallDoc
import com.magvig.lodgelink.core.CallStatus
import com.magvig.lodgelink.core.IceCandidateData
import com.magvig.lodgelink.core.SdpData
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CallEngineSpeakerAndStatsTest {

    private class FakeAudioController : AudioController {
        val startedWithSpeaker = mutableListOf<Boolean>()
        val speakerChanges = mutableListOf<Boolean>()
        var stopCalls = 0

        override fun startCallAudio(speakerOn: Boolean) {
            startedWithSpeaker.add(speakerOn)
        }

        override fun setSpeakerOn(speakerOn: Boolean) {
            speakerChanges.add(speakerOn)
        }

        override fun stopCallAudio() {
            stopCalls++
        }
    }

    private class FakeSignalling(
        initialDoc: CallDoc? = null,
        private val statusWriteGate: CompletableDeferred<Unit>? = null,
    ) : CallSignalling {
        private val docs = mutableMapOf<String, MutableStateFlow<CallDoc?>>().apply {
            if (initialDoc != null) put(initialDoc.id, MutableStateFlow(initialDoc))
        }
        val statusUpdates = mutableListOf<Pair<String, CallStatus>>()

        fun putDoc(doc: CallDoc) {
            docs.getOrPut(doc.id) { MutableStateFlow(null) }.value = doc
        }

        override suspend fun createOutgoingCall(
            stayId: String,
            roomNumber: String,
            hotelName: String,
            offer: SdpData,
        ): Result<String> {
            val doc = CallDoc(
                id = "call_1",
                stayId = stayId,
                roomNumber = roomNumber,
                hotelName = hotelName,
                direction = CallDirection.GUEST_TO_RECEPTION,
                status = CallStatus.RINGING,
                offer = offer,
            )
            putDoc(doc)
            return Result.success(doc.id)
        }

        override fun observeCall(callId: String): Flow<CallDoc?> =
            docs.getOrPut(callId) { MutableStateFlow(null) }

        override suspend fun answerCall(callId: String, answer: SdpData): Result<Unit> {
            val flow = docs.getOrPut(callId) { MutableStateFlow(null) }
            flow.value = flow.value?.copy(status = CallStatus.ANSWERED, answer = answer)
            return Result.success(Unit)
        }

        override suspend fun updateCallStatus(
            callId: String,
            status: CallStatus,
            setEndedAt: Boolean,
        ): Result<Unit> {
            statusWriteGate?.await()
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

    private class FakePeerConnectionAdapter(
        private val controlSendSucceeds: Boolean = true,
    ) : PeerConnectionAdapter {
        private var onConnectedCallback: (() -> Unit)? = null
        private var onConnectionFailedCallback: (() -> Unit)? = null
        private var onControlMessageCallback: ((String) -> Unit)? = null
        val sentMessages = mutableListOf<String>()
        @Volatile var releaseCount = 0
        @Volatile var releaseThreadName: String? = null
        @Volatile var onRelease: (() -> Unit)? = null

        override fun initialize(
            onLocalIceCandidate: (IceCandidateData) -> Unit,
            onConnectionFailed: () -> Unit,
            onConnected: () -> Unit,
            onControlMessage: (String) -> Unit,
        ): Result<Unit> {
            onConnectionFailedCallback = onConnectionFailed
            onConnectedCallback = onConnected
            onControlMessageCallback = onControlMessage
            return Result.success(Unit)
        }

        fun simulateConnected() {
            onConnectedCallback?.invoke()
        }

        fun simulateConnectionFailed() {
            onConnectionFailedCallback?.invoke()
        }

        fun simulateRemoteControl(message: String) {
            onControlMessageCallback?.invoke(message)
        }

        override suspend fun createOffer(): Result<SdpData> = Result.success(SdpData("offer", "sdp"))
        override suspend fun createAnswer(): Result<SdpData> = Result.success(SdpData("answer", "sdp"))
        override suspend fun setLocalDescription(sdp: SdpData): Result<Unit> = Result.success(Unit)
        override suspend fun setRemoteDescription(sdp: SdpData): Result<Unit> = Result.success(Unit)
        override fun addIceCandidate(candidate: IceCandidateData) {}
        override fun setMuted(muted: Boolean) {}

        override fun sendControlMessage(message: String): Boolean {
            sentMessages.add(message)
            return controlSendSucceeds
        }

        override fun release() {
            releaseThreadName = Thread.currentThread().name
            releaseCount++
            onRelease?.invoke()
        }
    }

    private fun incomingDoc(id: String) = CallDoc(
        id = id,
        stayId = "ABCDEFGHJK",
        roomNumber = "101",
        hotelName = "Pine Lodge",
        direction = CallDirection.RECEPTION_TO_GUEST,
        status = CallStatus.RINGING,
        offer = SdpData("offer", "sdp"),
    )

    @Test
    fun outgoingCall_startsWithSpeakerOn_andAutoDismissesAfter1500ms() = runTest {
        val audio = FakeAudioController()
        val sig = FakeSignalling()
        val peer = FakePeerConnectionAdapter()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = audio,
            scope = backgroundScope,
            signallingScope = backgroundScope,
            endedAutoDismissMs = 1_500L,
            byeCloseDelayMs = 200L,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        assertEquals(listOf(true), audio.startedWithSpeaker)
        assertTrue(engine.state.value.isSpeakerOn)
        runCurrent()

        peer.simulateConnected()
        runCurrent()
        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)
        assertTrue(engine.state.value.isSpeakerOn)

        engine.toggleSpeaker()
        assertFalse(engine.state.value.isSpeakerOn)
        assertEquals(listOf(false), audio.speakerChanges)

        engine.toggleSpeaker()
        assertTrue(engine.state.value.isSpeakerOn)
        assertEquals(listOf(false, true), audio.speakerChanges)

        engine.hangUp()
        // Immediately ENDED before delayed release completes
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertTrue(engine.state.value.isSpeakerOn)
        assertEquals(listOf("bye"), peer.sentMessages)
        assertEquals(0, peer.releaseCount)

        advanceTimeBy(200L)
        runCurrent()
        assertEquals(1, peer.releaseCount)
        assertEquals(listOf("call_1" to CallStatus.ENDED), sig.statusUpdates)

        // Still ENDED before 1.5s finishes
        advanceTimeBy(1_299L)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)

        // Auto-returns to IDLE at 1.5s
        advanceTimeBy(1L)
        runCurrent()
        assertEquals(CallUiPhase.IDLE, engine.state.value.phase)
    }

    @Test
    fun hangUp_showsEndedAndStopsAudioImmediately_beforeFirestoreWriteCompletes() = runTest {
        val gate = CompletableDeferred<Unit>()
        val audio = FakeAudioController()
        val sig = FakeSignalling(statusWriteGate = gate)
        val peer = FakePeerConnectionAdapter()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = audio,
            scope = backgroundScope,
            signallingScope = backgroundScope,
            endedAutoDismissMs = 1_500L,
            byeCloseDelayMs = 200L,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()
        val stopsBefore = audio.stopCalls

        engine.hangUp()
        // Immediate local end even while Firestore write is blocked
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.LOCAL_END, engine.state.value.endReason)
        assertEquals(stopsBefore + 1, audio.stopCalls)
        assertTrue(sig.statusUpdates.isEmpty())

        // Release Firestore gate; write completes in signallingScope
        gate.complete(Unit)
        advanceTimeBy(250L)
        runCurrent()
        assertEquals(listOf("call_1" to CallStatus.ENDED), sig.statusUpdates)
    }

    @Test
    fun decline_showsEndedImmediately_andWritesDeclinedInBackground() = runTest {
        val gate = CompletableDeferred<Unit>()
        val incoming = incomingDoc("call_in_1")
        val audio = FakeAudioController()
        val sig = FakeSignalling(initialDoc = incoming, statusWriteGate = gate)
        val peer = FakePeerConnectionAdapter()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = audio,
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        assertTrue(engine.onIncomingRingingCall(incoming))
        assertEquals(CallUiPhase.INCOMING_RINGING, engine.state.value.phase)

        engine.declineIncomingCall()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.DECLINED, engine.state.value.endReason)
        assertTrue(sig.statusUpdates.isEmpty())

        gate.complete(Unit)
        runCurrent()
        assertEquals(listOf("call_in_1" to CallStatus.DECLINED), sig.statusUpdates)
    }

    @Test
    fun remoteBye_endsImmediately_andNeverEndsTwiceWhenFirestoreEchoes() = runTest {
        val incoming = incomingDoc("call_in_2")
        val audio = FakeAudioController()
        val sig = FakeSignalling(initialDoc = incoming)
        val peer = FakePeerConnectionAdapter()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = audio,
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        assertTrue(engine.onIncomingRingingCall(incoming))
        engine.answerIncomingCall()
        runCurrent()
        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)
        assertTrue(engine.state.value.isSpeakerOn)
        assertEquals(listOf(true), audio.startedWithSpeaker)
        val stopsBefore = audio.stopCalls

        peer.simulateRemoteControl("bye")
        // Dispatched onto mainDispatcher — must not end synchronously on callback thread
        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)
        runCurrent()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
        assertEquals(CallEndReason.REMOTE_END, engine.state.value.endReason)
        assertEquals(stopsBefore + 1, audio.stopCalls)

        // Firestore fallback echoes ENDED -> ignored, no second stop/release
        sig.putDoc(incoming.copy(status = CallStatus.ENDED))
        runCurrent()
        assertEquals(stopsBefore + 1, audio.stopCalls)
        assertEquals(1, peer.releaseCount)
    }

    @Test
    fun newIncomingCallDuringEndedGracePeriod_ringsImmediately() = runTest {
        val first = incomingDoc("call_first")
        val second = incomingDoc("call_second")
        val audio = FakeAudioController()
        val sig = FakeSignalling(initialDoc = first)
        val peer = FakePeerConnectionAdapter()
        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { peer },
            audioController = audio,
            scope = backgroundScope,
            signallingScope = backgroundScope,
            endedAutoDismissMs = 1_500L,
            mainDispatcher = StandardTestDispatcher(testScheduler),
        )

        assertTrue(engine.onIncomingRingingCall(first))
        engine.declineIncomingCall()
        assertEquals(CallUiPhase.ENDED, engine.state.value.phase)

        // 500ms into the 1.5s ended grace period, a new call arrives
        advanceTimeBy(500L)
        sig.putDoc(second)
        assertTrue(engine.onIncomingRingingCall(second))
        assertEquals(CallUiPhase.INCOMING_RINGING, engine.state.value.phase)
        assertEquals("call_second", engine.state.value.callId)

        // Old auto-dismiss timer must NOT clear the new incoming call
        advanceTimeBy(1_500L)
        runCurrent()
        assertEquals(CallUiPhase.INCOMING_RINGING, engine.state.value.phase)
        assertEquals("call_second", engine.state.value.callId)
    }

    @Test
    fun outgoingCallbacks_dispatchToMainDispatcher_notWebRtcThread() = runTest {
        val mainExecutor = Executors.newSingleThreadExecutor { r -> Thread(r, "test-main-thread") }
        val mainDispatcher = mainExecutor.asCoroutineDispatcher()
        try {
            val audio = FakeAudioController()
            val sig = FakeSignalling()
            val peer = FakePeerConnectionAdapter()
            val released = CountDownLatch(1)
            peer.onRelease = { released.countDown() }

            val engine = CallEngine(
                signalling = sig,
                peerConnectionFactory = { peer },
                audioController = audio,
                scope = backgroundScope,
                signallingScope = backgroundScope,
                mainDispatcher = mainDispatcher,
            )

            engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
            runCurrent()

            // Gate main thread so callback cannot race ahead of our assertion
            val gate1 = CountDownLatch(1)
            mainExecutor.execute { gate1.await(2, TimeUnit.SECONDS) }

            // Fire onConnected from a simulated WebRTC thread
            val connectedThread = Thread({ peer.simulateConnected() }, "webrtc-signalling-1")
            connectedThread.start()
            connectedThread.join()

            assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)
            gate1.countDown()

            // Wait for main dispatcher to apply onConnected
            val mainSynced = CountDownLatch(1)
            mainExecutor.execute { mainSynced.countDown() }
            assertTrue(mainSynced.await(2, TimeUnit.SECONDS))
            assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)

            // Gate main thread again before firing onControlMessage("bye")
            val gate2 = CountDownLatch(1)
            mainExecutor.execute { gate2.await(2, TimeUnit.SECONDS) }

            // Fire onControlMessage("bye") from a simulated WebRTC thread
            var releaseCountOnWebRtcThread = -1
            val byeThread = Thread({
                peer.simulateRemoteControl("bye")
                releaseCountOnWebRtcThread = peer.releaseCount
            }, "webrtc-signalling-2")
            byeThread.start()
            byeThread.join()

            assertEquals(0, releaseCountOnWebRtcThread)
            gate2.countDown()

            assertTrue(released.await(2, TimeUnit.SECONDS))
            assertTrue(
                "Expected release on test-main-thread, was ${peer.releaseThreadName}",
                peer.releaseThreadName?.startsWith("test-main-thread") == true,
            )
            assertNotEquals("webrtc-signalling-2", peer.releaseThreadName)
            assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
            assertEquals(CallEndReason.REMOTE_END, engine.state.value.endReason)
        } finally {
            mainDispatcher.close()
            mainExecutor.shutdownNow()
        }
    }

    @Test
    fun incomingConnectionFailed_dispatchesToMainDispatcher_notWebRtcThread() = runTest {
        val mainExecutor = Executors.newSingleThreadExecutor { r -> Thread(r, "test-main-thread") }
        val mainDispatcher = mainExecutor.asCoroutineDispatcher()
        try {
            val incoming = incomingDoc("call_in_fail")
            val audio = FakeAudioController()
            val sig = FakeSignalling(initialDoc = incoming)
            val peer = FakePeerConnectionAdapter()
            val released = CountDownLatch(1)
            peer.onRelease = { released.countDown() }

            val engine = CallEngine(
                signalling = sig,
                peerConnectionFactory = { peer },
                audioController = audio,
                scope = backgroundScope,
                signallingScope = backgroundScope,
                mainDispatcher = mainDispatcher,
            )

            assertTrue(engine.onIncomingRingingCall(incoming))
            engine.answerIncomingCall()
            runCurrent()

            val gate = CountDownLatch(1)
            mainExecutor.execute { gate.await(2, TimeUnit.SECONDS) }

            var releaseCountOnWebRtcThread = -1
            val failThread = Thread({
                peer.simulateConnectionFailed()
                releaseCountOnWebRtcThread = peer.releaseCount
            }, "webrtc-signalling-3")
            failThread.start()
            failThread.join()

            assertEquals(0, releaseCountOnWebRtcThread)
            gate.countDown()

            assertTrue(released.await(2, TimeUnit.SECONDS))
            assertTrue(
                "Expected release on test-main-thread, was ${peer.releaseThreadName}",
                peer.releaseThreadName?.startsWith("test-main-thread") == true,
            )
            assertNotEquals("webrtc-signalling-3", peer.releaseThreadName)
            assertEquals(CallUiPhase.ENDED, engine.state.value.phase)
            assertEquals(CallEndReason.CONNECTION_FAILED, engine.state.value.endReason)
        } finally {
            mainDispatcher.close()
            mainExecutor.shutdownNow()
        }
    }

    @Test
    fun staleAdapterCallbacks_areIgnored_forOutgoingAndIncomingCalls() = runTest {
        val audio = FakeAudioController()
        val sig = FakeSignalling()
        val oldAdapter = FakePeerConnectionAdapter()
        val newAdapter = FakePeerConnectionAdapter()
        val adapters = ArrayDeque(listOf(oldAdapter, newAdapter))
        val dispatcher = StandardTestDispatcher(testScheduler)

        val engine = CallEngine(
            signalling = sig,
            peerConnectionFactory = { adapters.removeFirst() },
            audioController = audio,
            scope = backgroundScope,
            signallingScope = backgroundScope,
            mainDispatcher = dispatcher,
        )

        // Start outgoing call 1 with oldAdapter, then hang up
        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()
        engine.hangUp()
        advanceTimeBy(250L)
        runCurrent()
        assertEquals(1, oldAdapter.releaseCount)

        // Start incoming call 2 with newAdapter
        val incoming = incomingDoc("call_new")
        sig.putDoc(incoming)
        assertTrue(engine.onIncomingRingingCall(incoming))
        engine.answerIncomingCall()
        runCurrent()
        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)

        // Fire all callbacks on oldAdapter — must be ignored completely
        oldAdapter.simulateConnectionFailed()
        oldAdapter.simulateRemoteControl("bye")
        oldAdapter.simulateConnected()
        runCurrent()

        assertEquals(CallUiPhase.CONNECTED, engine.state.value.phase)
        assertEquals(0, newAdapter.releaseCount)
        assertEquals(1, oldAdapter.releaseCount)

        // Now start a fresh outgoing call after ending call 2 and ensure call 2's adapter is ignored too
        engine.hangUp()
        advanceTimeBy(250L)
        runCurrent()
        assertEquals(1, newAdapter.releaseCount)

        val thirdAdapter = FakePeerConnectionAdapter()
        adapters.addLast(thirdAdapter)
        engine.startOutgoingCall("ABCDEFGHJK", "101", "Pine Lodge")
        runCurrent()
        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)

        newAdapter.simulateConnected()
        newAdapter.simulateConnectionFailed()
        newAdapter.simulateRemoteControl("bye")
        runCurrent()

        assertEquals(CallUiPhase.OUTGOING_RINGING, engine.state.value.phase)
        assertEquals(0, thirdAdapter.releaseCount)
    }
}
