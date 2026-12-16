package com.lodgelink.guest.data

import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationResult
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StayCodeFormatter
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.StayStatusResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import java.util.concurrent.TimeUnit

object LodgeApiParser {

    fun parseActivationResponse(
        statusCode: Int,
        rawBody: String,
        activationCodeHash: String
    ): ActivationResult {
        val errorCode = readErrorCode(rawBody)
        return when {
            statusCode in 200..299 -> {
                val root = runCatching { JSONObject(rawBody) }.getOrNull()
                    ?: return ActivationResult.Failure(ActivationError.Generic)
                val token = root.optString("token", "").trim()
                if (token.isEmpty()) {
                    return ActivationResult.Failure(ActivationError.Generic)
                }
                val sessionObj = root.optJSONObject("session") ?: root
                val session = parseSession(
                    json = sessionObj,
                    activationCodeHash = activationCodeHash,
                    guestToken = token
                ) ?: return ActivationResult.Failure(ActivationError.Generic)
                ActivationResult.Success(
                    session = session,
                    serverTimeMillis = parseTimestampMillis(root, "serverTime")
                )
            }

            statusCode == 403 || errorCode == "NOT_YET_CHECKED_IN" ->
                ActivationResult.NotYetCheckedIn(readCheckInAt(rawBody))

            statusCode == 410 || errorCode == "STAY_ENDED" -> ActivationResult.StayEnded

            statusCode == 429 || errorCode == "RATE_LIMITED" ->
                ActivationResult.Failure(ActivationError.RateLimited)

            statusCode == 409 || errorCode == "CODE_ALREADY_USED" ->
                ActivationResult.Failure(ActivationError.UsedCode)

            statusCode == 400 || statusCode == 401 || statusCode == 404 || errorCode == "INVALID_CODE" ->
                ActivationResult.Failure(ActivationError.InvalidCode)

            else -> ActivationResult.Failure(ActivationError.Generic)
        }
    }

    fun parseMeResponse(
        statusCode: Int,
        rawBody: String,
        previousSession: StaySession
    ): StayStatusResult {
        val errorCode = readErrorCode(rawBody)
        return when {
            statusCode == 401 -> StayStatusResult.Unauthorised

            statusCode == 410 || errorCode == "STAY_ENDED" -> StayStatusResult.CheckedOut

            statusCode == 403 || errorCode == "NOT_YET_CHECKED_IN" ->
                StayStatusResult.NotYetCheckedIn(readCheckInAt(rawBody))

            statusCode in 200..299 -> {
                val root = runCatching { JSONObject(rawBody) }.getOrNull()
                    ?: return StayStatusResult.Error
                val sessionObj = root.optJSONObject("session") ?: root
                val refreshedToken = root.optString("token", "").trim()
                    .ifEmpty { previousSession.guestToken }
                val updated = parseSession(
                    json = sessionObj,
                    activationCodeHash = previousSession.activationCodeHash,
                    guestToken = refreshedToken,
                    fallback = previousSession
                ) ?: return StayStatusResult.Error

                val requestsArray = root.optJSONArray("requests")
                val syncedRequests = if (requestsArray != null) {
                    parseRequestsArray(requestsArray)
                } else {
                    null
                }

                StayStatusResult.Active(
                    session = updated,
                    wasExtended = updated.validTillMillis > previousSession.validTillMillis,
                    syncedRequests = syncedRequests,
                    serverTimeMillis = parseTimestampMillis(root, "serverTime")
                )
            }

            else -> StayStatusResult.Error
        }
    }

    /** Parses GET /api/guest/lodge-info into a LodgeInfo, or null when the body is unusable. */
    fun parseLodgeInfoResponse(statusCode: Int, rawBody: String): LodgeInfo? {
        if (statusCode !in 200..299) return null
        val root = runCatching { JSONObject(rawBody) }.getOrNull() ?: return null
        val info = root.optJSONObject("lodgeInfo") ?: root
        val lodgeName = info.optString("lodgeName", "").trim()
        if (lodgeName.isEmpty()) return null
        return LodgeInfo(
            lodgeName = lodgeName,
            wifiSsid = info.optString("wifiSsid", "").trim(),
            receptionHours = info.optString("receptionHours", "").trim(),
            helpText = info.optString("helpText", "").trim()
        )
    }

    fun parseRequestResponse(
        rawBody: String,
        fallbackTimeMillis: Long = System.currentTimeMillis()
    ): Pair<QuickRequestType, QuickRequestStatus>? {
        val root = runCatching { JSONObject(rawBody) }.getOrNull() ?: return null
        val obj = root.optJSONObject("request") ?: root
        return parseSingleRequestObject(obj, fallbackTimeMillis)
    }

