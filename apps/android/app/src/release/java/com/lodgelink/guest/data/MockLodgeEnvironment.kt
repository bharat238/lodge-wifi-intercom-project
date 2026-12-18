package com.lodgelink.guest.data

import com.lodgelink.guest.model.StaySession

/**
 * Release no-op counterpart of the debug mock environment. Every developer control is inert and no
 * mock data, sandbox state or fake session is shipped in a release build.
 */
class MockLodgeEnvironment(
    @Suppress("UNUSED_PARAMETER") storage: StaySessionStorage,
    private val clockMillis: () -> Long = { System.currentTimeMillis() }
) {
    fun resetMockState() = Unit

    fun createPreviewSession(nowMillis: Long = clockMillis()): StaySession = StaySession(
        roomLabel = "",
        guestName = "",
        checkInTimeMillis = nowMillis,
        validTillMillis = nowMillis,
        wifiToken = "",
        activationCodeHash = ""
    )

    fun setOffline(@Suppress("UNUSED_PARAMETER") offline: Boolean) = Unit

    fun setNextCallOutcome(@Suppress("UNUSED_PARAMETER") outcome: MockCallOutcome) = Unit

    fun triggerCallSignal(@Suppress("UNUSED_PARAMETER") signal: CallSignal) = Unit

    fun triggerExtendStay(@Suppress("UNUSED_PARAMETER") extraHours: Long = 24L) = Unit

    fun triggerTwoHourWarningWindow() = Unit

    fun triggerCheckOut() = Unit

    fun triggerUnauthorised() = Unit

    fun triggerExpireCheckoutNow() = Unit
}
