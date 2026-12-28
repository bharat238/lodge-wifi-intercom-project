package com.magvig.lodgelink.data

import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.ServerClockOffset
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

data class ClockState(
    val offsetMs: Long = 0L,
    val verified: Boolean = false,
)

/**
 * Computes serverOffsetMs from the Date header of a HEAD request to https://<projectId>.web.app/.
 * Falls back to device clock with verified=false when unreachable.
 */
class ServerClock(
    private val projectIdProvider: () -> String,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .followRedirects(true)
        .build(),
) {
    private val _state = MutableStateFlow(ClockState())
    val state: StateFlow<ClockState> = _state.asStateFlow()

    fun nowMs(): Long = ServerClockOffset.serverNowMs(System.currentTimeMillis(), _state.value.offsetMs)

    suspend fun refresh(): ClockState = withContext(Dispatchers.IO) {
        val projectId = projectIdProvider()
        if (projectId.isBlank() || projectId == Contract.PLACEHOLDER_PROJECT_ID) {
            val fallback = ClockState(offsetMs = 0L, verified = false)
            _state.value = fallback
            return@withContext fallback
        }
        val url = "https://$projectId.web.app/"
        try {
            val request = Request.Builder()
                .url(url)
                .head()
                .build()
            val beforeMs = System.currentTimeMillis()
            client.newCall(request).execute().use { response ->
                val afterMs = System.currentTimeMillis()
                val midpointMs = beforeMs + (afterMs - beforeMs) / 2L
                val dateHeader = response.header("Date")
                val offset = ServerClockOffset.computeOffsetMs(dateHeader, midpointMs)
                val next = if (offset != null) {
                    ClockState(offsetMs = offset, verified = true)
                } else {
                    ClockState(offsetMs = 0L, verified = false)
                }
                _state.value = next
                next
            }
        } catch (_: Exception) {
            val fallback = _state.value.copy(verified = false)
            _state.value = fallback
            fallback
        }
    }
}