    fun parseRequestsArray(
        array: JSONArray,
        fallbackTimeMillis: Long = System.currentTimeMillis()
    ): Map<QuickRequestType, QuickRequestStatus> {
        val map = mutableMapOf<QuickRequestType, QuickRequestStatus>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val parsed = parseSingleRequestObject(item, fallbackTimeMillis) ?: continue
            map[parsed.first] = parsed.second
        }
        return map
    }

    fun parseSingleRequestObject(
        obj: JSONObject,
        fallbackTimeMillis: Long = System.currentTimeMillis()
    ): Pair<QuickRequestType, QuickRequestStatus>? {
        val type = QuickRequestType.fromApiKey(obj.optString("type", "")) ?: return null
        val requestId = obj.optString("id", "").takeIf { it.isNotBlank() }
        val rawStatus = obj.optString("status", "PENDING").trim().uppercase()
        val timestamp = parseTimestampMillis(
            obj,
            "updatedAtMillis",
            "createdAtMillis",
            "updatedAt",
            "createdAt"
        ) ?: fallbackTimeMillis

        val status = when (rawStatus) {
            "CONFIRMED", "ACCEPTED", "IN_PROGRESS" ->
                QuickRequestStatus.Confirmed(confirmedAtMillis = timestamp, requestId = requestId)
            "COMPLETED", "DONE", "RESOLVED" ->
                QuickRequestStatus.Done(completedAtMillis = timestamp, requestId = requestId)
            "IDLE", "CANCELLED" ->
                QuickRequestStatus.Idle
            else ->
                QuickRequestStatus.Requested(requestedAtMillis = timestamp, requestId = requestId)
        }
        return type to status
    }

    private fun parseSession(
        json: JSONObject,
        activationCodeHash: String,
        guestToken: String,
        fallback: StaySession? = null
    ): StaySession? {
        val roomLabel = json.optString("roomLabel", "")
            .ifBlank { json.optString("room", "") }
            .ifBlank { fallback?.roomLabel.orEmpty() }
            .trim()
        val guestName = json.optString("guestName", "")
            .ifBlank { json.optString("guest", "") }
            .ifBlank { fallback?.guestName.orEmpty() }
            .trim()
        val wifiToken = json.optString("wifiToken", "")
            .ifBlank { fallback?.wifiToken.orEmpty() }
            .trim()
        val wifiSsid = json.optString("wifiSsid", "")
            .ifBlank { fallback?.wifiSsid.orEmpty() }
            .trim()

        val checkInMillis = parseTimestampMillis(
            json,
            "checkInTimeMillis",
            "checkInMillis",
            "checkInAt",
            "checkIn"
        ) ?: fallback?.checkInTimeMillis
        val validTillMillis = parseTimestampMillis(
            json,
            "validTillMillis",
            "checkOutTimeMillis",
            "validTill",
            "checkOutAt"
        ) ?: fallback?.validTillMillis

        if (roomLabel.isEmpty() || guestName.isEmpty() || wifiToken.isEmpty() ||
            checkInMillis == null || validTillMillis == null
        ) {
            return null
        }

        val captivePortalUrl = if (json.has("captivePortalUrl") && !json.isNull("captivePortalUrl")) {
            json.optString("captivePortalUrl", "").ifBlank { null }
        } else {
            fallback?.captivePortalUrl
        }

        return StaySession(
            roomLabel = roomLabel,
            guestName = guestName,
            checkInTimeMillis = checkInMillis,
            validTillMillis = validTillMillis,
            wifiToken = wifiToken,
            activationCodeHash = activationCodeHash,
            guestToken = guestToken,
            wifiSsid = wifiSsid,
            captivePortalUrl = captivePortalUrl
        )
    }

    private fun parseTimestampMillis(obj: JSONObject, vararg keys: String): Long? {
        for (key in keys) {
            if (!obj.has(key) || obj.isNull(key)) continue
            val value = obj.opt(key) ?: continue
            when (value) {
                is Number -> return value.toLong()
                is String -> {
                    val trimmed = value.trim()
                    if (trimmed.isEmpty()) continue
                    trimmed.toLongOrNull()?.let { return it }
                    runCatching { Instant.parse(trimmed).toEpochMilli() }.getOrNull()?.let { return it }
                }
            }
        }
        return null
    }

    /** Reads the server error envelope `{ error: { code } }` (see packages/shared GuestApiErrorSchema). */
    private fun readErrorCode(rawBody: String): String? {
        val root = runCatching { JSONObject(rawBody) }.getOrNull() ?: return null
        val code = root.optJSONObject("error")?.optString("code", "").orEmpty().trim()
        return code.uppercase().ifEmpty { null }
    }

    /** Reads `error.details.checkInAt` returned with 403 NOT_YET_CHECKED_IN. */
    private fun readCheckInAt(rawBody: String): Long? {
        val root = runCatching { JSONObject(rawBody) }.getOrNull() ?: return null
        val details = root.optJSONObject("error")?.optJSONObject("details") ?: return null
        return parseTimestampMillis(details, "checkInAt")
    }
}

