package com.lodgelink.guest.data

import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import kotlinx.coroutines.flow.Flow

interface ActivationGateway {
    suspend fun activate(rawCode: String): ActivationResult
    suspend fun checkStayStatus(currentSession: StaySession): StayStatusResult
    suspend fun logout(currentSession: StaySession?)
    fun connectSession(session: StaySession)
    fun disconnectSession()
    fun observeStayUpdates(): Flow<StayStatusResult>
    fun observeRequestUpdates(): Flow<Pair<QuickRequestType, QuickRequestStatus>>
    suspend fun loadLodgeInfo(): LodgeInfo?
    fun submitQuickRequest(
        type: QuickRequestType,
        currentSession: StaySession? = null
    ): Flow<QuickRequestStatus>
}
