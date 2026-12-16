package com.lodgelink.guest.data

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StayStatusResult
import io.socket.client.IO
import io.socket.client.Socket
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import org.json.JSONObject
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.audio.JavaAudioDeviceModule
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

data class TurnCredentials(
    val turnUrl: String,
    val turnUsername: String,
    val turnPassword: String
)

object LodgeSocketPayloadParser {
    fun parseTurnCredentials(payload: JSONObject?): TurnCredentials? {
        if (payload == null) return null
        val url = payload.optString("turnUrl", "").trim()
            .ifEmpty { payload.optJSONArray("turnUrls")?.optString(0).orEmpty().trim() }
        val username = payload.optString("turnUsername", "").trim()
        val password = payload.optString("turnPassword", "").trim()
        if (url.isEmpty() || username.isEmpty() || password.isEmpty()) return null
        return TurnCredentials(
            turnUrl = url,
            turnUsername = username,
            turnPassword = password
        )
    }

    fun parseIceCandidate(payload: JSONObject?): IceCandidate? {
        if (payload == null) return null
        val candidateObj = payload.optJSONObject("candidate") ?: payload
        val sdp = candidateObj.optString("candidate", "").trim()
        if (sdp.isEmpty()) return null
        val sdpMid = candidateObj.optString("sdpMid", "").takeIf { it.isNotBlank() } ?: "0"
        val sdpMLineIndex = candidateObj.optInt("sdpMLineIndex", 0)
        return IceCandidate(sdpMid, sdpMLineIndex, sdp)
    }

    fun parseSessionDescription(
        payload: JSONObject?,
        defaultType: SessionDescription.Type
    ): SessionDescription? {
        if (payload == null) return null
        val sdp = payload.optString("sdp", "").trim()
        if (sdp.isEmpty()) return null
        val typeStr = payload.optString("type", "").trim().lowercase()
        val type = when (typeStr) {
            "offer" -> SessionDescription.Type.OFFER
            "answer" -> SessionDescription.Type.ANSWER
            else -> defaultType
        }
        return SessionDescription(type, sdp)
    }
}

