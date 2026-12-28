package com.magvig.lodgelink.data

import com.magvig.lodgelink.service.StayCleanupPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class StayCachePolicyTest {

    @Test
    fun observeStay_missingFromCache_doesNotEmitNotFound() {
        assertFalse(shouldEmitStayNotFound(exists = false, isFromCache = true))
    }

    @Test
    fun observeStay_missingFromServer_emitsNotFound() {
        assertTrue(shouldEmitStayNotFound(exists = false, isFromCache = false))
    }

    @Test
    fun observeStay_existingSnapshot_neverEmitsNotFound() {
        assertFalse(shouldEmitStayNotFound(exists = true, isFromCache = true))
        assertFalse(shouldEmitStayNotFound(exists = true, isFromCache = false))
    }

    @Test
    fun fetchStayOnce_missingFromCache_returnsOfflineIOException_andNeverTriggersCleanup() {
        val failure = resolveMissingStayFailure(isFromCache = true)
        assertTrue(failure is IOException)
        assertFalse(failure is StayNotFoundException)

        val action = StayCleanupPolicy.decideOnStartupFetchFailure(
            isPermissionDenied = false,
            isStayNotFound = failure is StayNotFoundException,
            isNetworkError = failure is IOException,
        )
        assertEquals(StayCleanupPolicy.StartupAction.KEEP_WAITING, action)
    }

    @Test
    fun fetchStayOnce_missingFromServer_returnsStayNotFoundException_andTriggersCleanup() {
        val failure = resolveMissingStayFailure(isFromCache = false)
        assertTrue(failure is StayNotFoundException)

        val action = StayCleanupPolicy.decideOnStartupFetchFailure(
            isPermissionDenied = false,
            isStayNotFound = failure is StayNotFoundException,
            isNetworkError = failure is IOException,
        )
        assertEquals(StayCleanupPolicy.StartupAction.CLEANUP, action)
    }
}
