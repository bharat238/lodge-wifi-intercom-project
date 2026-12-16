package com.lodgelink.guest.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.lodgelink.guest.R
import com.lodgelink.guest.model.CallError
import com.lodgelink.guest.model.CallUiState
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.components.BannerTone
import com.lodgelink.guest.ui.components.LodgeBrandHeader
import com.lodgelink.guest.ui.components.LodgeCard
import com.lodgelink.guest.ui.components.LodgeDevFooter
import com.lodgelink.guest.ui.components.LodgeMessageBanner
import com.lodgelink.guest.ui.components.LodgePrimaryButton
import com.lodgelink.guest.ui.components.LodgeScreenLayout
import com.lodgelink.guest.ui.components.LodgeSecondaryButton
import com.lodgelink.guest.ui.components.LodgeStatusBadge
import com.lodgelink.guest.ui.components.LodgeTextAction
import com.lodgelink.guest.ui.components.LodgeTintedIconBox
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme

@Composable
fun CallingScreen(
    callUiState: CallUiState,
    wifiSsid: String,
    onMinimizeCall: () -> Unit,
    onCancelCall: () -> Unit,
    onRetryCall: (Boolean) -> Unit,
    onRequestCallback: () -> Unit,
    onMicPermissionResult: (Boolean) -> Unit,
    onBackHome: () -> Unit,
    onOpenDev: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val isActiveDialing = callUiState is CallUiState.Ringing || callUiState is CallUiState.Connecting

    BackHandler {
        if (isActiveDialing) {
            onMinimizeCall()
        } else {
            onBackHome()
        }
    }

    val micLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        onMicPermissionResult(granted)
    }

    LodgeScreenLayout(modifier = modifier) {
        LodgeBrandHeader(
            subtitle = "Lodge call",
            trailing = if (isActiveDialing) {
                {
                    LodgeTextAction(
                        text = "Minimize",
                        iconResId = R.drawable.ic_lucide_chevron_down,
                        color = LodgeColors.Ink,
                        onClick = onMinimizeCall,
                        testTag = "minimize_calling_button"
                    )
                }
            } else {
                null
            }
        )

        Spacer(modifier = Modifier.height(24.dp))

        when (callUiState) {
            is CallUiState.Ringing, is CallUiState.Connecting -> {
                val statusLabel = if (callUiState is CallUiState.Connecting) "Connecting" else "Ringing"

                Spacer(modifier = Modifier.weight(1f))

                LodgeCard {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        PulsingCallAvatar(
                            iconResId = R.drawable.ic_lucide_phone,
                            tone = BannerTone.INFO,
                            ringColorOverride = LodgeColors.Accent
                        )

                        Text(
                            text = "Reception",
                            style = MaterialTheme.typography.headlineLarge,
                            color = LodgeColors.Ink
                        )

                        LodgeStatusBadge(
                            label = statusLabel,
                            tone = BannerTone.INFO,
                            iconResId = R.drawable.ic_lucide_phone,
                            modifier = Modifier.testTag("calling_status_badge")
                        )

                        Text(
                            text = "Stops automatically after 30 seconds if unanswered. Press Back to minimize and browse your stay.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = LodgeColors.Muted,
                            textAlign = TextAlign.Center
                        )
                    }
                }

                Spacer(modifier = Modifier.weight(1f))
                Spacer(modifier = Modifier.height(24.dp))

                LodgeSecondaryButton(
                    text = "Cancel",
                    iconResId = R.drawable.ic_lucide_phone_off,
                    contentColor = LodgeColors.Danger,
                    borderColor = LodgeColors.Danger.copy(alpha = 0.55f),
                    containerColor = LodgeColors.DangerContainer,
                    onClick = onCancelCall,
                    testTag = "cancel_call_button"
                )
            }

            is CallUiState.Failed -> {
                val error = callUiState.error
                val supportsCallback = error == CallError.Busy || error == CallError.NoAnswer

                Text(
                    text = "Reception",
                    style = MaterialTheme.typography.headlineLarge,
                    color = LodgeColors.Ink
                )

                Spacer(modifier = Modifier.height(12.dp))

                LodgeStatusBadge(
                    label = "Not connected",
                    tone = BannerTone.DANGER,
                    iconResId = R.drawable.ic_lucide_phone_off
                )

                Spacer(modifier = Modifier.height(20.dp))

                LodgeMessageBanner(
                    message = if (error == CallError.Offline) {
                        "Connect to $wifiSsid to call reception"
                    } else {
                        error.message
                    },
                    tone = if (error.requiresAppSettings || error == CallError.Offline) {
                        BannerTone.WARNING
                    } else {
                        BannerTone.DANGER
                    },
                    iconResId = when {
                        error.requiresAppSettings -> R.drawable.ic_lucide_mic_off
                        error == CallError.Offline -> R.drawable.ic_lucide_wifi_off
                        else -> R.drawable.ic_lucide_alert_circle
                    },
                    actionLabel = when {
                        error.requiresAppSettings -> "Open Settings"
                        error == CallError.Offline -> "Wi-Fi Settings"
                        else -> null
                    },
                    onAction = if (error.requiresAppSettings || error == CallError.Offline) {
                        {
                            if (error.requiresAppSettings) {
                                val intent = Intent(
                                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                    Uri.fromParts("package", context.packageName, null)
                                )
                                context.startActivity(intent)
                            } else {
                                val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    Intent(Settings.Panel.ACTION_WIFI)
                                } else {
                                    Intent(Settings.ACTION_WIFI_SETTINGS)
                                }
                                runCatching { context.startActivity(intent) }.onFailure {
                                    context.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS))
                                }
                            }
                        }
                    } else {
                        null
                    },
                    secondaryActionLabel = if (error.requiresAppSettings || error == CallError.Offline) "Back" else null,
                    onSecondaryAction = if (error.requiresAppSettings || error == CallError.Offline) onBackHome else null
                )

                Spacer(modifier = Modifier.weight(1f))
                Spacer(modifier = Modifier.height(24.dp))

                if (supportsCallback) {
                    LodgePrimaryButton(
                        text = "Request Callback",
                        iconResId = R.drawable.ic_lucide_phone_incoming,
                        onClick = onRequestCallback,
                        testTag = "request_callback_button"
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    LodgeSecondaryButton(
                        text = "Try again",
                        iconResId = R.drawable.ic_lucide_refresh_cw,
                        onClick = {
                            val hasAudio = ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.RECORD_AUDIO
                            ) == PackageManager.PERMISSION_GRANTED
                            if (hasAudio) onRetryCall(true) else micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        },
                        testTag = "call_retry_button"
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    LodgeTextAction(
                        text = "Back to stay",
                        onClick = onBackHome,
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                        testTag = "call_error_back_button"
                    )
                } else {
                    LodgePrimaryButton(
                        text = "Try again",
                        iconResId = R.drawable.ic_lucide_refresh_cw,
                        onClick = {
                            val hasAudio = ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.RECORD_AUDIO
                            ) == PackageManager.PERMISSION_GRANTED
                            if (hasAudio) onRetryCall(true) else micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        },
                        testTag = "call_retry_button"
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    LodgeSecondaryButton(
                        text = "Back",
                        onClick = onBackHome,
                        testTag = "call_error_back_button"
                    )
                }
            }

            else -> {
                Spacer(modifier = Modifier.weight(1f))
                LodgePrimaryButton(
                    text = "Back",
                    onClick = onBackHome,
                    testTag = "calling_fallback_back_button"
                )
            }
        }

        LodgeDevFooter(onOpenDev = onOpenDev)
        Spacer(modifier = Modifier.height(4.dp))
    }
}

