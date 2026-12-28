package com.magvig.lodgelink.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.magvig.lodgelink.LodgeLinkApp
import com.magvig.lodgelink.core.CallStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class CallActionReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_DECLINE_CALL = "com.magvig.lodgelink.action.DECLINE_CALL"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_DECLINE_CALL) return
        val callId = intent.getStringExtra(NotificationHelper.EXTRA_CALL_ID) ?: return
        NotificationHelper.cancelCallNotification(context)

        val app = context.applicationContext as? LodgeLinkApp ?: return
        val pendingResult = goAsync()
        if (app.container.callEngine.state.value.callId == callId) {
            app.container.callEngine.declineIncomingCall()
        }
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                app.container.repository.updateCallStatus(callId, CallStatus.DECLINED, setEndedAt = true)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
