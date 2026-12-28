package com.magvig.lodgelink.service

import android.content.Context
import com.magvig.lodgelink.di.AppContainer
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext

/**
 * Single shared cleanup function used by every stay-end path:
 * ViewModel endStay/bootstrap/reclaim, StayService, CheckoutAlarmReceiver, and BootRescheduleReceiver.
 */
object StayCleanupManager {

    suspend fun cleanupStay(context: Context, container: AppContainer) {
        val appContext = context.applicationContext
        withContext(NonCancellable) {
            // 1. Remove WiFi suggestions and specifier BEFORE clearing saved storage.
            container.wifiConnector.removeAllSuggestions()
            // 2. Stop any active call and dismiss incoming call notification.
            container.callEngine.forceStopForStayEnd()
            NotificationHelper.cancelCallNotification(appContext)
            // 3. Stop foreground service and cancel check-out alarm.
            StayService.stop(appContext)
            CheckoutAlarmScheduler.cancel(appContext)
            // 4. Clear encrypted saved stay (including checkOutAtMs and WiFi-added flag).
            container.stayStore.clear()
        }
    }
}