@Composable
fun PulsingCallAvatar(
    iconResId: Int,
    tone: BannerTone,
    modifier: Modifier = Modifier,
    ringColorOverride: Color? = null
) {
    val transition = rememberInfiniteTransition(label = "call_pulse")
    val phase1 by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2_000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "pulse_ring_1"
    )
    val phase2 by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2_000, delayMillis = 700, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "pulse_ring_2"
    )

    val ringColor = ringColorOverride ?: when (tone) {
        BannerTone.INFO -> LodgeColors.Accent
        BannerTone.SUCCESS -> LodgeColors.Success
        BannerTone.WARNING -> LodgeColors.Warning
        BannerTone.DANGER -> LodgeColors.Danger
    }

    Box(
        modifier = modifier.size(116.dp),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.size(116.dp)) {
            val baseRadius = 32.dp.toPx()
            val maxExtra = 24.dp.toPx()
            drawCircle(
                color = ringColor.copy(alpha = (1f - phase1) * 0.28f),
                radius = baseRadius + phase1 * maxExtra,
                style = Stroke(width = 1.5.dp.toPx())
            )
            drawCircle(
                color = ringColor.copy(alpha = (1f - phase2) * 0.28f),
                radius = baseRadius + phase2 * maxExtra,
                style = Stroke(width = 1.5.dp.toPx())
            )
        }

        LodgeTintedIconBox(
            iconResId = iconResId,
            tone = tone,
            boxSize = 64.dp,
            iconSize = 26.dp
        )
    }
}

@Preview(showBackground = true, name = "Calling Light")
@Composable
private fun CallingLightPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.LIGHT) {
        CallingScreen(
            callUiState = CallUiState.Ringing,
            wifiSsid = "LodgeLink-Guest",
            onMinimizeCall = {},
            onCancelCall = {},
            onRetryCall = {},
            onRequestCallback = {},
            onMicPermissionResult = {},
            onBackHome = {}
        )
    }
}

@Preview(showBackground = true, name = "Calling Busy Dark")
@Composable
private fun CallingBusyDarkPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.DARK) {
        CallingScreen(
            callUiState = CallUiState.Failed(CallError.Busy),
            wifiSsid = "LodgeLink-Guest",
            onMinimizeCall = {},
            onCancelCall = {},
            onRetryCall = {},
            onRequestCallback = {},
            onMicPermissionResult = {},
            onBackHome = {}
        )
    }
}
