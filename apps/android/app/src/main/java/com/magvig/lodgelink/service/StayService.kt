package com.magvig.lodgelink.service

import android.Manifest
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.content.ContextCompat
import com.magvig.lodgelink.LodgeLinkApp
import com.magvig.lodgelink.core.CallDoc
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.min

/**
 * Foreground service active only while the guest's stay is ACTIVE.
 * - Keeps the incoming reception call listener alive in background.
 * - Elevates to microphone FGS type during an active voice call when permission is granted.
 * - Schedules exact check-out disconnect using ServerClock (re-checking on each wake).
 */
class StayService : Service() {

    companion object {
        private const val TAG = "StayService"
        private const val ACTION_START = "com.magvig.lodgelink.service.START"
        private const val ACTION_STOP = "com.magvig.lodgelink.service.STOP"
        private const val ACTION_SET_CALL_MODE = "com.magvig.lodgelink.service.SET_CALL_MODE"

        private const val EXTRA_STAY_ID = "extra_stay_id"
        private const val EXTRA_CHECKOUT_MS = "extra_checkout_ms"
        private const val EXTRA_IN_CALL = "extra_in_call"

        fun start(context: Context, stayId: String, checkOutAtMs: Long) {
            val intent = Intent(context, StayService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_STAY_ID, stayId)
                putExtra(EXTRA_CHECKOUT_MS, checkOutAtMs)
            }
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (e: Exception) {
                Log.w(TAG, "Could not start StayService: ${e.javaClass.simpleName}")
            }
        }

        fun setCallMode(context: Context, inCall: Boolean) {
            val intent = Intent(context, StayService::class.java).apply {
                action = ACTION_SET_CALL_MODE
                putExtra(EXTRA_IN_CALL, inCall)
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                // Service may not be running
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, StayService::class.java).apply {
                action = ACTION_STOP
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                try {
                    context.stopService(Intent(context, StayService::class.java))
                } catch (_: Exception) {
                    // Already stopped
                }
            }
        }
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var incomingJob: Job? = null
    private var stayJob: Job? = null
    private var checkoutJob: Job? = null
    private var activeStayId: String? = null
    private var checkOutAtMs: Long = 0L
    private var currentRingingCallId: String? = null
    private var cleaningUp = false

