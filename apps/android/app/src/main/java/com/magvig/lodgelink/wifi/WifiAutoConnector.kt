package com.magvig.lodgelink.wifi

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSpecifier
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.util.Log
import com.magvig.lodgelink.core.WifiNetwork
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class WifiSuggestionOutcome {
    IDLE,
    SUCCESS,
    DUPLICATE,
    EXCEEDED_MAX_PER_APP,
    DISALLOWED,
    REMOVED_BY_USER,
    INTERNAL_ERROR,
    SPECIFIER_CONNECTED,
    SPECIFIER_CONNECTING,
    SPECIFIER_FAILED,
}

data class WifiAutoState(
    val outcome: WifiSuggestionOutcome = WifiSuggestionOutcome.IDLE,
    val suggestedSsids: Set<String> = emptySet(),
    val connectedViaSuggestion: Boolean = false,
    val lastAttemptedCount: Int = 0,
)

/**
 * Manages lodge WiFi auto-join using WifiManager.addNetworkSuggestions (primary)
 * and WifiNetworkSpecifier + ConnectivityManager.requestNetwork (fallback).
 * Passwords stay strictly in memory while constructing OS requests and are never logged or stored.
 */
class WifiAutoConnector(private val context: Context) {

    companion object {
        private const val TAG = "WifiAutoConnector"
    }

    private val appContext = context.applicationContext
    private val wifiManager = appContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _state = MutableStateFlow(WifiAutoState())
    val state: StateFlow<WifiAutoState> = _state.asStateFlow()

    // Keep references in memory so removeNetworkSuggestions removes everything we added.
    private var addedSuggestions: List<WifiNetworkSuggestion> = emptyList()
    private var specifierCallback: ConnectivityManager.NetworkCallback? = null
    private var postConnectionReceiver: BroadcastReceiver? = null

