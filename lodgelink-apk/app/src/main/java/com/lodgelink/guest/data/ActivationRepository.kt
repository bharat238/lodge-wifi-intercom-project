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
    fun getLodgeInfo(): LodgeInfo
    fun submitQuickRequest(
        type: QuickRequestType,
        currentSession: StaySession? = null
    ): Flow<QuickRequestStatus>
}

object LodgeDefaults {
    const val DEFAULT_WIFI_SSID = "LodgeLink-Guest"

    val DEFAULT_LODGE_INFO = LodgeInfo(
        lodgeName = "Whispering Pines Lodge",
        breakfastHours = "07:30 – 10:30 in the Garden Dining Room",
        checkoutTimeLabel = "11:00 IST (ask early for late checkout)",
        wifiHelpText = "Join LodgeLink-Guest, then enter your Wi-Fi token on the login page.",
        emergencyNote = "Reception desk is staffed 07:00 – 23:00 IST. Night duty manager is on call 24/7 via Call reception."
    )
}
