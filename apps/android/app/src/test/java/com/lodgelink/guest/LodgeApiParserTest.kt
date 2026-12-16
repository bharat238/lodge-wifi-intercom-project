package com.lodgelink.guest

import com.lodgelink.guest.data.LodgeApiParser
import com.lodgelink.guest.data.LodgeSocketPayloadParser
import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.webrtc.SessionDescription

class LodgeApiParserTest {

    @Test
    fun `parseActivationResponse parses valid Fastify activation payload`() {
        val body = """
            {
              "token": "eyJhbGciOiJIUzI1NiJ9.guest-jwt",
              "session": {
                "roomLabel": "Room 204",
                "guestName": "Rohan Mehta",
                "wifiSsid": "LodgeLink-Guest",
                "wifiToken": "9XP2K4LM",
                "checkInTimeMillis": 1700000000000,
                "validTillMillis": 1700086400000
              }
            }
        """.trimIndent()

        val result = LodgeApiParser.parseActivationResponse(
            statusCode = 200,
            rawBody = body,
            activationCodeHash = "hash123"
        )

        assertTrue(result is ActivationResult.Success)
        val session = (result as ActivationResult.Success).session
        assertEquals("eyJhbGciOiJIUzI1NiJ9.guest-jwt", session.guestToken)
        assertEquals("Room 204", session.roomLabel)
        assertEquals("Rohan Mehta", session.guestName)
        assertEquals("LodgeLink-Guest", session.wifiSsid)
        assertEquals("9XP2K4LM", session.wifiToken)
        assertEquals(1700000000000L, session.checkInTimeMillis)
        assertEquals(1700086400000L, session.validTillMillis)
    }

    @Test
    fun `parseActivationResponse maps HTTP error codes accurately`() {
        assertEquals(
            ActivationResult.Failure(ActivationError.RateLimited),
            LodgeApiParser.parseActivationResponse(429, "{}", "h")
        )
        assertEquals(
            ActivationResult.Failure(ActivationError.UsedCode),
            LodgeApiParser.parseActivationResponse(409, "{}", "h")
        )
        assertEquals(
            ActivationResult.StayEnded,
            LodgeApiParser.parseActivationResponse(410, "{}", "h")
        )
        assertEquals(
            ActivationResult.Failure(ActivationError.InvalidCode),
            LodgeApiParser.parseActivationResponse(404, "{}", "h")
        )
        assertEquals(
            ActivationResult.Failure(ActivationError.InvalidCode),
            LodgeApiParser.parseActivationResponse(400, "{}", "h")
        )
    }

    @Test
    fun `parseActivationResponse reads the error code envelope and checkInAt`() {
        val notStarted = """
            {"error": {"code": "NOT_YET_CHECKED_IN", "message": "Your stay has not started yet",
             "details": {"checkInAt": 1700000000000}}}
        """.trimIndent()
        val result = LodgeApiParser.parseActivationResponse(403, notStarted, "h")
        assertTrue(result is ActivationResult.NotYetCheckedIn)
        assertEquals(1700000000000L, (result as ActivationResult.NotYetCheckedIn).checkInAtMillis)

        val ended = """{"error": {"code": "STAY_ENDED", "message": "Your stay has ended"}}"""
        assertEquals(
            ActivationResult.StayEnded,
            LodgeApiParser.parseActivationResponse(410, ended, "h")
        )

        // error code alone (without a matching status code) still routes correctly
        assertEquals(
            ActivationResult.StayEnded,
            LodgeApiParser.parseActivationResponse(400, ended, "h")
        )
    }

    @Test
    fun `parseActivationResponse captures serverTime for the countdown offset`() {
        val body = """
            {
              "token": "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
              "session": {
                "roomLabel": "Room 204",
                "guestName": "Rohan Mehta",
                "wifiSsid": "LodgeLink-Guest",
                "wifiToken": "9XP2K4LM10",
                "checkInTimeMillis": 1700000000000,
                "validTillMillis": 1700086400000
              },
              "serverTime": 1700000123456
            }
        """.trimIndent()
        val result = LodgeApiParser.parseActivationResponse(200, body, "h")
        assertTrue(result is ActivationResult.Success)
        assertEquals(1700000123456L, (result as ActivationResult.Success).serverTimeMillis)
    }

    @Test
    fun `parseMeResponse splits 403 not started from 410 stay ended`() {
        val previous = StaySession(
            roomLabel = "Room 204",
            guestName = "Rohan Mehta",
            checkInTimeMillis = 1L,
            validTillMillis = 2L,
            wifiToken = "TOKEN123",
            activationCodeHash = "h",
            guestToken = "jwt"
        )
        val notStarted = """
            {"error": {"code": "NOT_YET_CHECKED_IN", "message": "Your stay has not started yet",
             "details": {"checkInAt": 1700000000000}}}
        """.trimIndent()
        val result = LodgeApiParser.parseMeResponse(403, notStarted, previous)
        assertTrue(result is StayStatusResult.NotYetCheckedIn)
        assertEquals(1700000000000L, (result as StayStatusResult.NotYetCheckedIn).checkInAtMillis)

        assertEquals(
            StayStatusResult.CheckedOut,
            LodgeApiParser.parseMeResponse(
                410,
                """{"error": {"code": "STAY_ENDED", "message": "Your stay has ended"}}""",
                previous
            )
        )
    }

