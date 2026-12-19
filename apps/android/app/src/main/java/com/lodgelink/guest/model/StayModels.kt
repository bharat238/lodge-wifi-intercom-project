package com.lodgelink.guest.model

import android.net.Uri
import java.net.URI
import java.net.URLDecoder
import java.security.MessageDigest

enum class ThemeMode(val label: String) {
    SYSTEM("System"),
    LIGHT("Light"),
    DARK("Dark")
}

data class StaySession(
    val roomLabel: String,
    val guestName: String,
    val checkInTimeMillis: Long,
    val validTillMillis: Long,
    val wifiToken: String,
    val activationCodeHash: String,
    val guestToken: String = "",
    val wifiSsid: String = "",
    val captivePortalUrl: String? = null
)

/** Lodge details served by GET /api/guest/lodge-info (packages/shared GuestLodgeInfoResponseSchema). */
data class LodgeInfo(
    val lodgeName: String,
    val wifiSsid: String,
    val receptionHours: String,
    val helpText: String
)

enum class QuickRequestType(
    val label: String,
    val apiKey: String
) {
    WATER_BOTTLE("Water Bottle", "WATER_BOTTLE"),
    FRESH_TOWELS("Fresh Towels", "FRESH_TOWELS"),
    ROOM_CLEANING("Room Cleaning", "ROOM_CLEANING"),
    LATE_CHECKOUT("Late Checkout", "LATE_CHECKOUT");

    companion object {
        fun fromApiKey(raw: String?): QuickRequestType? {
            val clean = raw?.trim()?.uppercase() ?: return null
            return when (clean) {
                "DRINKING_WATER" -> WATER_BOTTLE
                else -> entries.firstOrNull { it.apiKey == clean }
            }
        }
    }
}

sealed interface QuickRequestStatus {
    data object Idle : QuickRequestStatus
    data object Sending : QuickRequestStatus
    data class Requested(
        val requestedAtMillis: Long,
        val requestId: String? = null
    ) : QuickRequestStatus

    data class Confirmed(
        val confirmedAtMillis: Long,
        val requestId: String? = null
    ) : QuickRequestStatus

    data class Done(
        val completedAtMillis: Long,
        val requestId: String? = null
    ) : QuickRequestStatus
}

enum class ActivationError(val message: String) {
    InvalidCode("That code is not correct. Check it and try again."),
    ExpiredCode("This code has expired. Ask reception for a new one."),
    UsedCode("This code was already used. Ask reception for a new one."),
    RateLimited("Too many tries. Wait 15 minutes."),
    Offline("You are offline. Connect to the lodge WiFi."),
    Generic("Something went wrong. Try again or ask reception.")
}

sealed class ActivationResult {
    data class Success(
        val session: StaySession,
        val serverTimeMillis: Long? = null
    ) : ActivationResult()

    data class Failure(val error: ActivationError) : ActivationResult()

    /** Server returned 403 NOT_YET_CHECKED_IN: the stay has not started yet. */
    data class NotYetCheckedIn(val checkInAtMillis: Long? = null) : ActivationResult()

    /** Server returned 410 STAY_ENDED: the stay is over, show only the thank-you screen. */
    data object StayEnded : ActivationResult()
}

sealed class StayStatusResult {
    data class Active(
        val session: StaySession,
        val wasExtended: Boolean = false,
        val syncedRequests: Map<QuickRequestType, QuickRequestStatus>? = null,
        val serverTimeMillis: Long? = null
    ) : StayStatusResult()

    data class NotYetCheckedIn(val checkInAtMillis: Long? = null) : StayStatusResult()
    data object CheckedOut : StayStatusResult()
    data object Unauthorised : StayStatusResult()
    data object Offline : StayStatusResult()
    data object Error : StayStatusResult()
}

sealed class CallError(val message: String, val requiresAppSettings: Boolean = false) {
    data object Declined : CallError("Reception declined the call.")
    data object Busy : CallError("Reception is busy. Try again in a minute.")
    data object NoAnswer : CallError("No answer.")
    data object Offline : CallError("Connect to the lodge WiFi to call")
    data object MicrophoneOff : CallError("Microphone is off. Allow it to call.", requiresAppSettings = true)
}

