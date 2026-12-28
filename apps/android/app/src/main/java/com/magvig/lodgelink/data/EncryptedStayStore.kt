package com.magvig.lodgelink.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.magvig.lodgelink.core.SavedStaySession
import kotlinx.coroutines.flow.firstOrNull
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private val Context.stayDataStore: DataStore<Preferences> by preferencesDataStore(name = "lodgelink_secure_stay")

/**
 * Stores ONLY stayId, phone, and cached hotelName in Jetpack DataStore Preferences,
 * encrypted with an AES-256-GCM key held in AndroidKeyStore.
 * Never persists WiFi passwords or call data.
 */
class EncryptedStayStore(private val context: Context) {

    private val keyAlias = "lodgelink_stay_aes_key"
    private val keyStayId = stringPreferencesKey("enc_stay_id")
    private val keyPhone = stringPreferencesKey("enc_phone")
    private val keyHotelName = stringPreferencesKey("enc_hotel_name")
    private val keyCheckOutAtMs = stringPreferencesKey("enc_checkout_at_ms")
    private val keyWifiSuggestionsStayId = stringPreferencesKey("enc_wifi_suggestions_stay_id")

    suspend fun save(session: SavedStaySession) {
        val encStayId = encrypt(session.stayId)
        val encPhone = encrypt(session.phone)
        val encHotel = if (session.hotelName.isNotBlank()) encrypt(session.hotelName) else ""
        val encCheckOut = if (session.checkOutAtMs > 0L) encrypt(session.checkOutAtMs.toString()) else ""
        context.stayDataStore.edit { prefs ->
            prefs[keyStayId] = encStayId
            prefs[keyPhone] = encPhone
            if (encHotel.isNotEmpty()) {
                prefs[keyHotelName] = encHotel
            } else {
                prefs.remove(keyHotelName)
            }
            if (encCheckOut.isNotEmpty()) {
                prefs[keyCheckOutAtMs] = encCheckOut
            } else {
                prefs.remove(keyCheckOutAtMs)
            }
        }
    }

    suspend fun updateHotelName(hotelName: String) {
        if (hotelName.isBlank()) return
        val encHotel = encrypt(hotelName)
        context.stayDataStore.edit { prefs ->
            if (prefs.contains(keyStayId)) {
                prefs[keyHotelName] = encHotel
            }
        }
    }

    suspend fun updateCheckOutAtMs(checkOutAtMs: Long) {
        if (checkOutAtMs <= 0L) return
        val encCheckOut = encrypt(checkOutAtMs.toString())
        context.stayDataStore.edit { prefs ->
            if (prefs.contains(keyStayId)) {
                prefs[keyCheckOutAtMs] = encCheckOut
            }
        }
    }

    suspend fun load(): SavedStaySession? {
        val prefs = context.stayDataStore.data.firstOrNull() ?: return null
        val encStayId = prefs[keyStayId] ?: return null
        val encPhone = prefs[keyPhone] ?: return null
        val encHotel = prefs[keyHotelName]
        val encCheckOut = prefs[keyCheckOutAtMs]
        return try {
            val stayId = decrypt(encStayId)
            val phone = decrypt(encPhone)
            val hotel = if (!encHotel.isNullOrBlank()) decrypt(encHotel) else ""
            val checkOutAtMs = if (!encCheckOut.isNullOrBlank()) decrypt(encCheckOut).toLongOrNull() ?: 0L else 0L
            if (stayId.isBlank() || phone.isBlank()) {
                null
            } else {
                SavedStaySession(stayId, phone, hotel, checkOutAtMs)
            }
        } catch (_: Exception) {
            clear()
            null
        }
    }

    suspend fun markWifiSuggestionsAdded(stayId: String) {
        if (stayId.isBlank()) return
        val encStayId = encrypt(stayId)
        context.stayDataStore.edit { prefs ->
            prefs[keyWifiSuggestionsStayId] = encStayId
        }
    }

    suspend fun hasWifiSuggestionsAddedForStay(stayId: String): Boolean {
        if (stayId.isBlank()) return false
        val prefs = context.stayDataStore.data.firstOrNull() ?: return false
        val encStayId = prefs[keyWifiSuggestionsStayId] ?: return false
        return try {
            decrypt(encStayId) == stayId
        } catch (_: Exception) {
            false
        }
    }

    suspend fun clearWifiSuggestionsFlag() {
        context.stayDataStore.edit { prefs ->
            prefs.remove(keyWifiSuggestionsStayId)
        }
    }

    suspend fun clear() {
        context.stayDataStore.edit { it.clear() }
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = keyStore.getKey(keyAlias, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun encrypt(plainText: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plainText.toByteArray(StandardCharsets.UTF_8))
        val combined = ByteArray(1 + iv.size + encrypted.size)
        combined[0] = iv.size.toByte()
        System.arraycopy(iv, 0, combined, 1, iv.size)
        System.arraycopy(encrypted, 0, combined, 1 + iv.size, encrypted.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val combined = Base64.decode(encoded, Base64.NO_WRAP)
        val ivSize = combined[0].toInt() and 0xFF
        val iv = combined.copyOfRange(1, 1 + ivSize)
        val cipherText = combined.copyOfRange(1 + ivSize, combined.size)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        val plain = cipher.doFinal(cipherText)
        return String(plain, StandardCharsets.UTF_8)
    }
}
