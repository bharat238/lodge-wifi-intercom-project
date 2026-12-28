package com.magvig.lodgelink.service

import com.magvig.lodgelink.core.Stay
import com.magvig.lodgelink.data.StayObserveEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StayCleanupPolicyTest {

    private val checkIn = 1_000_000L
    private val checkOut = 5_000_000L

    private fun stay(
        status: String? = "active",
        inMs: Long = checkIn,
        outMs: Long = checkOut,
    ) = Stay(
        id = "STAY123456",
        guestName = "Guest",
        guestPhone = "919876543210",
        roomNumber = "101",
        checkInAtMs = inMs,
        checkOutAtMs = outMs,
        status = status,
    )

    @Test
    fun isStayEnded_checksCancelledAndCheckOutNow() {
        assertFalse(StayCleanupPolicy.isStayEnded(stay(), serverNowMs = checkIn + 1000L))
        assertTrue(StayCleanupPolicy.isStayEnded(stay(status = "cancelled"), serverNowMs = checkIn + 1000L))
        assertTrue(StayCleanupPolicy.isStayEnded(stay(outMs = checkIn + 500L), serverNowMs = checkIn + 500L))
        assertTrue(StayCleanupPolicy.isStayEnded(stay(outMs = checkIn + 500L), serverNowMs = checkIn + 1000L))
    }

    @Test
    fun decideOnStayEvent_handlesActiveRescheduleEndedAndErrors() {
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.CONTINUE,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.Loaded(stay()),
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.RESCHEDULE,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.Loaded(stay(outMs = checkOut + 3_600_000L)),
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.CLEANUP,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.Loaded(stay(status = "cancelled")),
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.CLEANUP,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.Loaded(stay(outMs = checkIn + 500L)),
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.CLEANUP,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.PermissionDenied,
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.CLEANUP,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.NotFound,
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StayUpdateAction.CONTINUE,
            StayCleanupPolicy.decideOnStayEvent(
                event = StayObserveEvent.Error("network unavailable"),
                serverNowMs = checkIn + 1000L,
                currentCheckOutAtMs = checkOut,
            ),
        )
    }

    @Test
    fun decideOnStartupFetchFailure_cleansUpOnlyOnInvalidOrMissingNotNetworkError() {
        assertEquals(
            StayCleanupPolicy.StartupAction.KEEP_WAITING,
            StayCleanupPolicy.decideOnStartupFetchFailure(
                isPermissionDenied = false,
                isStayNotFound = false,
                isNetworkError = true,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StartupAction.KEEP_WAITING,
            StayCleanupPolicy.decideOnStartupFetchFailure(
                isPermissionDenied = true,
                isStayNotFound = false,
                isNetworkError = true,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StartupAction.CLEANUP,
            StayCleanupPolicy.decideOnStartupFetchFailure(
                isPermissionDenied = true,
                isStayNotFound = false,
                isNetworkError = false,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StartupAction.CLEANUP,
            StayCleanupPolicy.decideOnStartupFetchFailure(
                isPermissionDenied = false,
                isStayNotFound = true,
                isNetworkError = false,
            ),
        )
        assertEquals(
            StayCleanupPolicy.StartupAction.KEEP_WAITING,
            StayCleanupPolicy.decideOnStartupFetchFailure(
                isPermissionDenied = false,
                isStayNotFound = false,
                isNetworkError = false,
            ),
        )
    }

    @Test
    fun decideOnBootOrReplace_handlesNoStayExpiredAndFuture() {
        assertEquals(
            StayCleanupPolicy.BootAction.NO_STAY,
            StayCleanupPolicy.decideOnBootOrReplace(null, checkOut, checkIn),
        )
        assertEquals(
            StayCleanupPolicy.BootAction.NO_STAY,
            StayCleanupPolicy.decideOnBootOrReplace("STAY123456", 0L, checkIn),
        )
        assertEquals(
            StayCleanupPolicy.BootAction.CLEANUP_EXPIRED,
            StayCleanupPolicy.decideOnBootOrReplace("STAY123456", checkOut, checkOut),
        )
        assertEquals(
            StayCleanupPolicy.BootAction.CLEANUP_EXPIRED,
            StayCleanupPolicy.decideOnBootOrReplace("STAY123456", checkOut, checkOut + 1000L),
        )
        assertEquals(
            StayCleanupPolicy.BootAction.RESCHEDULE,
            StayCleanupPolicy.decideOnBootOrReplace("STAY123456", checkOut, checkOut - 1000L),
        )
    }

    @Test
    fun computeAlarmTriggerDeviceTimeMs_appliesServerOffsetAndClampsToNow() {
        // Server clock is 60s ahead of device clock -> alarm fires 60s earlier in device time.
        assertEquals(
            4_940_000L,
            StayCleanupPolicy.computeAlarmTriggerDeviceTimeMs(
                checkOutAtMs = 5_000_000L,
                serverOffsetMs = 60_000L,
                deviceNowMs = 1_000_000L,
            ),
        )
        // Server clock is 30s behind device clock -> alarm fires 30s later in device time.
        assertEquals(
            5_030_000L,
            StayCleanupPolicy.computeAlarmTriggerDeviceTimeMs(
                checkOutAtMs = 5_000_000L,
                serverOffsetMs = -30_000L,
                deviceNowMs = 1_000_000L,
            ),
        )
        // Already past check-out clamps to deviceNowMs.
        assertEquals(
            6_000_000L,
            StayCleanupPolicy.computeAlarmTriggerDeviceTimeMs(
                checkOutAtMs = 5_000_000L,
                serverOffsetMs = 0L,
                deviceNowMs = 6_000_000L,
            ),
        )
    }
}
