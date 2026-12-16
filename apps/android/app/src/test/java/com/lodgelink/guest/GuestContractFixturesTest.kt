package com.lodgelink.guest

import com.lodgelink.guest.data.LodgeApiParser
import com.lodgelink.guest.data.LodgeSocketPayloadParser
import com.lodgelink.guest.data.LodgeSocketWebRtcClient
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Validates the app parsers against the shared monorepo guest fixtures in
 * packages/shared/fixtures/guest (added as a JVM test resource root in build.gradle.kts).
 * This keeps the Android parser and the server payloads in lock-step.
 */
class GuestContractFixturesTest {

    private fun fixture(name: String): String =
        requireNotNull(javaClass.classLoader?.getResourceAsStream("guest/$name")) {
            "Missing shared fixture guest/$name"
        }.bufferedReader().use { it.readText() }

    @Test
    fun `activate request fixture carries the code and a UUID deviceId`() {
        val body = JSONObject(fixture("activate-request.json"))
        assertEquals("ABCD2345", body.getString("code"))
        val deviceId = body.getString("deviceId")
        assertTrue(
            "deviceId must be a UUID: $deviceId",
            deviceId.matches(Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"))
        )
    }

    @Test
    fun `activate response fixture parses into a stay session`() {
        val result = LodgeApiParser.parseActivationResponse(
            statusCode = 200,
            rawBody = fixture("activate-response.json"),
            activationCodeHash = "hash"
        )
        assertTrue(result is ActivationResult.Success)
        val session = (result as ActivationResult.Success).session
        assertEquals("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", session.guestToken)
        assertEquals("Room 101", session.roomLabel)
        assertEquals("A. Naik", session.guestName)
        assertEquals("7KQ4M9TXP2", session.wifiToken)
        assertEquals("Lodge Guest", session.wifiSsid)
        assertEquals(1796890800000L, session.checkInTimeMillis)
        assertEquals(1796967000000L, session.validTillMillis)
        assertEquals("http://lodge.lan/login", session.captivePortalUrl)
    }

    @Test
    fun `me response fixture syncs the session and the request list`() {
        val previous = StaySession(
            roomLabel = "Room 101",
            guestName = "A. Naik",
            checkInTimeMillis = 1796890800000L,
            validTillMillis = 1796967000000L,
            wifiToken = "7KQ4M9TXP2",
            activationCodeHash = "hash",
            guestToken = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
        )
        val result = LodgeApiParser.parseMeResponse(200, fixture("me-response.json"), previous)
        assertTrue(result is StayStatusResult.Active)
        val active = result as StayStatusResult.Active
        assertEquals("Room 101", active.session.roomLabel)
        assertEquals(1796967000000L, active.session.validTillMillis)
        assertTrue(active.syncedRequests?.get(QuickRequestType.WATER_BOTTLE) is QuickRequestStatus.Requested)
    }

    @Test
    fun `requests response fixture parses the request array`() {
        val root = JSONObject(fixture("requests-response.json"))
        val parsed = LodgeApiParser.parseRequestsArray(root.getJSONArray("requests"))
        assertTrue(parsed[QuickRequestType.WATER_BOTTLE] is QuickRequestStatus.Requested)
    }

    @Test
    fun `create request response fixture parses a single request`() {
        val parsed = LodgeApiParser.parseRequestResponse(fixture("create-request-response.json"))
        assertEquals(QuickRequestType.WATER_BOTTLE, parsed?.first)
        assertTrue(parsed?.second is QuickRequestStatus.Requested)
    }

    @Test
    fun `lodge info fixture parses into the lodge details the app loads`() {
        val info = LodgeApiParser.parseLodgeInfoResponse(
            statusCode = 200,
            rawBody = fixture("lodge-info-response.json")
        )
        requireNotNull(info)
        assertEquals("LodgeLink Test Lodge", info.lodgeName)
        assertEquals("Lodge Guest", info.wifiSsid)
        assertEquals("08:00-22:00", info.receptionHours)
        assertEquals("Contact reception for assistance.", info.helpText)
    }

    @Test
    fun `lodge info is null when the server reports an error`() {
        val info = LodgeApiParser.parseLodgeInfoResponse(
            statusCode = 503,
            rawBody = """{"error":{"code":"SERVICE_UNAVAILABLE","message":"Lodge settings are unavailable"}}"""
        )
        assertTrue(info == null)
    }

    @Test
    fun `guest socket url targets the guest namespace`() {
        assertEquals("https://lodge.lan/guest", LodgeSocketWebRtcClient.guestNamespaceUrl("https://lodge.lan"))
        assertEquals("https://lodge.lan/guest", LodgeSocketWebRtcClient.guestNamespaceUrl("https://lodge.lan/"))
    }

    @Test
    fun `call accepted fixture exposes the UDP and TCP TURN urls`() {
        val creds = LodgeSocketPayloadParser.parseTurnCredentials(
            JSONObject(fixture("call-accepted.json"))
        )
        requireNotNull(creds)
        assertEquals(
            listOf(
                "turn:lodge.lan:3478?transport=udp",
                "turn:lodge.lan:3478?transport=tcp"
            ),
            creds.turnUrls
        )
        assertEquals("1796890800:guest", creds.turnUsername)
        assertEquals("a3f1c9d2e4b7", creds.turnPassword)
    }

    @Test
    fun `stay updated fixture parses the extension window`() {
        val update = LodgeSocketPayloadParser.parseStayUpdate(
            JSONObject(fixture("stay-updated.json"))
        )
        requireNotNull(update)
        assertEquals(1796967000000L, update.validTillMillis)
        assertEquals(1796890900000L, update.serverTimeMillis)
    }
}
