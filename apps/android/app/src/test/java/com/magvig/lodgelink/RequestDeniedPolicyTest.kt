package com.magvig.lodgelink.ui.viewmodel

import com.magvig.lodgelink.core.Stay
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RequestDeniedPolicyTest {

    private val checkIn = 1_000_000L
    private val checkOut = 2_000_000L

    private fun stay(status: String? = "active", outMs: Long = checkOut) = Stay(
        id = "ABCDEFGHJK",
        guestName = "Guest",
        guestPhone = "919876543210",
        roomNumber = "101",
        checkInAtMs = checkIn,
        checkOutAtMs = outMs,
        status = status,
    )

    @Test
    fun activeStay_doesNotEndStay() {
        assertFalse(shouldEndStayAfterRequestDenied(checkIn + 1000L, stay()))
    }

    @Test
    fun cancelledStay_endsStay() {
        assertTrue(shouldEndStayAfterRequestDenied(checkIn + 1000L, stay(status = "cancelled")))
    }

    @Test
    fun pastCheckOut_endsStay() {
        assertTrue(shouldEndStayAfterRequestDenied(checkOut, stay()))
        assertTrue(shouldEndStayAfterRequestDenied(checkOut + 5000L, stay()))
    }

    @Test
    fun beforeCheckIn_doesNotEndStay() {
        assertFalse(shouldEndStayAfterRequestDenied(checkIn - 5000L, stay()))
    }

    @Test
    fun failedServerReread_doesNotEndStay() {
        assertFalse(shouldEndStayAfterRequestDenied(checkIn + 1000L, null))
    }
}
