package com.lodgelink.guest

import com.lodgelink.guest.model.StayCodeFormatter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StayCodeFormatterTest {

    @Test
    fun `normalize trims, uppercases, removes spaces, and caps at 32`() {
        assertEquals("DEMO2345", StayCodeFormatter.normalize("  demo 2345  "))
        assertEquals(32, StayCodeFormatter.normalize("a".repeat(40)).length)
    }

    @Test
    fun `groupByFour formats tokens cleanly`() {
        assertEquals("7KQ4 M9TX", StayCodeFormatter.groupByFour("7kq4m9tx"))
        assertEquals("DEMO 2345", StayCodeFormatter.groupByFour("DEMO2345"))
    }

    @Test
    fun `isValidLength enforces 6 to 32 characters`() {
        assertFalse(StayCodeFormatter.isValidLength("ABC12"))
        assertTrue(StayCodeFormatter.isValidLength("ABC123"))
        assertTrue(StayCodeFormatter.isValidLength("A".repeat(32)))
    }

    @Test
    fun `extractFromDeepLinkString handles lodgelink and https App Links`() {
        assertEquals(
            "7KQ4M9TX",
            StayCodeFormatter.extractFromDeepLinkString("lodgelink://s#7kq4-m9tx".replace("-", ""))
        )
        assertEquals(
            "7KQ4M9TX",
            StayCodeFormatter.extractFromDeepLinkString("https://get.lodgelink.in/s#7KQ4M9TX")
        )
        assertEquals(
            "DEMO2345",
            StayCodeFormatter.extractFromDeepLinkString("https://lodge.example.in/s?code=demo%202345")
        )
        assertNull(StayCodeFormatter.extractFromDeepLinkString("https://get.lodgelink.in/other#7KQ4M9TX"))
    }

    @Test
    fun `extractFromQrPayload handles raw codes and rejects unrelated URLs`() {
        assertEquals("7KQ4M9TX", StayCodeFormatter.extractFromQrPayload("https://get.lodgelink.in/s#7KQ4M9TX"))
        assertEquals("DEMO2345", StayCodeFormatter.extractFromQrPayload("demo 2345"))
        assertNull(StayCodeFormatter.extractFromQrPayload("https://example.com/menu"))
    }
}
