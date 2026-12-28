package com.magvig.lodgelink.ui.viewmodel

import com.magvig.lodgelink.data.NetworkSnapshot
import com.magvig.lodgelink.data.cleanWifiSsid
import com.magvig.lodgelink.wifi.WifiAutoState
import com.magvig.lodgelink.wifi.WifiSuggestionOutcome
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WifiStatusPolicyTest {

    private val lodgeSsids = setOf("Lodge-5G", "Lodge-Lobby")

    @Test
    fun cleanWifiSsid_stripsQuotesAndRejectsUnknownOrBlank() {
        assertEquals("Lodge-5G", cleanWifiSsid("\"Lodge-5G\""))
        assertEquals("Lodge-Lobby", cleanWifiSsid("Lodge-Lobby"))
        assertNull(cleanWifiSsid("<unknown ssid>"))
        assertNull(cleanWifiSsid("\"<unknown ssid>\""))
        assertNull(cleanWifiSsid(""))
        assertNull(cleanWifiSsid("   "))
        assertNull(cleanWifiSsid(null))
    }

    @Test
    fun timeoutConstant_is60Seconds() {
        assertEquals(60_000L, WIFI_CONNECT_TIMEOUT_MS)
    }

    @Test
    fun onLodgeSsid_returnsConnectedSsidEvenWithoutInternet() {
        val status = computeWifiUiStatus(
            net = NetworkSnapshot(isOnline = false, isOnWifi = true, currentSsid = "Lodge-5G"),
            ws = WifiAutoState(outcome = WifiSuggestionOutcome.SUCCESS, suggestedSsids = lodgeSsids),
            activeNetworkSsids = lodgeSsids,
            hasLoadedEmptyNetworks = false,
            suggestionsAlreadyAddedForStay = true,
            connectTimedOut = false,
        )
        assertEquals(WifiUiStatus.CONNECTED_SSID, status)
    }

    @Test
    fun onWifiWithNullSsidAfterSuggestionsSuccess_returnsConnectedGenericNeverEndlessConnecting() {
        val status = computeWifiUiStatus(
            net = NetworkSnapshot(isOnline = true, isOnWifi = true, currentSsid = null),
            ws = WifiAutoState(outcome = WifiSuggestionOutcome.SUCCESS, suggestedSsids = lodgeSsids),
            activeNetworkSsids = lodgeSsids,
            hasLoadedEmptyNetworks = false,
            suggestionsAlreadyAddedForStay = false,
            connectTimedOut = false,
        )
        assertEquals(WifiUiStatus.CONNECTED_GENERIC, status)
    }

    @Test
    fun onWifiWithNullSsidAfterDuplicate_returnsConnectedGeneric() {
        val status = computeWifiUiStatus(
            net = NetworkSnapshot(isOnline = true, isOnWifi = true, currentSsid = null),
            ws = WifiAutoState(outcome = WifiSuggestionOutcome.DUPLICATE, suggestedSsids = lodgeSsids),
            activeNetworkSsids = lodgeSsids,
            hasLoadedEmptyNetworks = false,
            suggestionsAlreadyAddedForStay = false,
            connectTimedOut = false,
        )
        assertEquals(WifiUiStatus.CONNECTED_GENERIC, status)
    }

    @Test
    fun onWifiWithNullSsidAfterRestartSavedFlag_returnsConnectedGeneric() {
        val status = computeWifiUiStatus(
            net = NetworkSnapshot(isOnline = true, isOnWifi = true, currentSsid = null),
            ws = WifiAutoState(outcome = WifiSuggestionOutcome.IDLE),
            activeNetworkSsids = lodgeSsids,
            hasLoadedEmptyNetworks = false,
            suggestionsAlreadyAddedForStay = true,
            connectTimedOut = false,
        )
        assertEquals(WifiUiStatus.CONNECTED_GENERIC, status)
    }

    @Test
    fun onMobileDataOnlyAfterSuggestions_connectingThenNotConnectedAfterTimeout() {
        val mobileOnly = NetworkSnapshot(isOnline = true, isOnWifi = false, currentSsid = null)
        val ws = WifiAutoState(outcome = WifiSuggestionOutcome.SUCCESS, suggestedSsids = lodgeSsids)

        assertEquals(
            WifiUiStatus.CONNECTING,
            computeWifiUiStatus(
                net = mobileOnly,
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.NOT_CONNECTED,
            computeWifiUiStatus(
                net = mobileOnly,
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = true,
            ),
        )
    }

    @Test
    fun onDifferentNamedWifiAfterSuggestions_connectingThenNotConnectedAfterTimeout() {
        val otherWifi = NetworkSnapshot(isOnline = true, isOnWifi = true, currentSsid = "HomeWifi")
        val ws = WifiAutoState(outcome = WifiSuggestionOutcome.SUCCESS, suggestedSsids = lodgeSsids)

        assertEquals(
            WifiUiStatus.CONNECTING,
            computeWifiUiStatus(
                net = otherWifi,
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.NOT_CONNECTED,
            computeWifiUiStatus(
                net = otherWifi,
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = true,
            ),
        )
    }

    @Test
    fun postConnectionFlagButWifiLost_doesNotReportConnected() {
        val disconnected = NetworkSnapshot(isOnline = true, isOnWifi = false, currentSsid = null)
        val ws = WifiAutoState(
            outcome = WifiSuggestionOutcome.SUCCESS,
            suggestedSsids = lodgeSsids,
            connectedViaSuggestion = true,
        )

        assertEquals(
            WifiUiStatus.NOT_CONNECTED,
            computeWifiUiStatus(
                net = disconnected,
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = true,
            ),
        )
    }

    @Test
    fun restartWithSavedFlagAndIdleOutcome_showsCurrentStatus() {
        val ws = WifiAutoState(outcome = WifiSuggestionOutcome.IDLE)

        assertEquals(
            WifiUiStatus.CONNECTED_SSID,
            computeWifiUiStatus(
                net = NetworkSnapshot(isOnline = true, isOnWifi = true, currentSsid = "Lodge-Lobby"),
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.CONNECTING,
            computeWifiUiStatus(
                net = NetworkSnapshot(isOnline = true, isOnWifi = false, currentSsid = null),
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.NOT_CONNECTED,
            computeWifiUiStatus(
                net = NetworkSnapshot(isOnline = true, isOnWifi = false, currentSsid = null),
                ws = ws,
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = true,
                connectTimedOut = true,
            ),
        )
    }

    @Test
    fun specifierConnectingAndConnected_mapCorrectly() {
        val noWifi = NetworkSnapshot(isOnline = false, isOnWifi = false, currentSsid = null)
        assertEquals(
            WifiUiStatus.CONNECTING,
            computeWifiUiStatus(
                net = noWifi,
                ws = WifiAutoState(outcome = WifiSuggestionOutcome.SPECIFIER_CONNECTING),
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.NOT_CONNECTED,
            computeWifiUiStatus(
                net = noWifi,
                ws = WifiAutoState(outcome = WifiSuggestionOutcome.SPECIFIER_CONNECTING),
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = true,
            ),
        )
        assertEquals(
            WifiUiStatus.CONNECTED_GENERIC,
            computeWifiUiStatus(
                net = NetworkSnapshot(isOnline = false, isOnWifi = true, currentSsid = null),
                ws = WifiAutoState(outcome = WifiSuggestionOutcome.SPECIFIER_CONNECTED),
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = false,
            ),
        )
    }

    @Test
    fun disallowedRemovedEmptyAndOffline_mapCorrectly() {
        val online = NetworkSnapshot(isOnline = true, isOnWifi = false, currentSsid = null)
        val offline = NetworkSnapshot(isOnline = false, isOnWifi = false, currentSsid = null)

        assertEquals(
            WifiUiStatus.NEEDS_APPROVAL,
            computeWifiUiStatus(
                net = online,
                ws = WifiAutoState(outcome = WifiSuggestionOutcome.DISALLOWED),
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.NEEDS_APPROVAL,
            computeWifiUiStatus(
                net = online,
                ws = WifiAutoState(outcome = WifiSuggestionOutcome.REMOVED_BY_USER),
                activeNetworkSsids = lodgeSsids,
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.EMPTY,
            computeWifiUiStatus(
                net = online,
                ws = WifiAutoState(),
                activeNetworkSsids = emptySet(),
                hasLoadedEmptyNetworks = true,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = false,
            ),
        )
        assertEquals(
            WifiUiStatus.OFFLINE,
            computeWifiUiStatus(
                net = offline,
                ws = WifiAutoState(),
                activeNetworkSsids = emptySet(),
                hasLoadedEmptyNetworks = false,
                suggestionsAlreadyAddedForStay = false,
                connectTimedOut = false,
            ),
        )
    }
}
