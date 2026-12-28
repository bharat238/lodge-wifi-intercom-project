package com.magvig.lodgelink.core

import androidx.annotation.Keep

@Keep
data class Stay(
    val id: String = "",
    val guestName: String = "",
    val guestPhone: String = "",
    val roomNumber: String = "",
    val checkInAtMs: Long = 0L,
    val checkOutAtMs: Long = 0L,
    val status: String? = null,
)

@Keep
data class SavedStaySession(
    val stayId: String,
    val phone: String,
    val hotelName: String = "",
    val checkOutAtMs: Long = 0L,
)

@Keep
data class WifiNetwork(
    val id: String = "",
    val label: String = "",
    val ssid: String = "",
    // Kept in memory only; never persisted to disk, logged, or rendered in UI.
    val password: String = "",
    val active: Boolean = true,
) {
    override fun toString(): String = "WifiNetwork(id=$id, label=$label, ssid=$ssid, active=$active)"
}

enum class RequestType(val wireValue: String) {
    WATER_BOTTLE("water_bottle"),
    TOWELS("towels"),
    CLEANING("cleaning"),
    OTHER("other");

    companion object {
        fun fromWire(value: String?): RequestType =
            entries.firstOrNull { it.wireValue == value } ?: OTHER
    }
}

@Keep
data class GuestRequest(
    val id: String = "",
    val stayId: String = "",
    val roomNumber: String = "",
    val type: RequestType = RequestType.OTHER,
    val note: String? = null,
    val status: String = "open",
    val createdAtMs: Long = 0L,
    val doneAtMs: Long? = null,
) {
    val isDone: Boolean get() = status == "done"
}

enum class CallDirection(val wireValue: String) {
    GUEST_TO_RECEPTION("guest_to_reception"),
    RECEPTION_TO_GUEST("reception_to_guest");

    companion object {
        fun fromWire(value: String?): CallDirection? =
            entries.firstOrNull { it.wireValue == value }
    }
}

enum class CallStatus(val wireValue: String) {
    RINGING("ringing"),
    ANSWERED("answered"),
    ENDED("ended"),
    DECLINED("declined"),
    MISSED("missed");

    companion object {
        fun fromWire(value: String?): CallStatus? =
            entries.firstOrNull { it.wireValue == value }
    }
}

@Keep
data class SdpData(
    val type: String = "",
    val sdp: String = "",
)

@Keep
data class IceCandidateData(
    val candidate: String = "",
    val sdpMid: String = "",
    val sdpMLineIndex: Int = 0,
)

@Keep
data class CallDoc(
    val id: String = "",
    val stayId: String = "",
    val roomNumber: String = "",
    val hotelName: String = "",
    val direction: CallDirection = CallDirection.GUEST_TO_RECEPTION,
    val status: CallStatus = CallStatus.RINGING,
    val createdAtMs: Long = 0L,
    val offer: SdpData? = null,
    val answer: SdpData? = null,
    val lineBusy: Boolean = false,
)

/**
 * Optional TURN server configuration so a relay can be configured later without changing call logic.
 */
data class TurnConfig(
    val url: String = "",
    val username: String = "",
    val credential: String = "",
) {
    val urls: List<String>
        get() = url.split(',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }

    val isConfigured: Boolean
        get() = urls.isNotEmpty() && username.isNotBlank() && credential.isNotBlank()
}