    fun registerPostConnectionReceiver() {
        if (postConnectionReceiver != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action == WifiManager.ACTION_WIFI_NETWORK_SUGGESTION_POST_CONNECTION) {
                    _state.value = _state.value.copy(
                        connectedViaSuggestion = true,
                        outcome = WifiSuggestionOutcome.SUCCESS,
                    )
                }
            }
        }
        postConnectionReceiver = receiver
        val filter = IntentFilter(WifiManager.ACTION_WIFI_NETWORK_SUGGESTION_POST_CONNECTION)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                appContext.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                @Suppress("UnspecifiedRegisterReceiverFlag")
                appContext.registerReceiver(receiver, filter)
            }
        } catch (_: Exception) {
            postConnectionReceiver = null
        }
    }

    fun unregisterPostConnectionReceiver() {
        val receiver = postConnectionReceiver ?: return
        try {
            appContext.unregisterReceiver(receiver)
        } catch (_: Exception) {
            // Ignore
        }
        postConnectionReceiver = null
    }

    /**
     * Checks wifiManager.networkSuggestions (API 30+) so app restarts know suggestions
     * were already added without prompting the guest again.
     */
    fun syncExistingSuggestions(expectedSsids: Set<String> = emptySet()): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        return try {
            val existing = wifiManager.networkSuggestions
            val matched = if (expectedSsids.isEmpty()) {
                existing
            } else {
                existing.filter { it.ssid in expectedSsids }
            }
            if (matched.isNotEmpty()) {
                addedSuggestions = existing
                val current = _state.value
                _state.value = current.copy(
                    outcome = if (current.outcome == WifiSuggestionOutcome.IDLE) {
                        WifiSuggestionOutcome.SUCCESS
                    } else {
                        current.outcome
                    },
                    suggestedSsids = matched.mapNotNull { it.ssid }.toSet(),
                )
                true
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    fun addSuggestions(networks: List<WifiNetwork>): WifiSuggestionOutcome {
        val active = networks.filter { it.active && it.ssid.isNotBlank() }
        if (active.isEmpty()) {
            return WifiSuggestionOutcome.INTERNAL_ERROR
        }

        // Remove previous batch before replacing to keep priorities fresh.
        if (addedSuggestions.isNotEmpty()) {
            try {
                wifiManager.removeNetworkSuggestions(addedSuggestions)
            } catch (_: Exception) {
                // Best effort
            }
        }

        val total = active.size
        val suggestions = active.mapIndexed { index, network ->
            val builder = WifiNetworkSuggestion.Builder()
                .setSsid(network.ssid)
                .setPriority(total - index) // First network gets highest priority
                .setIsAppInteractionRequired(true)
            if (network.password.isNotEmpty()) {
                builder.setWpa2Passphrase(network.password)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                builder.setIsInitialAutojoinEnabled(true)
            }
            builder.build()
        }

        val outcome = try {
            val status = wifiManager.addNetworkSuggestions(suggestions)
            mapStatusCode(status)
        } catch (e: SecurityException) {
            Log.w(TAG, "addNetworkSuggestions permission denied")
            WifiSuggestionOutcome.DISALLOWED
        } catch (e: Exception) {
            Log.w(TAG, "addNetworkSuggestions error: ${e.javaClass.simpleName}")
            WifiSuggestionOutcome.INTERNAL_ERROR
        }

        addedSuggestions = if (outcome == WifiSuggestionOutcome.SUCCESS || outcome == WifiSuggestionOutcome.DUPLICATE) {
            suggestions
        } else {
            emptyList()
        }

        _state.value = _state.value.copy(
            outcome = outcome,
            suggestedSsids = active.map { it.ssid }.toSet(),
            lastAttemptedCount = active.size,
        )
        return outcome
    }

    /**
     * Fallback manual connect using WifiNetworkSpecifier for the first active network.
     * Shows Android's own connection confirmation dialog.
     */
    fun connectNowWithSpecifier(network: WifiNetwork) {
        releaseSpecifierRequest()
        _state.value = _state.value.copy(outcome = WifiSuggestionOutcome.SPECIFIER_CONNECTING)

        val specBuilder = WifiNetworkSpecifier.Builder()
            .setSsid(network.ssid)
        if (network.password.isNotEmpty()) {
            specBuilder.setWpa2Passphrase(network.password)
        }
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .setNetworkSpecifier(specBuilder.build())
            .build()

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(net: Network) {
                try {
                    connectivityManager.bindProcessToNetwork(net)
                } catch (_: Exception) {
                    // Best effort
                }
                _state.value = _state.value.copy(
                    outcome = WifiSuggestionOutcome.SPECIFIER_CONNECTED,
                    connectedViaSuggestion = true,
                )
            }

            override fun onUnavailable() {
                _state.value = _state.value.copy(outcome = WifiSuggestionOutcome.SPECIFIER_FAILED)
            }

            override fun onLost(net: Network) {
                try {
                    connectivityManager.bindProcessToNetwork(null)
                } catch (_: Exception) {
                    // Best effort
                }
                _state.value = _state.value.copy(connectedViaSuggestion = false)
            }
        }
        specifierCallback = callback
        try {
            connectivityManager.requestNetwork(request, callback)
        } catch (e: Exception) {
            Log.w(TAG, "requestNetwork failed: ${e.javaClass.simpleName}")
            specifierCallback = null
            _state.value = _state.value.copy(outcome = WifiSuggestionOutcome.SPECIFIER_FAILED)
        }
    }

    /**
     * Remove every WiFi suggestion and specifier request added by this app.
     * Called by endStay() at check-out or cancellation.
     */
    fun removeAllSuggestions() {
        releaseSpecifierRequest()
        try {
            // Passing an empty list removes ALL suggestions previously added by this app on API 29+.
            wifiManager.removeNetworkSuggestions(emptyList())
        } catch (e: Exception) {
            Log.w(TAG, "removeNetworkSuggestions failed: ${e.javaClass.simpleName}")
        }
        addedSuggestions = emptyList()
        _state.value = WifiAutoState()
    }

    private fun releaseSpecifierRequest() {
        val cb = specifierCallback ?: return
        try {
            connectivityManager.bindProcessToNetwork(null)
            connectivityManager.unregisterNetworkCallback(cb)
        } catch (_: Exception) {
            // Already released
        }
        specifierCallback = null
    }

    private fun mapStatusCode(status: Int): WifiSuggestionOutcome {
        return when (status) {
            WifiManager.STATUS_NETWORK_SUGGESTIONS_SUCCESS -> WifiSuggestionOutcome.SUCCESS
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_ADD_DUPLICATE -> WifiSuggestionOutcome.DUPLICATE
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_ADD_EXCEEDS_MAX_PER_APP -> WifiSuggestionOutcome.EXCEEDED_MAX_PER_APP
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_APP_DISALLOWED -> WifiSuggestionOutcome.DISALLOWED
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_REMOVE_INVALID -> WifiSuggestionOutcome.INTERNAL_ERROR
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_ADD_NOT_ALLOWED -> WifiSuggestionOutcome.DISALLOWED
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_ADD_INVALID -> WifiSuggestionOutcome.INTERNAL_ERROR
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_INTERNAL -> WifiSuggestionOutcome.INTERNAL_ERROR
            else -> WifiSuggestionOutcome.REMOVED_BY_USER
        }
    }
}
