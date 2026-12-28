package com.magvig.lodgelink.core

import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.math.max

/**
 * Pure Kotlin contract rules shared identically between the LodgeLink web dashboard
 * and the guest Android app. Do not alter normalisation, alphabet, or phase rules.
 */
object Contract {
    const val PLACEHOLDER_PROJECT_ID = "placeholder-project"
    const val ACCESS_CODE_LENGTH = 10
    const val ACCESS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    const val THANK_YOU_TEXT =
        "Thank you for visiting. To use this app again, please visit us again."

    const val CALL_RING_TIMEOUT_MS = 45_000L
    const val CALL_WAITING_TIMEOUT_MS = 300_000L
    const val REQUEST_COOLDOWN_MS = 30_000L
    const val MAX_REQUEST_NOTE_LENGTH = 100
    const val ACTIVATE_MAX_FAILURES = 5
    const val ACTIVATE_LOCKOUT_MS = 60_000L
    const val NETWORKS_QUERY_LIMIT = 20L
    const val REQUESTS_QUERY_LIMIT = 10L

    private val allowedCodeChars: Set<Char> = ACCESS_CODE_ALPHABET.toSet()

    /**
     * Keep digits only; if exactly 10 digits, prefix "91".
     * Example: "+91 98765-43210" -> "919876543210", "9876543210" -> "919876543210".
     */
    fun normalisePhone(raw: String): String {
        val digits = raw.filter { it.isDigit() }
        return if (digits.length == 10) "91$digits" else digits
    }

    /**
     * True when the raw or normalised input represents a valid Indian 10-digit mobile
     * (normalised to 12 digits starting with "91") or a valid international number (11..15 digits).
     */
    fun isValidPhone(normalised: String): Boolean {
        if (normalised.isEmpty() || !normalised.all { it.isDigit() }) return false
        return if (normalised.startsWith("91")) {
            normalised.length == 12
        } else {
            normalised.length in 10..15
        }
    }

    /**
     * Remove dashes and spaces and upper-case the access code.
     */
    fun cleanAccessCode(raw: String): String {
        return raw
            .replace("-", "")
            .replace(" ", "")
            .replace("\t", "")
            .replace("\n", "")
            .uppercase(Locale.US)
    }

    /**
     * Strictly 10 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (no I, O, 0, 1).
     */
    fun isValidAccessCode(code: String): Boolean {
        val cleaned = cleanAccessCode(code)
        return cleaned.length == ACCESS_CODE_LENGTH && cleaned.all { it in allowedCodeChars }
    }

    /**
     * Human-readable grouping "ABCDE-FGHJK".
     */
    fun formatAccessCode(code: String): String {
        val cleaned = cleanAccessCode(code)
        return if (cleaned.length == ACCESS_CODE_LENGTH) {
            "${cleaned.substring(0, 5)}-${cleaned.substring(5, 10)}"
        } else {
            cleaned
        }
    }

    /**
     * Compute the stay phase using serverNowMs:
     * - ENDED if status == "cancelled" or serverNowMs >= checkOutAtMs
     * - BEFORE if serverNowMs < checkInAtMs
     * - ACTIVE otherwise
     */
    fun stayPhase(
        serverNowMs: Long,
        checkInAtMs: Long,
        checkOutAtMs: Long,
        status: String?,
    ): StayPhase {
        if (status == "cancelled") return StayPhase.ENDED
        if (serverNowMs >= checkOutAtMs) return StayPhase.ENDED
        if (serverNowMs < checkInAtMs) return StayPhase.BEFORE
        return StayPhase.ACTIVE
    }

    /**
     * Return the exact epoch-ms timestamp of the next automatic phase transition,
     * or null when the stay has already ended.
     */
    fun nextPhaseBoundaryMs(
        serverNowMs: Long,
        checkInAtMs: Long,
        checkOutAtMs: Long,
        status: String?,
    ): Long? {
        return when (stayPhase(serverNowMs, checkInAtMs, checkOutAtMs, status)) {
            StayPhase.BEFORE -> checkInAtMs
            StayPhase.ACTIVE -> checkOutAtMs
            StayPhase.ENDED -> null
        }
    }

    /**
     * Format remaining duration compactly for live countdowns (e.g., "2d 04h", "03:14:22", "02:05").
     */
    fun formatCountdown(remainingMs: Long): String {
        val totalSeconds = max(0L, (remainingMs + 999L) / 1000L)
        val days = totalSeconds / 86_400L
        val hours = (totalSeconds % 86_400L) / 3_600L
        val minutes = (totalSeconds % 3_600L) / 60L
        val seconds = totalSeconds % 60L
        return when {
            days > 0 -> String.format(Locale.US, "%dd %02dh %02dm", days, hours, minutes)
            hours > 0 -> String.format(Locale.US, "%02d:%02d:%02d", hours, minutes, seconds)
            else -> String.format(Locale.US, "%02d:%02d", minutes, seconds)
        }
    }
}

enum class StayPhase {
    BEFORE,
    ACTIVE,
    ENDED,
}

/**
 * Pure helper for parsing HTTP Date header (RFC 7231 / RFC 1123) and computing serverOffsetMs.
 */
object ServerClockOffset {
    private val rfc1123Patterns = listOf(
        "EEE, dd MMM yyyy HH:mm:ss zzz",
        "EEEE, dd-MMM-yy HH:mm:ss zzz",
        "EEE MMM d HH:mm:ss yyyy",
    )

    fun parseHttpDateMs(dateHeader: String?): Long? {
        if (dateHeader.isNullOrBlank()) return null
        val trimmed = dateHeader.trim()
        for (pattern in rfc1123Patterns) {
            try {
                val sdf = SimpleDateFormat(pattern, Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("GMT")
                val parsed = sdf.parse(trimmed)
                if (parsed != null) return parsed.time
            } catch (_: Exception) {
                // Try next RFC format
            }
        }
        return null
    }

    /**
     * serverOffsetMs = serverTimeMs - deviceNowMs.
     * Positive when server clock is ahead of the phone clock.
     */
    fun computeOffsetMs(serverDateHeader: String?, deviceNowMs: Long): Long? {
        val serverMs = parseHttpDateMs(serverDateHeader) ?: return null
        return serverMs - deviceNowMs
    }

    /**
     * Return estimated server time from current device time and stored offset.
     */
    fun serverNowMs(deviceNowMs: Long, offsetMs: Long): Long = deviceNowMs + offsetMs
}
