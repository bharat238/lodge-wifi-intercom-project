package com.magvig.lodgelink.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class NetworkSnapshot(
    val isOnline: Boolean = true,
    val isOnWifi: Boolean = false,
    val currentSsid: String? = null,
)

internal fun cleanWifiSsid(raw: String?): String? {
    return raw
        ?.removePrefix("\"")
        ?.removeSuffix("\"")
        ?.takeIf { it.isNotBlank() && it != "<unknown ssid>" }
}

class ConnectivityMonitor(private val context: Context) {

    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val wifiManager =
        context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager

    private val lock = Any()
    private val wifiNetworks = mutableMapOf<Network, String?>()
    private var internetConnected: Boolean = readInternetOnline()

    private val _state = MutableStateFlow(snapshotLocked())
    val state: StateFlow<NetworkSnapshot> = _state.asStateFlow()

    private var internetCallback: ConnectivityManager.NetworkCallback? = null
    private var wifiCallback: ConnectivityManager.NetworkCallback? = null

    fun start() {
        registerInternetCallback()
        registerWifiCallback()
        publishState()
    }

    fun stop() {
        internetCallback?.let { cb ->
            try {
                connectivityManager.unregisterNetworkCallback(cb)
            } catch (_: Exception) {
                // Already unregistered
            }
        }
        internetCallback = null

        wifiCallback?.let { cb ->
            try {
                connectivityManager.unregisterNetworkCallback(cb)
            } catch (_: Exception) {
                // Already unregistered
            }
        }
        wifiCallback = null

        synchronized(lock) {
            wifiNetworks.clear()
        }
    }

    fun isCurrentlyOnline(): Boolean = readInternetOnline()

    fun refreshNow() {
        val shouldRestartWifi = synchronized(lock) {
            internetConnected = readInternetOnline()
            wifiNetworks.isNotEmpty() && wifiNetworks.values.all { it == null }
        }
        // Re-registering the WiFi callback after location permission is granted causes
        // Android 12+ to deliver onCapabilitiesChanged with an unredacted WifiInfo SSID.
        if (shouldRestartWifi && wifiCallback != null) {
            unregisterWifiCallbackOnly()
            registerWifiCallback()
        } else {
            refreshTrackedWifiSsids()
        }
        publishState()
    }

    private fun registerInternetCallback() {
        if (internetCallback != null) return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                synchronized(lock) { internetConnected = readInternetOnline() }
                publishState()
            }

            override fun onLost(network: Network) {
                synchronized(lock) { internetConnected = readInternetOnline() }
                publishState()
            }

            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                synchronized(lock) { internetConnected = readInternetOnline() }
                publishState()
            }
        }
        internetCallback = cb
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        try {
            connectivityManager.registerNetworkCallback(request, cb)
        } catch (_: Exception) {
            internetCallback = null
        }
    }

    private fun registerWifiCallback() {
        if (wifiCallback != null) return
        val cb = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) {
                override fun onAvailable(network: Network) {
                    handleWifiAvailable(network)
                }

                override fun onLost(network: Network) {
                    handleWifiLost(network)
                }

                override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                    handleWifiCapabilitiesChanged(network, networkCapabilities)
                }
            }
        } else {
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    handleWifiAvailable(network)
                }

                override fun onLost(network: Network) {
                    handleWifiLost(network)
                }

                override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                    handleWifiCapabilitiesChanged(network, networkCapabilities)
                }
            }
        }
        wifiCallback = cb
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()
        try {
            connectivityManager.registerNetworkCallback(request, cb)
        } catch (_: Exception) {
            wifiCallback = null
        }
    }

    private fun unregisterWifiCallbackOnly() {
        val cb = wifiCallback ?: return
        try {
            connectivityManager.unregisterNetworkCallback(cb)
        } catch (_: Exception) {
            // Already unregistered
        }
        wifiCallback = null
    }

    private fun handleWifiAvailable(network: Network) {
        val ssidFromCaps = try {
            val caps = connectivityManager.getNetworkCapabilities(network)
            extractWifiSsid(caps)
        } catch (_: Exception) {
            null
        }
        synchronized(lock) {
            val existing = wifiNetworks[network]
            wifiNetworks[network] = ssidFromCaps ?: existing
        }
        publishState()
    }

    private fun handleWifiCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
        val ssid = extractWifiSsid(caps) ?: readLegacyWifiSsid()
        synchronized(lock) {
            wifiNetworks[network] = ssid
        }
        publishState()
    }

    private fun handleWifiLost(network: Network) {
        synchronized(lock) {
            wifiNetworks.remove(network)
        }
        publishState()
    }

    private fun refreshTrackedWifiSsids() {
        synchronized(lock) {
            val keys = wifiNetworks.keys.toList()
            for (network in keys) {
                val caps = try {
                    connectivityManager.getNetworkCapabilities(network)
                } catch (_: Exception) {
                    null
                }
                if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                    wifiNetworks.remove(network)
                } else {
                    val freshSsid = extractWifiSsid(caps) ?: readLegacyWifiSsid()
                    if (freshSsid != null) {
                        wifiNetworks[network] = freshSsid
                    }
                }
            }
        }
    }

    private fun extractWifiSsid(caps: NetworkCapabilities?): String? {
        if (caps == null) return null
        val raw = (caps.transportInfo as? WifiInfo)?.ssid
        return cleanWifiSsid(raw)
    }

    @Suppress("DEPRECATION")
    private fun readLegacyWifiSsid(): String? {
        return try {
            cleanWifiSsid(wifiManager.connectionInfo?.ssid)
        } catch (_: SecurityException) {
            null
        }
    }

    private fun readInternetOnline(): Boolean {
        val activeNetwork = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun snapshotLocked(): NetworkSnapshot {
        val isOnWifi = wifiNetworks.isNotEmpty()
        val ssid = if (isOnWifi) {
            wifiNetworks.values.firstOrNull { it != null } ?: readLegacyWifiSsid()
        } else {
            null
        }
        return NetworkSnapshot(
            isOnline = internetConnected,
            isOnWifi = isOnWifi,
            currentSsid = ssid,
        )
    }

    private fun publishState() {
        _state.value = synchronized(lock) { snapshotLocked() }
    }
}
