package com.magvig.lodgelink.service

import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.Stay
import com.magvig.lodgelink.core.StayPhase
import com.magvig.lodgelink.data.StayObserveEvent
import kotlin.math.max

/**
 * Pure decision helpers for background/startup/boot stay cleanup and alarm timing.
 */
object StayCleanupPolicy {

    enum class StayUpdateAction {
        CONTINUE,
        RESCHEDULE,
        CLEANUP,
    }

    enum class StartupAction {
        CLEANUP,
        KEEP_WAITING,
    }

    enum class BootAction {
        NO_STAY,
        CLEANUP_EXPIRED,
        RESCHEDULE,
    }

    fun isStayEnded(stay: Stay, serverNowMs: Long): Boolean {
        return Contract.stayPhase(
            serverNowMs = serverNowMs,
            checkInAtMs = stay.checkInAtMs,
            checkOutAtMs = stay.checkOutAtMs,
            status = stay.status,
        ) == StayPhase.ENDED
    }

    fun decideOnStayEvent(
        event: StayObserveEvent,
        serverNowMs: Long,
        currentCheckOutAtMs: Long,
    ): StayUpdateAction {
        return when (event) {
            StayObserveEvent.PermissionDenied,
            StayObserveEvent.NotFound,
            -> StayUpdateAction.CLEANUP

            is StayObserveEvent.Loaded -> {
                if (isStayEnded(event.stay, serverNowMs)) {
                    StayUpdateAction.CLEANUP
                } else if (event.stay.checkOutAtMs > 0L && event.stay.checkOutAtMs != currentCheckOutAtMs) {
                    StayUpdateAction.RESCHEDULE
                } else {
                    StayUpdateAction.CONTINUE
                }
            }

            is StayObserveEvent.Error -> StayUpdateAction.CONTINUE
        }
    }

    fun decideOnStartupFetchFailure(
        isPermissionDenied: Boolean,
        isStayNotFound: Boolean,
        isNetworkError: Boolean,
    ): StartupAction {
        return when {
            isNetworkError -> StartupAction.KEEP_WAITING
            isPermissionDenied || isStayNotFound -> StartupAction.CLEANUP
            else -> StartupAction.KEEP_WAITING
        }
    }

    fun decideOnBootOrReplace(
        savedStayId: String?,
        savedCheckOutAtMs: Long,
        serverNowMs: Long,
    ): BootAction {
        return when {
            savedStayId.isNullOrBlank() || savedCheckOutAtMs <= 0L -> BootAction.NO_STAY
            serverNowMs >= savedCheckOutAtMs -> BootAction.CLEANUP_EXPIRED
            else -> BootAction.RESCHEDULE
        }
    }

    fun computeAlarmTriggerDeviceTimeMs(
        checkOutAtMs: Long,
        serverOffsetMs: Long,
        deviceNowMs: Long,
    ): Long {
        val targetDeviceMs = checkOutAtMs - serverOffsetMs
        return max(deviceNowMs, targetDeviceMs)
    }
}
