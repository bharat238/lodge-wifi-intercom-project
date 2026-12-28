package com.magvig.lodgelink.call

import android.content.Context
import android.util.Log
import com.magvig.lodgelink.core.IceCandidateData
import com.magvig.lodgelink.core.SdpData
import com.magvig.lodgelink.core.TurnConfig
import kotlinx.coroutines.suspendCancellableCoroutine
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
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import kotlin.coroutines.resume

/**
 * Audio-only WebRTC adapter backed by io.getstream:stream-webrtc-android.
 */
class RealWebRtcAdapter(
    private val context: Context,
    private val turnConfig: TurnConfig = TurnConfig(),
) : PeerConnectionAdapter {

    companion object {
        private const val TAG = "RealWebRtcAdapter"
        private const val AUDIO_TRACK_ID = "lodgelink_audio_0"
        private const val STREAM_ID = "lodgelink_stream_0"
        private var factoryInitialized = false
    }

    private var factory: PeerConnectionFactory? = null
    private var peerConnection: PeerConnection? = null
    private var audioSource: AudioSource? = null
    private var localAudioTrack: AudioTrack? = null
    private var controlChannel: DataChannel? = null

    override fun initialize(
        onLocalIceCandidate: (IceCandidateData) -> Unit,
        onConnectionFailed: () -> Unit,
        onConnected: () -> Unit,
        onControlMessage: (String) -> Unit,
    ): Result<Unit> {
        return try {
            synchronized(Companion) {
                if (!factoryInitialized) {
                    PeerConnectionFactory.initialize(
                        PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
                            .setEnableInternalTracer(false)
                            .createInitializationOptions(),
                    )
                    factoryInitialized = true
                }
            }

            val pcFactory = PeerConnectionFactory.builder()
                .createPeerConnectionFactory()
            factory = pcFactory

            val iceServers = buildList {
                add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer())
                add(PeerConnection.IceServer.builder("stun:stun1.l.google.com:19302").createIceServer())
                if (turnConfig.isConfigured) {
                    add(
                        PeerConnection.IceServer.builder(turnConfig.urls)
                            .setUsername(turnConfig.username)
                            .setPassword(turnConfig.credential)
                            .createIceServer(),
                    )
                }
            }

            val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
                sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            }

            val observer = object : PeerConnection.Observer {
                override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
                override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                    when (state) {
                        PeerConnection.IceConnectionState.CONNECTED,
                        PeerConnection.IceConnectionState.COMPLETED,
                        -> onConnected()
                        PeerConnection.IceConnectionState.FAILED -> onConnectionFailed()
                        else -> {}
                    }
                }
                override fun onIceConnectionReceivingChange(receiving: Boolean) {}
                override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {}
                override fun onIceCandidate(candidate: IceCandidate?) {
                    if (candidate != null) {
                        onLocalIceCandidate(
                            IceCandidateData(
                                candidate = candidate.sdp,
                                sdpMid = candidate.sdpMid.orEmpty(),
                                sdpMLineIndex = candidate.sdpMLineIndex,
                            ),
                        )
                    }
                }
                override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
                override fun onAddStream(stream: MediaStream?) {}
                override fun onRemoveStream(stream: MediaStream?) {}
                override fun onDataChannel(channel: DataChannel?) {}
                override fun onRenegotiationNeeded() {}
                override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {}
            }

            val pc = pcFactory.createPeerConnection(rtcConfig, observer)
                ?: return Result.failure(IllegalStateException("Could not create PeerConnection"))
            peerConnection = pc

            // Pre-negotiated control channel created before offer/answer for instant remote hang-up.
            val dcInit = DataChannel.Init().apply {
                negotiated = true
                id = 0
                ordered = true
            }
            val channel = pc.createDataChannel(CallEngine.CONTROL_CHANNEL_NAME, dcInit)
            controlChannel = channel
            channel.registerObserver(object : DataChannel.Observer {
                override fun onBufferedAmountChange(previousAmount: Long) {}
                override fun onStateChange() {}
                override fun onMessage(buffer: DataChannel.Buffer?) {
                    val data = buffer?.data ?: return
                    val bytes = ByteArray(data.remaining())
                    data.get(bytes)
                    val message = String(bytes, StandardCharsets.UTF_8).trim()
                    if (message.isNotEmpty()) {
                        onControlMessage(message)
                    }
                }
            })

            val audioConstraints = MediaConstraints()
            val source = pcFactory.createAudioSource(audioConstraints)
            val track = pcFactory.createAudioTrack(AUDIO_TRACK_ID, source)
            track.setEnabled(true)
            audioSource = source
            localAudioTrack = track
            pc.addTrack(track, listOf(STREAM_ID))
            Result.success(Unit)
        } catch (e: Exception) {
            Log.w(TAG, "WebRTC initialization failed: ${e.javaClass.simpleName}")
            release()
            Result.failure(e)
        }
    }

    override suspend fun createOffer(): Result<SdpData> = suspendCancellableCoroutine { cont ->
        val pc = peerConnection ?: run {
            cont.resume(Result.failure(IllegalStateException("PeerConnection unavailable")))
            return@suspendCancellableCoroutine
        }
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
        }
        pc.createOffer(
            object : SimpleSdpObserver() {
                override fun onCreateSuccess(desc: SessionDescription?) {
                    if (desc != null && cont.isActive) {
                        cont.resume(Result.success(SdpData(desc.type.canonicalForm(), desc.description)))
                    } else if (cont.isActive) {
                        cont.resume(Result.failure(IllegalStateException("Empty SDP offer")))
                    }
                }
                override fun onCreateFailure(error: String?) {
                    if (cont.isActive) {
                        cont.resume(Result.failure(IllegalStateException(error ?: "Offer failed")))
                    }
                }
            },
            constraints,
        )
    }

    override suspend fun createAnswer(): Result<SdpData> = suspendCancellableCoroutine { cont ->
        val pc = peerConnection ?: run {
            cont.resume(Result.failure(IllegalStateException("PeerConnection unavailable")))
            return@suspendCancellableCoroutine
        }
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
        }
        pc.createAnswer(
            object : SimpleSdpObserver() {
                override fun onCreateSuccess(desc: SessionDescription?) {
                    if (desc != null && cont.isActive) {
                        cont.resume(Result.success(SdpData(desc.type.canonicalForm(), desc.description)))
                    } else if (cont.isActive) {
                        cont.resume(Result.failure(IllegalStateException("Empty SDP answer")))
                    }
                }
                override fun onCreateFailure(error: String?) {
                    if (cont.isActive) {
                        cont.resume(Result.failure(IllegalStateException(error ?: "Answer failed")))
                    }
                }
            },
            constraints,
        )
    }

    override suspend fun setLocalDescription(sdp: SdpData): Result<Unit> =
        suspendCancellableCoroutine { cont ->
            val pc = peerConnection ?: run {
                cont.resume(Result.failure(IllegalStateException("PeerConnection unavailable")))
                return@suspendCancellableCoroutine
            }
            val type = SessionDescription.Type.fromCanonicalForm(sdp.type)
            pc.setLocalDescription(
                object : SimpleSdpObserver() {
                    override fun onSetSuccess() {
                        if (cont.isActive) cont.resume(Result.success(Unit))
                    }
                    override fun onSetFailure(error: String?) {
                        if (cont.isActive) cont.resume(Result.failure(IllegalStateException(error ?: "setLocal failed")))
                    }
                },
                SessionDescription(type, sdp.sdp),
            )
        }

    override suspend fun setRemoteDescription(sdp: SdpData): Result<Unit> =
        suspendCancellableCoroutine { cont ->
            val pc = peerConnection ?: run {
                cont.resume(Result.failure(IllegalStateException("PeerConnection unavailable")))
                return@suspendCancellableCoroutine
            }
            val type = SessionDescription.Type.fromCanonicalForm(sdp.type)
            pc.setRemoteDescription(
                object : SimpleSdpObserver() {
                    override fun onSetSuccess() {
                        if (cont.isActive) cont.resume(Result.success(Unit))
                    }
                    override fun onSetFailure(error: String?) {
                        if (cont.isActive) cont.resume(Result.failure(IllegalStateException(error ?: "setRemote failed")))
                    }
                },
                SessionDescription(type, sdp.sdp),
            )
        }

    override fun addIceCandidate(candidate: IceCandidateData) {
        try {
            peerConnection?.addIceCandidate(
                IceCandidate(candidate.sdpMid, candidate.sdpMLineIndex, candidate.candidate),
            )
        } catch (_: Exception) {
            // Ignore malformed candidate
        }
    }

    override fun setMuted(muted: Boolean) {
        try {
            localAudioTrack?.setEnabled(!muted)
        } catch (_: Exception) {
            // Ignore
        }
    }

    override fun sendControlMessage(message: String): Boolean {
        val dc = controlChannel ?: return false
        if (dc.state() != DataChannel.State.OPEN) return false
        return try {
            val bytes = message.toByteArray(StandardCharsets.UTF_8)
            dc.send(DataChannel.Buffer(ByteBuffer.wrap(bytes), false))
        } catch (_: Exception) {
            false
        }
    }

    override fun release() {
        try {
            controlChannel?.unregisterObserver()
            controlChannel?.close()
            controlChannel?.dispose()
            localAudioTrack?.dispose()
            audioSource?.dispose()
            peerConnection?.close()
            peerConnection?.dispose()
            factory?.dispose()
        } catch (_: Exception) {
            // Best effort release
        }
        controlChannel = null
        localAudioTrack = null
        audioSource = null
        peerConnection = null
        factory = null
    }

    private open class SimpleSdpObserver : SdpObserver {
        override fun onCreateSuccess(desc: SessionDescription?) {}
        override fun onSetSuccess() {}
        override fun onCreateFailure(error: String?) {}
        override fun onSetFailure(error: String?) {}
    }
}
