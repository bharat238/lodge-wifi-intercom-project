package com.magvig.lodgelink.call

import com.magvig.lodgelink.core.CallDoc
import com.magvig.lodgelink.core.CallStatus
import com.magvig.lodgelink.core.IceCandidateData
import com.magvig.lodgelink.core.SdpData
import com.magvig.lodgelink.data.LodgeRepository
import kotlinx.coroutines.flow.Flow

class FirestoreCallSignalling(
    private val repository: LodgeRepository,
) : CallSignalling {
    override suspend fun createOutgoingCall(
        stayId: String,
        roomNumber: String,
        hotelName: String,
        offer: SdpData,
    ): Result<String> = repository.createOutgoingCall(stayId, roomNumber, hotelName, offer)

    override fun observeCall(callId: String): Flow<CallDoc?> = repository.observeCall(callId)

    override suspend fun answerCall(callId: String, answer: SdpData): Result<Unit> =
        repository.answerCall(callId, answer)

    override suspend fun updateCallStatus(
        callId: String,
        status: CallStatus,
        setEndedAt: Boolean,
    ): Result<Unit> = repository.updateCallStatus(callId, status, setEndedAt)

    override suspend fun addIceCandidate(
        callId: String,
        isCaller: Boolean,
        candidate: IceCandidateData,
    ): Result<Unit> = repository.addIceCandidate(callId, isCaller, candidate)

    override fun observeIceCandidates(callId: String, fromCaller: Boolean): Flow<IceCandidateData> =
        repository.observeIceCandidates(callId, fromCaller)
}
