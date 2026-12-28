package com.magvig.lodgelink.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ContractTest {

    @Test
    fun normalisePhone_prefixes10DigitsWith91() {
        assertEquals("919876543210", Contract.normalisePhone("9876543210"))
        assertEquals("919876543210", Contract.normalisePhone("98765-43210"))
        assertEquals("919876543210", Contract.normalisePhone(" 98765 43210 "))
    }

    @Test
    fun normalisePhone_keepsExistingCountryCodeDigits() {
        assertEquals("919876543210", Contract.normalisePhone("+91 98765 43210"))
        assertEquals("447700900123", Contract.normalisePhone("+44 7700 900123"))
    }

    @Test
    fun isValidPhone_validatesNormalisedDigits() {
        assertTrue(Contract.isValidPhone("919876543210"))
        assertTrue(Contract.isValidPhone("447700900123"))
        assertFalse(Contract.isValidPhone(""))
        assertFalse(Contract.isValidPhone("9198765"))
        assertFalse(Contract.isValidPhone("91987654321099"))
    }

    @Test
    fun cleanAccessCode_stripsDashesSpacesAndUppercases() {
        assertEquals("ABCDEFGHJK", Contract.cleanAccessCode("abcde-fghjk"))
        assertEquals("ABCDEFGHJK", Contract.cleanAccessCode(" abcd e - fghjk "))
        assertEquals("23456789AB", Contract.cleanAccessCode("23456-789ab"))
    }

    @Test
    fun isValidAccessCode_rejectsAmbiguousCharsAndWrongLength() {
        assertTrue(Contract.isValidAccessCode("ABCDE-FGHJK"))
        assertTrue(Contract.isValidAccessCode("abcdefghjk"))
        assertFalse(Contract.isValidAccessCode("ABCDE-FGHJI")) // I disallowed
        assertFalse(Contract.isValidAccessCode("ABCDE-FGHJO")) // O disallowed
        assertFalse(Contract.isValidAccessCode("ABCDE-FGHJ0")) // 0 disallowed
        assertFalse(Contract.isValidAccessCode("ABCDE-FGHJ1")) // 1 disallowed
        assertFalse(Contract.isValidAccessCode("ABCDE-FGHJ"))  // too short
        assertFalse(Contract.isValidAccessCode("ABCDE-FGHJKL")) // too long
    }

    @Test
    fun formatAccessCode_insertsDashBetweenHalves() {
        assertEquals("ABCDE-FGHJK", Contract.formatAccessCode("abcdefghjk"))
        assertEquals("SHORT", Contract.formatAccessCode("short"))
    }

    @Test
    fun stayPhase_followsContractBoundariesExactly() {
        val checkIn = 1_000_000L
        val checkOut = 2_000_000L

        assertEquals(StayPhase.BEFORE, Contract.stayPhase(checkIn - 1, checkIn, checkOut, null))
        assertEquals(StayPhase.ACTIVE, Contract.stayPhase(checkIn, checkIn, checkOut, null))
        assertEquals(StayPhase.ACTIVE, Contract.stayPhase(checkOut - 1, checkIn, checkOut, null))
        assertEquals(StayPhase.ENDED, Contract.stayPhase(checkOut, checkIn, checkOut, null))
        assertEquals(StayPhase.ENDED, Contract.stayPhase(checkOut + 5_000, checkIn, checkOut, null))
        assertEquals(StayPhase.ENDED, Contract.stayPhase(checkIn + 500, checkIn, checkOut, "cancelled"))
    }

    @Test
    fun nextPhaseBoundaryMs_returnsExpectedTransitionTime() {
        val checkIn = 10_000L
        val checkOut = 20_000L
        assertEquals(checkIn, Contract.nextPhaseBoundaryMs(5_000L, checkIn, checkOut, null))
        assertEquals(checkOut, Contract.nextPhaseBoundaryMs(15_000L, checkIn, checkOut, null))
        assertNull(Contract.nextPhaseBoundaryMs(20_000L, checkIn, checkOut, null))
        assertNull(Contract.nextPhaseBoundaryMs(15_000L, checkIn, checkOut, "cancelled"))
    }

    @Test
    fun serverClockOffset_computesPositiveAndNegativeOffsets() {
        val header = "Mon, 21 Dec 2026 12:00:00 GMT"
        val serverMs = ServerClockOffset.parseHttpDateMs(header)
        assertNotNull(serverMs)
        val aheadDevice = serverMs!! - 15_000L
        assertEquals(15_000L, ServerClockOffset.computeOffsetMs(header, aheadDevice))

        val fastDevice = serverMs + 30_000L
        assertEquals(-30_000L, ServerClockOffset.computeOffsetMs(header, fastDevice))
        assertEquals(serverMs, ServerClockOffset.serverNowMs(fastDevice, -30_000L))
    }

    @Test
    fun serverClockOffset_returnsNullOnInvalidHeader() {
        assertNull(ServerClockOffset.computeOffsetMs(null, 1000L))
        assertNull(ServerClockOffset.computeOffsetMs("not-a-date", 1000L))
    }

    @Test
    fun formatCountdown_formatsDaysHoursMinutesSeconds() {
        assertEquals("00:00", Contract.formatCountdown(0L))
        assertEquals("02:05", Contract.formatCountdown(125_000L))
        assertEquals("01:02:03", Contract.formatCountdown(3_723_000L))
        assertEquals("2d 03h 05m", Contract.formatCountdown(183_900_000L))
    }

    @Test
    fun turnConfig_parsesCommaSeparatedUrlsAndChecksConfiguration() {
        val empty = TurnConfig()
        assertFalse(empty.isConfigured)
        assertTrue(empty.urls.isEmpty())

        val missingCred = TurnConfig(url = "turn:a.example:3478", username = "u", credential = "")
        assertFalse(missingCred.isConfigured)

        val multi = TurnConfig(
            url = " turn:a.example:3478 , turns:b.example:5349?transport=tcp , ",
            username = "guest",
            credential = "secret",
        )
        assertTrue(multi.isConfigured)
        assertEquals(
            listOf("turn:a.example:3478", "turns:b.example:5349?transport=tcp"),
            multi.urls,
        )
    }
}
