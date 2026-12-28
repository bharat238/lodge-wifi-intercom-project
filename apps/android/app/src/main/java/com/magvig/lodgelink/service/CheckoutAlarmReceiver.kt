package com.magvig.lodgelink.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.magvig.lodgelink.LodgeLinkApp
import kotlinx.coroutines.launch

/**
 * Non-exported receiver fired by AlarmManager at the guest's check-out time.
 * Runs the shared cleanup without needing any UI open.
 */
class CheckoutAlarmReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != CheckoutAlarmScheduler.ACTION_CHECKOUT_ALARM) return
        val appContext = context.applicationContext
        val container = (appContext as? LodgeLinkApp)?.container ?: return
        val pendingResult = goAsync()

        container.appScope.launch {
            try {
                container.serverClock.refresh()
                val saved = container.stayStore.load()
                val stayId = saved?.stayId ?: intent.getStringExtra(CheckoutAlarmScheduler.EXTRA_STAY_ID)
                val checkOutAtMs = if (saved != null && saved.checkOutAtMs > 0L) {
                    saved.checkOutAtMs
                } else {
                    intent.getLongExtra(CheckoutAlarmScheduler.EXTRA_CHECKOUT_MS, 0L)
                }
                val action = StayCleanupPolicy.decideOnBootOrReplace(
                    savedStayId = stayId,
                    savedCheckOutAtMs = checkOutAtMs,
                    serverNowMs = container.serverClock.nowMs(),
                )
                when (action) {
                    StayCleanupPolicy.BootAction.CLEANUP_EXPIRED -> {
                        StayCleanupManager.cleanupStay(appContext, container)
                    }
                    StayCleanupPolicy.BootAction.RESCHEDULE -> {
                        if (!stayId.isNullOrBlank()) {
                            CheckoutAlarmScheduler.schedule(
                                context = appContext,
                                stayId = stayId,
                                checkOutAtMs = checkOutAtMs,
                                serverOffsetMs = container.serverClock.state.value.offsetMs,
                            )
                        }
                    }
                    StayCleanupPolicy.BootAction.NO_STAY -> Unit
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
