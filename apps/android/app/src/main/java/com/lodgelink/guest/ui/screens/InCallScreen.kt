package com.lodgelink.guest.ui.screens

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.lodgelink.guest.R
import com.lodgelink.guest.model.CallUiState
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.components.BannerTone
import com.lodgelink.guest.ui.components.LodgeBrandHeader
import com.lodgelink.guest.ui.components.LodgeCard
import com.lodgelink.guest.ui.components.LodgeDevFooter
import com.lodgelink.guest.ui.components.LodgePrimaryButton
import com.lodgelink.guest.ui.components.LodgeScreenLayout
import com.lodgelink.guest.ui.components.LodgeStatusBadge
import com.lodgelink.guest.ui.components.LodgeTextAction
import com.lodgelink.guest.ui.components.LodgeTintedIconBox
import com.lodgelink.guest.ui.components.LucideIcon
import com.lodgelink.guest.ui.components.StayDateTimeFormatter
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme
import com.lodgelink.guest.ui.theme.LodgeMonoFamily

@Composable
fun InCallScreen(
    callUiState: CallUiState,
    onMinimizeCall: () -> Unit,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit,
    onEndCall: () -> Unit,
    onOpenDev: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val haptic = LocalHapticFeedback.current

    BackHandler {
        onMinimizeCall()
    }

    val elapsedSeconds = when (callUiState) {
        is CallUiState.Connected -> callUiState.elapsedSeconds
        is CallUiState.Reconnecting -> callUiState.elapsedSeconds
        else -> 0
    }
    val isMuted = when (callUiState) {
        is CallUiState.Connected -> callUiState.isMuted
        is CallUiState.Reconnecting -> callUiState.isMuted
        else -> false
    }
    val isSpeakerOn = when (callUiState) {
        is CallUiState.Connected -> callUiState.isSpeakerOn
        is CallUiState.Reconnecting -> callUiState.isSpeakerOn
        else -> false
    }
    val isReconnecting = callUiState is CallUiState.Reconnecting
    val formattedTimer = StayDateTimeFormatter.formatCallDuration(elapsedSeconds)

    LodgeScreenLayout(modifier = modifier) {
        LodgeBrandHeader(
            subtitle = "Lodge call",
            trailing = {
                LodgeTextAction(
                    text = "Minimize",
                    iconResId = R.drawable.ic_lucide_chevron_down,
                    color = LodgeColors.Ink,
                    onClick = onMinimizeCall,
                    testTag = "minimize_in_call_button"
                )
            }
        )

        Spacer(modifier = Modifier.weight(1f))

        LodgeCard {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                if (isReconnecting) {
                    PulsingCallAvatar(
                        iconResId = R.drawable.ic_lucide_refresh_cw,
                        tone = BannerTone.WARNING
                    )
                } else {
                    LodgeTintedIconBox(
                        iconResId = R.drawable.ic_lucide_phone,
                        tone = BannerTone.SUCCESS,
                        boxSize = 64.dp,
                        iconSize = 26.dp
                    )
                }

                Text(
                    text = "Reception",
                    style = MaterialTheme.typography.headlineLarge,
                    color = LodgeColors.Ink
                )

                if (isReconnecting) {
                    LodgeStatusBadge(
                        label = "Reconnecting",
                        tone = BannerTone.WARNING,
                        iconResId = R.drawable.ic_lucide_refresh_cw,
                        modifier = Modifier.testTag("in_call_reconnecting_badge")
                    )
                } else {
                    LodgeStatusBadge(
                        label = "Connected $formattedTimer",
                        tone = BannerTone.SUCCESS,
                        iconResId = R.drawable.ic_lucide_phone,
                        modifier = Modifier.testTag("in_call_connected_badge")
                    )
                }

                Text(
                    text = if (isReconnecting) "Reconnecting" else "Connected $formattedTimer",
                    style = TextStyle(
                        fontFamily = LodgeMonoFamily,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 28.sp,
                        fontFeatureSettings = "tnum",
                        color = if (isReconnecting) LodgeColors.Warning else LodgeColors.Ink,
                        textAlign = TextAlign.Center
                    ),
                    modifier = Modifier.testTag("in_call_timer")
                )

                if (!isReconnecting) {
                    AnimatedCallWaveform(isMuted = isMuted)
                }

                Text(
                    text = if (isReconnecting) {
                        "Checking lodge Wi-Fi connection..."
                    } else {
                        "Minimize to view your room pass or Wi-Fi token during the call."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = LodgeColors.Muted,
                    textAlign = TextAlign.Center
                )

                Spacer(modifier = Modifier.height(4.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    CallToggleButton(
                        title = "Mute",
                        isOn = isMuted,
                        iconResId = if (isMuted) R.drawable.ic_lucide_mic_off else R.drawable.ic_lucide_mic,
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onToggleMute()
                        },
                        modifier = Modifier.weight(1f),
                        testTag = "mute_toggle_button"
                    )

                    CallToggleButton(
                        title = "Speaker",
                        isOn = isSpeakerOn,
                        iconResId = if (isSpeakerOn) R.drawable.ic_lucide_volume_2 else R.drawable.ic_lucide_volume_x,
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onToggleSpeaker()
                        },
                        modifier = Modifier.weight(1f),
                        testTag = "speaker_toggle_button"
                    )
                }
            }
        }

        Spacer(modifier = Modifier.weight(1f))
        Spacer(modifier = Modifier.height(24.dp))

        LodgePrimaryButton(
            text = "End call",
            containerColor = LodgeColors.Danger,
            contentColor = LodgeColors.OnDanger,
            iconResId = R.drawable.ic_lucide_phone_off,
            onClick = onEndCall,
            testTag = "end_call_button"
        )

        LodgeDevFooter(onOpenDev = onOpenDev)
        Spacer(modifier = Modifier.height(4.dp))
    }
}

