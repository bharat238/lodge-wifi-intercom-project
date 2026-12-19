package com.lodgelink.guest.data

import kotlinx.coroutines.flow.Flow

sealed class CallSignal {
    data object Ringing : CallSignal()
    data object Connecting : CallSignal()
    data object Connected : CallSignal()
    data object Reconnecting : CallSignal()
    data object EndedByRemote : CallSignal()
    data object Declined : CallSignal()
    data object Busy : CallSignal()
    data object NoAnswer : CallSignal()
    data object Offline : CallSignal()
}

interface CallGateway {
    fun startCall(): Flow<CallSignal>
    suspend fun endCall()
    suspend fun setMuted(muted: Boolean)
    suspend fun setSpeaker(speakerOn: Boolean)
    suspend fun requestCallback(): Boolean
}
