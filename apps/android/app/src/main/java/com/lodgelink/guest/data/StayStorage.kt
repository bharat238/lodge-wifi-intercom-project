package com.lodgelink.guest.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.lodgelink.guest.model.StaySession
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

interface StayKeyProvider {
    fun getOrCreateSecretKey(): SecretKey
}

class AndroidKeyStoreKeyProvider(
    private val alias: String = KEY_ALIAS
) : StayKeyProvider {

    override fun getOrCreateSecretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existingKey = keyStore.getKey(alias, null) as? SecretKey
        if (existingKey != null) return existingKey

        val keyGenerator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            ANDROID_KEYSTORE
        )
        val spec = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "lodgelink_stay_aes_key"
    }
}

interface StaySessionStorage {
    fun saveSession(session: StaySession)
    fun loadSession(): StaySession?
    fun clearSession()
    fun markStayEnded()
    fun isStayEnded(): Boolean
    fun clearStayEnded()
    fun markCodeUsed(codeHash: String)
    fun isCodeUsed(codeHash: String): Boolean
    fun clearAllForDev()
}

class EncryptedStayStorage(
    private val context: Context,
    private val keyProvider: StayKeyProvider = AndroidKeyStoreKeyProvider()
) : StaySessionStorage {

    private val sessionFile: File
        get() = File(context.filesDir, SESSION_FILE_NAME)

    private val deviceIdFile: File
        get() = File(context.filesDir, DEVICE_ID_FILE_NAME)

    private val statePrefs
        get() = context.getSharedPreferences(STATE_PREFS_NAME, Context.MODE_PRIVATE)

    /**
     * Randomly generated install identifier, persisted encrypted-at-rest and stable across
     * app restarts. Sent to the server on activation so it can enforce per-device limits.
     */
    @Synchronized
    fun getOrCreateDeviceId(): String {
        val existing = decryptFromFile(deviceIdFile)?.trim()
        if (!existing.isNullOrEmpty()) return existing
        val generated = java.util.UUID.randomUUID().toString()
        encryptToFile(deviceIdFile, generated)
        return generated
    }

    private fun encryptToFile(file: File, plaintext: String) {
        val secretKey = keyProvider.getOrCreateSecretKey()
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey)
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))

        val payload = ByteArray(1 + iv.size + ciphertext.size)
        payload[0] = iv.size.toByte()
        System.arraycopy(iv, 0, payload, 1, iv.size)
        System.arraycopy(ciphertext, 0, payload, 1 + iv.size, ciphertext.size)

        file.writeBytes(payload)
    }

    private fun decryptFromFile(file: File): String? {
        if (!file.exists()) return null
        return runCatching {
            val payload = file.readBytes()
            if (payload.size < 2) return null
            val ivLength = payload[0].toInt() and 0xFF
            if (ivLength <= 0 || payload.size <= 1 + ivLength) return null

            val iv = payload.copyOfRange(1, 1 + ivLength)
            val ciphertext = payload.copyOfRange(1 + ivLength, payload.size)

            val secretKey = keyProvider.getOrCreateSecretKey()
            val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(GCM_TAG_BITS, iv))
            cipher.doFinal(ciphertext).toString(Charsets.UTF_8)
        }.getOrNull()
    }

    @Synchronized
    override fun saveSession(session: StaySession) {
        val json = JSONObject().apply {
            put(KEY_ROOM, session.roomLabel)
            put(KEY_GUEST, session.guestName)
            put(KEY_CHECK_IN, session.checkInTimeMillis)
            put(KEY_VALID_TILL, session.validTillMillis)
            put(KEY_WIFI_TOKEN, session.wifiToken)
            put(KEY_CODE_HASH, session.activationCodeHash)
            put(KEY_GUEST_TOKEN, session.guestToken)
            put(KEY_WIFI_SSID, session.wifiSsid)
            if (session.captivePortalUrl != null) {
                put(KEY_CAPTIVE_PORTAL_URL, session.captivePortalUrl)
            }
        }.toString()

        val secretKey = keyProvider.getOrCreateSecretKey()
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey)
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(json.toByteArray(Charsets.UTF_8))

        val payload = ByteArray(1 + iv.size + ciphertext.size)
        payload[0] = iv.size.toByte()
        System.arraycopy(iv, 0, payload, 1, iv.size)
        System.arraycopy(ciphertext, 0, payload, 1 + iv.size, ciphertext.size)

        sessionFile.writeBytes(payload)
        statePrefs.edit()
            .putBoolean(PREF_STAY_ENDED, false)
            .remove(PREF_LEGACY_ENDED_SUMMARY)
            .apply()
    }

    @Synchronized
    override fun loadSession(): StaySession? {
        val file = sessionFile
        if (!file.exists()) return null

        return runCatching {
            val payload = file.readBytes()
            if (payload.size < 2) return null
            val ivLength = payload[0].toInt() and 0xFF
            if (ivLength <= 0 || payload.size <= 1 + ivLength) return null

            val iv = payload.copyOfRange(1, 1 + ivLength)
            val ciphertext = payload.copyOfRange(1 + ivLength, payload.size)

            val secretKey = keyProvider.getOrCreateSecretKey()
            val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(GCM_TAG_BITS, iv))
            val plaintext = cipher.doFinal(ciphertext).toString(Charsets.UTF_8)

            val json = JSONObject(plaintext)
            val rawSsid = json.optString(KEY_WIFI_SSID, "").ifBlank { DEFAULT_WIFI_SSID }
            val rawPortal = if (json.has(KEY_CAPTIVE_PORTAL_URL) && !json.isNull(KEY_CAPTIVE_PORTAL_URL)) {
                json.optString(KEY_CAPTIVE_PORTAL_URL, "").ifBlank { null }
            } else {
                null
            }
            StaySession(
                roomLabel = json.getString(KEY_ROOM),
                guestName = json.getString(KEY_GUEST),
                checkInTimeMillis = json.getLong(KEY_CHECK_IN),
                validTillMillis = json.getLong(KEY_VALID_TILL),
                wifiToken = json.getString(KEY_WIFI_TOKEN),
                activationCodeHash = json.getString(KEY_CODE_HASH),
                guestToken = json.optString(KEY_GUEST_TOKEN, ""),
                wifiSsid = rawSsid,
                captivePortalUrl = rawPortal
            )
        }.getOrElse {
            clearSession()
            null
        }
    }

    @Synchronized
    override fun clearSession() {
        val file = sessionFile
        if (file.exists()) {
            runCatching {
                val length = file.length().toInt().coerceAtLeast(0)
                if (length > 0) {
                    val wipe = ByteArray(length)
                    SecureRandom().nextBytes(wipe)
                    file.writeBytes(wipe)
                }
            }
            file.delete()
        }
    }

    @Synchronized
    override fun markStayEnded() {
        clearSession()
        statePrefs.edit()
            .putBoolean(PREF_STAY_ENDED, true)
            .remove(PREF_LEGACY_ENDED_SUMMARY)
            .apply()
    }

    @Synchronized
    override fun isStayEnded(): Boolean {
        return statePrefs.getBoolean(PREF_STAY_ENDED, false)
    }

    @Synchronized
    override fun clearStayEnded() {
        statePrefs.edit()
            .putBoolean(PREF_STAY_ENDED, false)
            .remove(PREF_LEGACY_ENDED_SUMMARY)
            .apply()
    }

    @Synchronized
    override fun markCodeUsed(codeHash: String) {
        val current = statePrefs.getStringSet(PREF_USED_CODES, emptySet())?.toMutableSet()
            ?: mutableSetOf()
        current.add(codeHash)
        statePrefs.edit().putStringSet(PREF_USED_CODES, current).apply()
    }

    @Synchronized
    override fun isCodeUsed(codeHash: String): Boolean {
        val current = statePrefs.getStringSet(PREF_USED_CODES, emptySet()).orEmpty()
        return current.contains(codeHash)
    }

    @Synchronized
    override fun clearAllForDev() {
        clearSession()
        statePrefs.edit().clear().apply()
    }

    companion object {
        private const val SESSION_FILE_NAME = "lodgelink_session.enc"
        private const val DEVICE_ID_FILE_NAME = "lodgelink_device.enc"
        private const val STATE_PREFS_NAME = "lodgelink_state"
        private const val PREF_STAY_ENDED = "stay_ended"
        private const val PREF_LEGACY_ENDED_SUMMARY = "ended_summary"
        private const val PREF_USED_CODES = "used_code_hashes"
        private const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
        private const val DEFAULT_WIFI_SSID = "LodgeLink-Guest"

        private const val KEY_ROOM = "room"
        private const val KEY_GUEST = "guest"
        private const val KEY_CHECK_IN = "check_in"
        private const val KEY_VALID_TILL = "valid_till"
        private const val KEY_WIFI_TOKEN = "wifi_token"
        private const val KEY_CODE_HASH = "code_hash"
        private const val KEY_GUEST_TOKEN = "guest_token"
        private const val KEY_WIFI_SSID = "wifi_ssid"
        private const val KEY_CAPTIVE_PORTAL_URL = "captive_portal_url"
    }
}