@Composable
private fun AnimatedCallWaveform(isMuted: Boolean) {
    val transition = rememberInfiniteTransition(label = "audio_bars")
    val barHeights = listOf(0, 140, 280, 180, 90).mapIndexed { index, delayMs ->
        val animated by transition.animateFloat(
            initialValue = 0.25f,
            targetValue = if (isMuted) 0.25f else 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(
                    durationMillis = 560 + index * 60,
                    delayMillis = delayMs,
                    easing = FastOutSlowInEasing
                ),
                repeatMode = RepeatMode.Reverse
            ),
            label = "bar_$index"
        )
        animated
    }

    Row(
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .height(24.dp)
            .testTag("in_call_waveform")
    ) {
        barHeights.forEach { fraction ->
            Box(
                modifier = Modifier
                    .width(4.dp)
                    .height((22.dp * fraction).coerceAtLeast(5.dp))
                    .clip(RoundedCornerShape(2.dp))
                    .background(if (isMuted) LodgeColors.Muted else LodgeColors.Accent)
            )
        }
    }
}

@Composable
private fun CallToggleButton(
    title: String,
    isOn: Boolean,
    @DrawableRes iconResId: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    testTag: String
) {
    val stateWord = if (isOn) "On" else "Off"
    val borderColor = if (isOn) LodgeColors.Primary else LodgeColors.Border
    val containerColor = if (isOn) LodgeColors.Primary else LodgeColors.SurfaceVariant
    val contentColor = if (isOn) LodgeColors.OnPrimary else LodgeColors.Ink

    OutlinedButton(
        onClick = onClick,
        modifier = modifier
            .heightIn(min = 68.dp)
            .testTag(testTag)
            .semantics {
                contentDescription = "$title $stateWord"
            },
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, borderColor),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 14.dp),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = containerColor,
            contentColor = contentColor
        )
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            LucideIcon(
                resId = iconResId,
                contentDescription = null,
                tint = contentColor
            )
            Text(
                text = "$title: $stateWord",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
                color = contentColor
            )
        }
    }
}

@Preview(showBackground = true, name = "InCall Light")
@Composable
private fun InCallLightPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.LIGHT) {
        InCallScreen(
            callUiState = CallUiState.Connected(elapsedSeconds = 42, isMuted = false, isSpeakerOn = true),
            onMinimizeCall = {},
            onToggleMute = {},
            onToggleSpeaker = {},
            onEndCall = {}
        )
    }
}

@Preview(showBackground = true, name = "InCall Reconnecting Dark")
@Composable
private fun InCallReconnectingDarkPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.DARK) {
        InCallScreen(
            callUiState = CallUiState.Reconnecting(elapsedSeconds = 42, isMuted = true, isSpeakerOn = false),
            onMinimizeCall = {},
            onToggleMute = {},
            onToggleSpeaker = {},
            onEndCall = {}
        )
    }
}