class LodgeSocketWebRtcClient(
    private val appContext: Context,
    private val baseUrlProvider: () -> String = { BuildConfig.BASE_URL.trimEnd('/') },
    private val clockMillis: () -> Long = { System.currentTimeMillis() }
) : CallGateway {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val socketHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val _stayUpdates = MutableSharedFlow<StayStatusResult>(extraBufferCapacity = 16)
    private val _requestUpdates = MutableSharedFlow<Pair<QuickRequestType, QuickRequestStatus>>(extraBufferCapacity = 16)
    private val _internalCallSignals = MutableSharedFlow<CallSignal>(extraBufferCapacity = 16)

    private val callInProgress = AtomicBoolean(false)
    private var socket: Socket? = null
    private var connectedToken: String? = null
    private var connectedBaseUrl: String? = null

    private var audioDeviceModule: JavaAudioDeviceModule? = null
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var peerConnection: PeerConnection? = null
    private var audioSource: AudioSource? = null
    private var localAudioTrack: AudioTrack? = null

    private var isMutedState = false
    private var isSpeakerState = false
    private var previousAudioMode: Int? = null
    private var previousSpeakerphone: Boolean? = null
    private var remoteOfferPendingTurn: SessionDescription? = null
    private var callbackDelayJob: Job? = null

    fun observeStayUpdates(): Flow<StayStatusResult> = _stayUpdates.asSharedFlow()

    fun observeRequestUpdates(): Flow<Pair<QuickRequestType, QuickRequestStatus>> =
        _requestUpdates.asSharedFlow()

    @Synchronized
    fun connect(guestToken: String) {
        if (guestToken.isBlank()) return
        val baseUrl = baseUrlProvider().trimEnd('/')
        if (socket != null && connectedToken == guestToken && connectedBaseUrl == baseUrl) {
            if (socket?.connected() != true) {
                socket?.connect()
            }
            return
        }

        disconnectInternal()
        connectedToken = guestToken
        connectedBaseUrl = baseUrl

        val options = IO.Options().apply {
            auth = mapOf("token" to guestToken)
            callFactory = socketHttpClient
            webSocketFactory = socketHttpClient
            reconnection = true
        }

        val newSocket = IO.socket(guestNamespaceUrl(baseUrl), options)
        registerSocketListeners(newSocket)
        socket = newSocket
        newSocket.connect()
    }

    @Synchronized
    fun disconnect() {
        disconnectInternal()
        scope.launch { cleanupCallResources(emitEndToServer = false) }
    }

    @Synchronized
    private fun disconnectInternal() {
        socket?.let { existing ->
            runCatching {
                existing.off()
                existing.disconnect()
                existing.close()
            }
        }
        socket = null
        connectedToken = null
        connectedBaseUrl = null
    }

    private fun registerSocketListeners(sock: Socket) {
        sock.on(Socket.EVENT_CONNECT) {
            // Connected to lodge Socket.IO server
        }

        sock.on(Socket.EVENT_DISCONNECT) {
            if (callInProgress.get()) {
                _internalCallSignals.tryEmit(CallSignal.Reconnecting)
            }
        }

        sock.on(Socket.EVENT_CONNECT_ERROR) { args ->
            val raw = args.firstOrNull()?.toString().orEmpty().lowercase()
            if (raw.contains("401") || raw.contains("unauthorized") || raw.contains("revoked")) {
                _stayUpdates.tryEmit(StayStatusResult.Unauthorised)
            } else if (callInProgress.get()) {
                _internalCallSignals.tryEmit(CallSignal.Offline)
            }
        }

        sock.on("booking:revoked") {
            _stayUpdates.tryEmit(StayStatusResult.Unauthorised)
        }

        sock.on("request:updated") { args ->
            val payload = args.firstOrNull() as? JSONObject ?: return@on
            val parsed = LodgeApiParser.parseSingleRequestObject(payload, clockMillis())
                ?: return@on
            _requestUpdates.tryEmit(parsed)
        }

        sock.on("call:accepted") { args ->
            val payload = args.firstOrNull() as? JSONObject
            val creds = LodgeSocketPayloadParser.parseTurnCredentials(payload)
            if (creds == null) {
                _internalCallSignals.tryEmit(CallSignal.Offline)
                scope.launch { cleanupCallResources(emitEndToServer = true) }
                return@on
            }
            _internalCallSignals.tryEmit(CallSignal.Connecting)
            scope.launch {
                startWebRtcWithRelay(creds)
            }
        }

        sock.on("call:declined") {
            _internalCallSignals.tryEmit(CallSignal.Declined)
            scope.launch { cleanupCallResources(emitEndToServer = false) }
        }

        sock.on("call:busy") {
            _internalCallSignals.tryEmit(CallSignal.Busy)
            scope.launch { cleanupCallResources(emitEndToServer = false) }
        }

        sock.on("call:ended") {
            _internalCallSignals.tryEmit(CallSignal.EndedByRemote)
            scope.launch { cleanupCallResources(emitEndToServer = false) }
        }

        sock.on("webrtc:offer") { args ->
            val payload = args.firstOrNull() as? JSONObject ?: return@on
            val offer = LodgeSocketPayloadParser.parseSessionDescription(
                payload,
                SessionDescription.Type.OFFER
            ) ?: return@on
            scope.launch { handleIncomingOffer(offer) }
        }

        sock.on("webrtc:answer") { args ->
            val payload = args.firstOrNull() as? JSONObject ?: return@on
            val answer = LodgeSocketPayloadParser.parseSessionDescription(
                payload,
                SessionDescription.Type.ANSWER
            ) ?: return@on
            scope.launch { handleIncomingAnswer(answer) }
        }

        sock.on("webrtc:ice") { args ->
            val payload = args.firstOrNull() as? JSONObject ?: return@on
            val candidate = LodgeSocketPayloadParser.parseIceCandidate(payload) ?: return@on
            peerConnection?.addIceCandidate(candidate)
        }
    }

    override fun startCall(): Flow<CallSignal> = callbackFlow {
        val activeSocket = socket
        if (activeSocket == null || !activeSocket.connected()) {
            activeSocket?.connect()
            trySend(CallSignal.Offline)
            close()
            return@callbackFlow
        }

        if (!callInProgress.compareAndSet(false, true)) {
            trySend(CallSignal.Busy)
            close()
            return@callbackFlow
        }

        isMutedState = false
        isSpeakerState = false
        remoteOfferPendingTurn = null

        val collectorJob = launch {
            _internalCallSignals.collect { signal ->
                trySend(signal)
            }
        }

        trySend(CallSignal.Ringing)
        activeSocket.emit("call:request")

        awaitClose {
            collectorJob.cancel()
        }
    }

    override suspend fun endCall() {
        val sock = socket
        val wasRingingOrConnecting = peerConnection == null && callInProgress.get()
        if (sock != null && sock.connected()) {
            if (wasRingingOrConnecting) {
                sock.emit("call:cancel")
            } else if (callInProgress.get()) {
                sock.emit("call:end")
            }
        }
        cleanupCallResources(emitEndToServer = false)
    }

    override suspend fun setMuted(muted: Boolean) {
        isMutedState = muted
        localAudioTrack?.setEnabled(!muted)
        val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        audioManager?.isMicrophoneMute = muted
    }

    override suspend fun setSpeaker(speakerOn: Boolean) {
        isSpeakerState = speakerOn
        applyAudioRouting(speakerOn)
    }

    override suspend fun requestCallback(): Boolean {
        val sock = socket ?: return false
        if (!sock.connected()) return false
        callbackDelayJob?.cancel()
        sock.emit("call:callback")
        return true
    }

    private fun startWebRtcWithRelay(creds: TurnCredentials) {
        ensureWebRtcFactory()
        val factory = peerConnectionFactory ?: run {
            _internalCallSignals.tryEmit(CallSignal.Offline)
            return
        }

        closePeerConnectionOnly()
        configureCallAudioMode(speakerOn = isSpeakerState)

        val iceServers = listOf(
            PeerConnection.IceServer.builder(creds.turnUrl)
                .setUsername(creds.turnUsername)
                .setPassword(creds.turnPassword)
                .createIceServer()
        )
        val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
            iceTransportsType = PeerConnection.IceTransportsType.RELAY
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
        }

        val pc = factory.createPeerConnection(rtcConfig, object : PeerConnection.Observer {
            override fun onSignalingChange(newState: PeerConnection.SignalingState?) = Unit

            override fun onIceConnectionChange(newState: PeerConnection.IceConnectionState?) {
                when (newState) {
                    PeerConnection.IceConnectionState.CONNECTED,
                    PeerConnection.IceConnectionState.COMPLETED -> {
                        _internalCallSignals.tryEmit(CallSignal.Connected)
                    }

                    PeerConnection.IceConnectionState.DISCONNECTED -> {
                        if (callInProgress.get()) {
                            _internalCallSignals.tryEmit(CallSignal.Reconnecting)
                        }
                    }

                    PeerConnection.IceConnectionState.FAILED -> {
                        if (callInProgress.get()) {
                            _internalCallSignals.tryEmit(CallSignal.Offline)
                            scope.launch { cleanupCallResources(emitEndToServer = true) }
                        }
                    }

                    else -> Unit
                }
            }

            override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
            override fun onIceGatheringChange(newState: PeerConnection.IceGatheringState?) = Unit

            override fun onIceCandidate(candidate: IceCandidate?) {
                if (candidate == null) return
                // Server schema: { candidate: { candidate, sdpMid?, sdpMLineIndex? } }
                val candidateJson = JSONObject().apply {
                    put("candidate", candidate.sdp)
                    put("sdpMid", candidate.sdpMid)
                    put("sdpMLineIndex", candidate.sdpMLineIndex)
                }
                val payload = JSONObject().apply {
                    put("candidate", candidateJson)
                }
                socket?.emit("webrtc:ice", payload)
            }

            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
            override fun onAddStream(stream: MediaStream?) = Unit
            override fun onRemoveStream(stream: MediaStream?) = Unit
            override fun onDataChannel(dataChannel: DataChannel?) = Unit
            override fun onRenegotiationNeeded() = Unit
            override fun onAddTrack(receiver: RtpReceiver?, mediaStreams: Array<out MediaStream>?) = Unit
        })

        if (pc == null) {
            _internalCallSignals.tryEmit(CallSignal.Offline)
            scope.launch { cleanupCallResources(emitEndToServer = false) }
            return
        }

        val source = factory.createAudioSource(MediaConstraints())
        val track = factory.createAudioTrack(LOCAL_AUDIO_TRACK_ID, source).apply {
            setEnabled(!isMutedState)
        }
        pc.addTrack(track, listOf(LOCAL_STREAM_ID))

        audioSource = source
        localAudioTrack = track
        peerConnection = pc

        val pendingOffer = remoteOfferPendingTurn
        remoteOfferPendingTurn = null
        if (pendingOffer != null) {
            setRemoteOfferAndSendAnswer(pc, pendingOffer)
        } else {
            createOfferAndSend(pc)
        }
    }

    private fun createOfferAndSend(pc: PeerConnection) {
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
        }
        pc.createOffer(object : SdpObserver {
            override fun onCreateSuccess(sdp: SessionDescription?) {
                if (sdp == null) return
                pc.setLocalDescription(SimpleSdpObserver(), sdp)
                val payload = JSONObject().apply {
                    put("sdp", sdp.description)
                    put("type", "offer")
                }
                socket?.emit("webrtc:offer", payload)
            }

            override fun onSetSuccess() = Unit
            override fun onCreateFailure(error: String?) = Unit
            override fun onSetFailure(error: String?) = Unit
        }, constraints)
    }

    private fun handleIncomingOffer(offer: SessionDescription) {
        val pc = peerConnection
        if (pc == null) {
            remoteOfferPendingTurn = offer
            return
        }
        setRemoteOfferAndSendAnswer(pc, offer)
    }

    private fun setRemoteOfferAndSendAnswer(pc: PeerConnection, offer: SessionDescription) {
        pc.setRemoteDescription(object : SdpObserver {
            override fun onSetSuccess() {
                val constraints = MediaConstraints().apply {
                    mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
                    mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
                }
                pc.createAnswer(object : SdpObserver {
                    override fun onCreateSuccess(answer: SessionDescription?) {
                        if (answer == null) return
                        pc.setLocalDescription(SimpleSdpObserver(), answer)
                        val payload = JSONObject().apply {
                            put("sdp", answer.description)
                            put("type", "answer")
                        }
                        socket?.emit("webrtc:answer", payload)
                    }

                    override fun onSetSuccess() = Unit
                    override fun onCreateFailure(error: String?) = Unit
                    override fun onSetFailure(error: String?) = Unit
                }, constraints)
            }

            override fun onCreateSuccess(sdp: SessionDescription?) = Unit
            override fun onCreateFailure(error: String?) = Unit
            override fun onSetFailure(error: String?) = Unit
        }, offer)
    }

    private fun handleIncomingAnswer(answer: SessionDescription) {
        peerConnection?.setRemoteDescription(SimpleSdpObserver(), answer)
    }

    private fun ensureWebRtcFactory() {
        if (peerConnectionFactory != null) return
        if (webrtcInitialized.compareAndSet(false, true)) {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(appContext)
                    .createInitializationOptions()
            )
        }
        val adm = JavaAudioDeviceModule.builder(appContext)
            .setUseHardwareAcousticEchoCanceler(true)
            .setUseHardwareNoiseSuppressor(true)
            .createAudioDeviceModule()
        audioDeviceModule = adm
        peerConnectionFactory = PeerConnectionFactory.builder()
            .setAudioDeviceModule(adm)
            .createPeerConnectionFactory()
    }

    private fun configureCallAudioMode(speakerOn: Boolean) {
        val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        if (previousAudioMode == null) {
            previousAudioMode = audioManager.mode
        }
        if (previousSpeakerphone == null) {
            @Suppress("DEPRECATION")
            previousSpeakerphone = audioManager.isSpeakerphoneOn
        }
        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        audioManager.isMicrophoneMute = isMutedState
        applyAudioRouting(speakerOn)
    }

    private fun applyAudioRouting(speakerOn: Boolean) {
        val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val desiredType = if (speakerOn) {
                AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
            } else {
                AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
            }
            val device = audioManager.availableCommunicationDevices.firstOrNull { it.type == desiredType }
            if (device != null) {
                audioManager.setCommunicationDevice(device)
            }
        } else {
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = speakerOn
        }
    }

    private fun restoreAudioMode() {
        val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        audioManager.isMicrophoneMute = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.clearCommunicationDevice()
        } else {
            previousSpeakerphone?.let {
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = it
            }
        }
        previousAudioMode?.let { audioManager.mode = it }
        previousAudioMode = null
        previousSpeakerphone = null
    }

    private fun closePeerConnectionOnly() {
        runCatching { localAudioTrack?.dispose() }
        localAudioTrack = null
        runCatching { audioSource?.dispose() }
        audioSource = null
        runCatching { peerConnection?.close() }
        runCatching { peerConnection?.dispose() }
        peerConnection = null
    }

    private fun cleanupCallResources(emitEndToServer: Boolean) {
        if (emitEndToServer) {
            socket?.takeIf { it.connected() }?.emit("call:end")
        }
        callInProgress.set(false)
        remoteOfferPendingTurn = null
        closePeerConnectionOnly()
        restoreAudioMode()
    }

    fun release() {
        disconnect()
        runCatching { audioDeviceModule?.release() }
        audioDeviceModule = null
        runCatching { peerConnectionFactory?.dispose() }
        peerConnectionFactory = null
    }

    private open class SimpleSdpObserver : SdpObserver {
        override fun onCreateSuccess(sdp: SessionDescription?) = Unit
        override fun onSetSuccess() = Unit
        override fun onCreateFailure(error: String?) = Unit
        override fun onSetFailure(error: String?) = Unit
    }

    companion object {
        private val webrtcInitialized = AtomicBoolean(false)
        private const val LOCAL_AUDIO_TRACK_ID = "lodgelink_audio"
        private const val LOCAL_STREAM_ID = "lodgelink_stream"

        /**
         * The guest app must join the `/guest` Socket.IO namespace. Connecting to the root
         * namespace is rejected by the server with a FORBIDDEN handshake error.
         */
        internal fun guestNamespaceUrl(baseUrl: String): String = "${baseUrl.trimEnd('/')}/guest"
    }
}
