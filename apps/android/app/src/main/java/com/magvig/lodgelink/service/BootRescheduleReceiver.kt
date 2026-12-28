package com.magvig.lodgelink.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.magvig.lodgelink.LodgeLinkApp
import kotlinx.coroutines.launch

/**
 * Restores check-out enforcement after device reboot or app update.
 * Cleans up immediately if expired; otherwise reschedules the check-out alarm.
 */
class BootRescheduleReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val actionName = intent?.action
        if (actionName != Intent.ACTION_BOOT_COMPLETED &&
            actionName != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }
        val appContext = context.applicationContext
        val container = (appContext as? LodgeLinkApp)?.container ?: return
        val pendingResult = goAsync()

        container.appScope.launch {
            try {
                val saved = container.stayStore.load() ?: return@launch
                container.serverClock.refresh()
                val action = StayCleanupPolicy.decideOnBootOrReplace(
                    savedStayId = saved.stayId,
                    savedCheckOutAtMs = saved.checkOutAtMs,
                    serverNowMs = container.serverClock.nowMs(),
                )
                when (action) {
                    StayCleanupPolicy.BootAction.CLEANUP_EXPIRED -> {
                        StayCleanupManager.cleanupStay(appContext, container)
                    }
                    StayCleanupPolicy.BootAction.RESCHEDULE -> {
                        CheckoutAlarmScheduler.schedule(
                            context = appContext,
                            stayId = saved.stayId,
                            checkOutAtMs = saved.checkOutAtMs,
                            serverOffsetMs = container.serverClock.state.value.offsetMs,
                        )
                        StayService.start(appContext, saved.stayId, saved.checkOutAtMs)
                    }
                    StayCleanupPolicy.BootAction.NO_STAY -> Unit
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