    override fun onCreate() {
        super.onCreate()
        NotificationHelper.createChannels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopStayWork()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_SET_CALL_MODE -> {
                val inCall = intent.getBooleanExtra(EXTRA_IN_CALL, false)
                promoteForeground(includeMicrophone = inCall)
                return START_STICKY
            }
            ACTION_START -> {
                val stayId = intent.getStringExtra(EXTRA_STAY_ID)
                val checkOut = intent.getLongExtra(EXTRA_CHECKOUT_MS, 0L)
                if (stayId.isNullOrBlank() || checkOut <= 0L) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                promoteForeground(includeMicrophone = false)
                cleaningUp = false
                if (activeStayId != stayId) {
                    activeStayId = stayId
                    startIncomingListener(stayId)
                    startStayListener(stayId)
                }
                if (checkOutAtMs != checkOut) {
                    checkOutAtMs = checkOut
                    val container = (application as LodgeLinkApp).container
                    CheckoutAlarmScheduler.schedule(
                        context = this,
                        stayId = stayId,
                        checkOutAtMs = checkOut,
                        serverOffsetMs = container.serverClock.state.value.offsetMs,
                    )
                    serviceScope.launch {
                        container.stayStore.updateCheckOutAtMs(checkOut)
                    }
                    scheduleCheckoutTimer()
                }
                return START_STICKY
            }
            else -> return START_NOT_STICKY
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        stopStayWork()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun promoteForeground(includeMicrophone: Boolean) {
        val notification = NotificationHelper.buildStayNotification(this)
        val hasMicPermission = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val type = if (includeMicrophone && hasMicPermission) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                } else {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                }
                startForeground(NotificationHelper.NOTIF_ID_STAY, notification, type)
            } else {
                startForeground(NotificationHelper.NOTIF_ID_STAY, notification)
            }
        } catch (e: Exception) {
            Log.w(TAG, "startForeground failed: ${e.javaClass.simpleName}")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
                includeMicrophone &&
                hasMicPermission
            ) {
                try {
                    startForeground(
                        NotificationHelper.NOTIF_ID_STAY,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                    )
                } catch (fallbackEx: Exception) {
                    Log.w(TAG, "startForeground fallback failed: ${fallbackEx.javaClass.simpleName}")
                }
            }
        }
    }

    private fun startIncomingListener(stayId: String) {
        incomingJob?.cancel()
        val container = (application as LodgeLinkApp).container
        incomingJob = serviceScope.launch {
            container.repository.observeIncomingCalls(stayId).collect { calls ->
                handleIncomingCalls(calls)
            }
        }
    }

    private fun startStayListener(stayId: String) {
        stayJob?.cancel()
        val container = (application as LodgeLinkApp).container
        stayJob = serviceScope.launch {
            container.repository.observeStay(stayId).collect { event ->
                val action = StayCleanupPolicy.decideOnStayEvent(
                    event = event,
                    serverNowMs = container.serverClock.nowMs(),
                    currentCheckOutAtMs = checkOutAtMs,
                )
                when (action) {
                    StayCleanupPolicy.StayUpdateAction.CLEANUP -> {
                        triggerSharedCleanup()
                    }
                    StayCleanupPolicy.StayUpdateAction.RESCHEDULE -> {
                        val updated = (event as com.magvig.lodgelink.data.StayObserveEvent.Loaded).stay
                        checkOutAtMs = updated.checkOutAtMs
                        container.stayStore.updateCheckOutAtMs(checkOutAtMs)
                        CheckoutAlarmScheduler.schedule(
                            context = this@StayService,
                            stayId = stayId,
                            checkOutAtMs = checkOutAtMs,
                            serverOffsetMs = container.serverClock.state.value.offsetMs,
                        )
                        scheduleCheckoutTimer()
                    }
                    StayCleanupPolicy.StayUpdateAction.CONTINUE -> Unit
                }
            }
        }
    }

    private fun handleIncomingCalls(calls: List<CallDoc>) {
        val container = (application as LodgeLinkApp).container
        val first = calls.firstOrNull()
        if (first == null) {
            if (currentRingingCallId != null) {
                currentRingingCallId = null
                NotificationHelper.cancelCallNotification(this)
            }
            return
        }

        // Only one call at a time; ignore additional ringing calls when busy.
        if (container.callEngine.isBusy && container.callEngine.state.value.callId != first.id) {
            return
        }

        if (currentRingingCallId != first.id) {
            currentRingingCallId = first.id
            val shown = container.callEngine.onIncomingRingingCall(first)
            if (shown) {
                val notif = NotificationHelper.buildIncomingCallNotification(
                    context = this,
                    callId = first.id,
                    hotelName = first.hotelName,
                )
                val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                try {
                    manager.notify(NotificationHelper.NOTIF_ID_CALL, notif)
                } catch (_: SecurityException) {
                    // POST_NOTIFICATIONS denied; UI screen still shows if app is open
                }
            }
        }
    }

    private fun scheduleCheckoutTimer() {
        checkoutJob?.cancel()
        val container = (application as LodgeLinkApp).container
        checkoutJob = serviceScope.launch {
            while (true) {
                val remaining = checkOutAtMs - container.serverClock.nowMs()
                if (remaining <= 0L) {
                    triggerSharedCleanup()
                    return@launch
                }
                // Sleep in chunks so device wake / server offset changes are always respected.
                delay(min(remaining, 30_000L))
            }
        }
    }

    private fun triggerSharedCleanup() {
        if (cleaningUp) return
        cleaningUp = true
        val container = (application as LodgeLinkApp).container
        stopStayWork()
        container.appScope.launch {
            StayCleanupManager.cleanupStay(this@StayService, container)
        }
    }

    private fun stopStayWork() {
        incomingJob?.cancel()
        incomingJob = null
        stayJob?.cancel()
        stayJob = null
        checkoutJob?.cancel()
        checkoutJob = null
        currentRingingCallId = null
        NotificationHelper.cancelCallNotification(this)
    }
}
