package com.magvig.lodgelink.service

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Schedules and cancels a single non-exact Doze-friendly check-out alarm
 * adjusted by the current server clock offset.
 */
object CheckoutAlarmScheduler {

    private const val TAG = "CheckoutAlarm"
    const val ACTION_CHECKOUT_ALARM = "com.magvig.lodgelink.action.CHECKOUT_ALARM"
    const val EXTRA_STAY_ID = "extra_stay_id"
    const val EXTRA_CHECKOUT_MS = "extra_checkout_ms"
    private const val REQUEST_CODE = 4201

    fun schedule(
        context: Context,
        stayId: String,
        checkOutAtMs: Long,
        serverOffsetMs: Long,
    ) {
        if (stayId.isBlank() || checkOutAtMs <= 0L) return
        val appContext = context.applicationContext
        val alarmManager = appContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val triggerAtMs = StayCleanupPolicy.computeAlarmTriggerDeviceTimeMs(
            checkOutAtMs = checkOutAtMs,
            serverOffsetMs = serverOffsetMs,
            deviceNowMs = System.currentTimeMillis(),
        )
        val pendingIntent = buildPendingIntent(
            context = appContext,
            stayId = stayId,
            checkOutAtMs = checkOutAtMs,
            flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ) ?: return
        try {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to schedule check-out alarm: ${e.javaClass.simpleName}")
        }
    }

    fun cancel(context: Context) {
        val appContext = context.applicationContext
        val alarmManager = appContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pendingIntent = buildPendingIntent(
            context = appContext,
            stayId = null,
            checkOutAtMs = 0L,
            flags = PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        ) ?: return
        try {
            alarmManager.cancel(pendingIntent)
            pendingIntent.cancel()
        } catch (_: Exception) {
            // Already cancelled
        }
    }

    private fun buildPendingIntent(
        context: Context,
        stayId: String?,
        checkOutAtMs: Long,
        flags: Int,
    ): PendingIntent? {
        val intent = Intent(context, CheckoutAlarmReceiver::class.java).apply {
            action = ACTION_CHECKOUT_ALARM
            if (!stayId.isNullOrBlank()) putExtra(EXTRA_STAY_ID, stayId)
            if (checkOutAtMs > 0L) putExtra(EXTRA_CHECKOUT_MS, checkOutAtMs)
        }
        return PendingIntent.getBroadcast(context, REQUEST_CODE, intent, flags)
    }
}