    @Test
    fun `parseMeResponse captures serverTime on an active stay`() {
        val previous = StaySession(
            roomLabel = "Room 204",
            guestName = "Rohan Mehta",
            checkInTimeMillis = 1700000000000L,
            validTillMillis = 1700086400000L,
            wifiToken = "9XP2K4LM",
            activationCodeHash = "hash123",
            guestToken = "jwt-token"
        )
        val body = """
            {
              "session": {
                "roomLabel": "Room 204",
                "guestName": "Rohan Mehta",
                "wifiSsid": "LodgeLink-Guest",
                "wifiToken": "9XP2K4LM",
                "checkInTimeMillis": 1700000000000,
                "validTillMillis": 1700086400000
              },
              "requests": [],
              "serverTime": 1700009999999
            }
        """.trimIndent()
        val result = LodgeApiParser.parseMeResponse(200, body, previous)
        assertTrue(result is StayStatusResult.Active)
        assertEquals(1700009999999L, (result as StayStatusResult.Active).serverTimeMillis)
    }

    @Test
    fun `parseMeResponse syncs extended stay and all quick request states`() {
        val previous = StaySession(
            roomLabel = "Room 204",
            guestName = "Rohan Mehta",
            checkInTimeMillis = 1700000000000L,
            validTillMillis = 1700086400000L,
            wifiToken = "9XP2K4LM",
            activationCodeHash = "hash123",
            guestToken = "jwt-token"
        )
        val body = """
            {
              "session": {
                "roomLabel": "Room 204",
                "guestName": "Rohan Mehta",
                "wifiSsid": "LodgeLink-Guest",
                "wifiToken": "9XP2K4LM",
                "checkInTimeMillis": 1700000000000,
                "validTillMillis": 1700172800000
              },
              "requests": [
                {"id": "r1", "type": "WATER_BOTTLE", "status": "COMPLETED", "createdAtMillis": 1700010000000},
                {"id": "r2", "type": "FRESH_TOWELS", "status": "CONFIRMED", "createdAtMillis": 1700020000000},
                {"id": "r3", "type": "LATE_CHECKOUT", "status": "PENDING", "createdAtMillis": 1700030000000}
              ]
            }
        """.trimIndent()

        val result = LodgeApiParser.parseMeResponse(200, body, previous)
        assertTrue(result is StayStatusResult.Active)
        val active = result as StayStatusResult.Active
        assertTrue(active.wasExtended)
        assertEquals(1700172800000L, active.session.validTillMillis)

        val requests = active.syncedRequests!!
        assertTrue(requests[QuickRequestType.WATER_BOTTLE] is QuickRequestStatus.Done)
        assertTrue(requests[QuickRequestType.FRESH_TOWELS] is QuickRequestStatus.Confirmed)
        assertTrue(requests[QuickRequestType.LATE_CHECKOUT] is QuickRequestStatus.Requested)
    }

    @Test
    fun `parseMeResponse returns Unauthorised on HTTP 401`() {
        val previous = StaySession(
            roomLabel = "Room 204",
            guestName = "Rohan Mehta",
            checkInTimeMillis = 1L,
            validTillMillis = 2L,
            wifiToken = "TOKEN123",
            activationCodeHash = "h",
            guestToken = "jwt"
        )
        assertEquals(
            StayStatusResult.Unauthorised,
            LodgeApiParser.parseMeResponse(401, "{}", previous)
        )
    }

    @Test
    fun `socket payload parser extracts TURN credentials, SDP, and ICE`() {
        val turnJson = JSONObject(
            """{"turnUrls": ["turn:lodge.lan:3478?transport=udp", "turn:lodge.lan:3478?transport=tcp"], "turnUsername": "u1", "turnPassword": "p1"}"""
        )
        val creds = LodgeSocketPayloadParser.parseTurnCredentials(turnJson)
        assertNotNull(creds)
        assertEquals(
            listOf("turn:lodge.lan:3478?transport=udp", "turn:lodge.lan:3478?transport=tcp"),
            creds!!.turnUrls
        )
        assertEquals("u1", creds.turnUsername)
        assertEquals("p1", creds.turnPassword)

        val singleTurnJson = JSONObject(
            """{"turnUrl": "turn:lodge.lan:3478?transport=udp", "turnUsername": "u1", "turnPassword": "p1"}"""
        )
        assertEquals(
            listOf("turn:lodge.lan:3478?transport=udp"),
            LodgeSocketPayloadParser.parseTurnCredentials(singleTurnJson)?.turnUrls
        )

        val answerJson = JSONObject("""{"sdp": "v=0...", "type": "answer"}""")
        val sdp = LodgeSocketPayloadParser.parseSessionDescription(answerJson, SessionDescription.Type.ANSWER)
        assertEquals(SessionDescription.Type.ANSWER, sdp?.type)
        assertEquals("v=0...", sdp?.description)

        val iceJson = JSONObject("""{"candidate": "candidate:1 1 UDP ...", "sdpMid": "0", "sdpMLineIndex": 0}""")
        val ice = LodgeSocketPayloadParser.parseIceCandidate(iceJson)
        assertEquals("candidate:1 1 UDP ...", ice?.sdp)
        assertEquals("0", ice?.sdpMid)
    }
}