class LodgeApiClient(
    private val baseUrlProvider: () -> String = { BuildConfig.BASE_URL.trimEnd('/') },
    private val httpClient: OkHttpClient = defaultHttpClient(),
    private val onUnauthorisedDetected: () -> Unit = {},
    private val clockMillis: () -> Long = { System.currentTimeMillis() }
) {

    suspend fun activate(rawCode: String, deviceId: String): ActivationResult =
        withContext(Dispatchers.IO) {
            val normalized = StayCodeFormatter.normalize(rawCode)
            val codeHash = StayCodeFormatter.sha256Hex(normalized)
            val baseUrl = baseUrlProvider().trimEnd('/')
            val bodyJson = JSONObject()
                .put("code", normalized)
                .put("deviceId", deviceId)
                .toString()

            val request = Request.Builder()
                .url("$baseUrl/api/guest/activate")
                .post(bodyJson.toRequestBody(JSON_MEDIA_TYPE))
                .header("Accept", "application/json")
                .build()

            try {
                httpClient.newCall(request).execute().use { response ->
                    val rawBody = response.body?.string().orEmpty()
                    LodgeApiParser.parseActivationResponse(
                        statusCode = response.code,
                        rawBody = rawBody,
                        activationCodeHash = codeHash
                    )
                }
            } catch (_: IOException) {
                ActivationResult.Failure(ActivationError.Offline)
            } catch (_: Exception) {
                ActivationResult.Failure(ActivationError.Generic)
            }
        }

    suspend fun checkStayStatus(currentSession: StaySession): StayStatusResult =
        withContext(Dispatchers.IO) {
            if (currentSession.guestToken.isBlank()) {
                return@withContext StayStatusResult.Unauthorised
            }
            val baseUrl = baseUrlProvider().trimEnd('/')
            val request = Request.Builder()
                .url("$baseUrl/api/guest/me")
                .get()
                .header("Accept", "application/json")
                .header("Authorization", "Bearer ${currentSession.guestToken}")
                .build()

            try {
                httpClient.newCall(request).execute().use { response ->
                    val rawBody = response.body?.string().orEmpty()
                    val result = LodgeApiParser.parseMeResponse(
                        statusCode = response.code,
                        rawBody = rawBody,
                        previousSession = currentSession
                    )
                    if (result == StayStatusResult.Unauthorised) {
                        onUnauthorisedDetected()
                    }
                    result
                }
            } catch (_: IOException) {
                StayStatusResult.Offline
            } catch (_: Exception) {
                StayStatusResult.Error
            }
        }

    suspend fun fetchLodgeInfo(): LodgeInfo? = withContext(Dispatchers.IO) {
        val baseUrl = baseUrlProvider().trimEnd('/')
        val request = Request.Builder()
            .url("$baseUrl/api/guest/lodge-info")
            .get()
            .header("Accept", "application/json")
            .build()

        try {
            httpClient.newCall(request).execute().use { response ->
                LodgeApiParser.parseLodgeInfoResponse(
                    statusCode = response.code,
                    rawBody = response.body?.string().orEmpty()
                )
            }
        } catch (_: IOException) {
            null
        } catch (_: Exception) {
            null
        }
    }

    suspend fun logout(guestToken: String) = withContext(Dispatchers.IO) {
        if (guestToken.isBlank()) return@withContext
        val baseUrl = baseUrlProvider().trimEnd('/')
        val request = Request.Builder()
            .url("$baseUrl/api/guest/logout")
            .post("{}".toRequestBody(JSON_MEDIA_TYPE))
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $guestToken")
            .build()

        runCatching {
            httpClient.newCall(request).execute().use { /* session revoked server-side */ }
        }
    }

    fun submitQuickRequest(
        type: QuickRequestType,
        guestToken: String
    ): Flow<QuickRequestStatus> = flow {
        if (guestToken.isBlank()) {
            onUnauthorisedDetected()
            emit(QuickRequestStatus.Idle)
            return@flow
        }

        emit(QuickRequestStatus.Sending)
        val baseUrl = baseUrlProvider().trimEnd('/')
        val bodyJson = JSONObject().put("type", type.apiKey).toString()
        val request = Request.Builder()
            .url("$baseUrl/api/guest/requests")
            .post(bodyJson.toRequestBody(JSON_MEDIA_TYPE))
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $guestToken")
            .build()

        try {
            httpClient.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                if (response.code == 401) {
                    onUnauthorisedDetected()
                    emit(QuickRequestStatus.Idle)
                    return@use
                }
                if (response.isSuccessful) {
                    val parsed = LodgeApiParser.parseRequestResponse(rawBody, clockMillis())
                    val status = parsed?.second ?: QuickRequestStatus.Requested(clockMillis())
                    emit(status)
                } else {
                    emit(QuickRequestStatus.Idle)
                }
            }
        } catch (_: IOException) {
            emit(QuickRequestStatus.Idle)
        } catch (_: Exception) {
            emit(QuickRequestStatus.Idle)
        }
    }.flowOn(Dispatchers.IO)

    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }
}