sealed class CallUiState {
    data object Idle : CallUiState()
    data object Ringing : CallUiState()
    data object Connecting : CallUiState()
    data class Connected(
        val elapsedSeconds: Int,
        val isMuted: Boolean,
        val isSpeakerOn: Boolean
    ) : CallUiState()

    data class Reconnecting(
        val elapsedSeconds: Int,
        val isMuted: Boolean,
        val isSpeakerOn: Boolean
    ) : CallUiState()

    data class Failed(val error: CallError) : CallUiState()
}

sealed class HomeUiState {
    data object Loading : HomeUiState()
    data class Ready(
        val session: StaySession,
        val isOffline: Boolean,
        val stayExtendedNotice: Boolean = false,
        val callEndedNotice: Boolean = false,
        val quickRequests: Map<QuickRequestType, QuickRequestStatus> = QuickRequestType.entries.associateWith {
            QuickRequestStatus.Idle
        }
    ) : HomeUiState()

    data object NoActiveStay : HomeUiState()
    data class Error(val message: String) : HomeUiState()
}

sealed class ActivationUiState {
    data object Idle : ActivationUiState()
    data object Loading : ActivationUiState()
    data class Error(val error: ActivationError) : ActivationUiState()
}

sealed class AppScreen {
    data object Activation : AppScreen()
    data object Home : AppScreen()
    data object Calling : AppScreen()
    data object InCall : AppScreen()
    data object StayEnded : AppScreen()
    data object NotYetCheckedIn : AppScreen()
}

object StayCodeFormatter {
    const val MIN_CODE_LENGTH = 6
    const val MAX_CODE_LENGTH = 32

    fun normalize(input: String): String {
        return input
            .trim()
            .uppercase()
            .filter { !it.isWhitespace() && (it.isLetterOrDigit() || it == '-') }
            .take(MAX_CODE_LENGTH)
    }

    fun isValidLength(normalizedCode: String): Boolean {
        return normalizedCode.length in MIN_CODE_LENGTH..MAX_CODE_LENGTH
    }

    fun groupByFour(value: String): String {
        val clean = normalize(value)
        if (clean.isEmpty()) return ""
        return clean.chunked(4).joinToString(" ")
    }

    fun extractFromDeepLink(uri: Uri?): String? {
        if (uri == null) return null
        return extractFromDeepLinkString(uri.toString())
    }

    fun extractFromDeepLinkString(rawUri: String?): String? {
        val trimmed = rawUri?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val parsed = runCatching { URI(trimmed) }.getOrNull() ?: return null
        val scheme = parsed.scheme?.lowercase() ?: return null

        val isSupportedLink = when (scheme) {
            "lodgelink" -> parsed.host.equals("s", ignoreCase = true)
            "https", "http" -> parsed.path?.trimEnd('/').equals("/s", ignoreCase = true)
            else -> false
        }
        if (!isSupportedLink) return null

        val fragmentCandidate = parsed.fragment?.takeIf { it.isNotBlank() }
        val queryCandidate = extractQueryParameter(parsed.rawQuery, "code")
        val candidate = fragmentCandidate ?: queryCandidate ?: return null
        val normalized = normalize(candidate)
        return normalized.takeIf { it.isNotEmpty() }
    }

    fun extractFromQrPayload(rawPayload: String): String? {
        val trimmed = rawPayload.trim()
        if (trimmed.isEmpty()) return null
        val fromLink = extractFromDeepLinkString(trimmed)
        if (fromLink != null) return fromLink
        if (trimmed.contains("://")) return null
        val normalized = normalize(trimmed)
        return normalized.takeIf { it.isNotEmpty() }
    }

    fun sha256Hex(rawCode: String): String {
        val normalized = normalize(rawCode)
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(normalized.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun extractQueryParameter(rawQuery: String?, key: String): String? {
        if (rawQuery.isNullOrBlank()) return null
        for (pair in rawQuery.split('&')) {
            val idx = pair.indexOf('=')
            val name = if (idx >= 0) pair.substring(0, idx) else pair
            if (name.equals(key, ignoreCase = true) && idx >= 0) {
                val value = pair.substring(idx + 1)
                val decoded = runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
                if (decoded.isNotBlank()) return decoded
            }
        }
        return null
    }
}
