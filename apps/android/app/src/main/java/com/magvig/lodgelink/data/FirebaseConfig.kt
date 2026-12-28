package com.magvig.lodgelink.data

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.magvig.lodgelink.core.Contract

data class FirebaseConfigState(
    val isConfigured: Boolean,
    val projectId: String,
)

object FirebaseConfigDetector {
    private const val TAG = "FirebaseConfig"

    fun detect(context: Context): FirebaseConfigState {
        return try {
            val app = FirebaseApp.getApps(context).firstOrNull()
                ?: FirebaseApp.initializeApp(context)
            val projectId = app?.options?.projectId.orEmpty()
            val configured = projectId.isNotBlank() && projectId != Contract.PLACEHOLDER_PROJECT_ID
            FirebaseConfigState(
                isConfigured = configured,
                projectId = projectId.ifBlank { Contract.PLACEHOLDER_PROJECT_ID },
            )
        } catch (e: Exception) {
            Log.w(TAG, "Firebase config unavailable")
            FirebaseConfigState(
                isConfigured = false,
                projectId = Contract.PLACEHOLDER_PROJECT_ID,
            )
        }
    }
}
