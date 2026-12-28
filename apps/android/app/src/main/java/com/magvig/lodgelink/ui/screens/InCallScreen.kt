package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.automirrored.outlined.VolumeOff
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.magvig.lodgelink.call.CallEndReason
import com.magvig.lodgelink.call.CallState
import com.magvig.lodgelink.call.CallUiPhase
import com.magvig.lodgelink.ui.components.LodgeBadgeTone
import com.magvig.lodgelink.ui.components.LodgeBrandHeader
import com.magvig.lodgelink.ui.components.LodgeCard
import com.magvig.lodgelink.ui.components.LodgePrimaryButton
import com.magvig.lodgelink.ui.components.LodgeStatusBadge
import com.magvig.lodgelink.ui.components.LodgeTintedIcon
import com.magvig.lodgelink.ui.components.rememberToneColors
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeTheme
import java.util.Locale

@Composable
fun InCallScreen(
    callState: CallState,
    durationSec: Long,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit,
    onEndCall: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val displayHotel = callState.hotelName.ifBlank { stringResource(R.string.default_hotel_name) }

    val statusText = when (callState.phase) {
        CallUiPhase.OUTGOING_RINGING -> if (callState.isLineBusy) {
            stringResource(R.string.in_call_line_busy)
        } else {
            stringResource(R.string.in_call_calling, displayHotel)
        }
        CallUiPhase.CONNECTING -> stringResource(R.string.in_call_connecting)
        CallUiPhase.CONNECTED -> stringResource(R.string.in_call_connected, displayHotel)
        CallUiPhase.ENDED -> when (callState.endReason) {
            CallEndReason.MISSED -> stringResource(R.string.in_call_missed)
            CallEndReason.BUSY_TIMEOUT -> stringResource(R.string.in_call_busy_timeout)
            CallEndReason.DECLINED -> stringResource(R.string.in_call_declined)
            CallEndReason.MIC_UNAVAILABLE -> stringResource(R.string.in_call_mic_busy)
            CallEndReason.CONNECTION_FAILED -> stringResource(R.string.in_call_error)
            else -> stringResource(R.string.in_call_ended)
        }
        else -> stringResource(R.string.in_call_connected, displayHotel)
    }

    val statusTone = when (callState.phase) {
        CallUiPhase.CONNECTED -> LodgeBadgeTone.SUCCESS
        CallUiPhase.OUTGOING_RINGING -> if (callState.isLineBusy) {
            LodgeBadgeTone.WARNING
        } else {
            LodgeBadgeTone.ACCENT
        }
        CallUiPhase.CONNECTING -> LodgeBadgeTone.ACCENT
        CallUiPhase.ENDED -> when (callState.endReason) {
            CallEndReason.CONNECTION_FAILED, CallEndReason.MIC_UNAVAILABLE -> LodgeBadgeTone.DANGER
            CallEndReason.MISSED, CallEndReason.BUSY_TIMEOUT, CallEndReason.DECLINED -> LodgeBadgeTone.WARNING
            else -> LodgeBadgeTone.NEUTRAL
        }
        else -> LodgeBadgeTone.NEUTRAL
    }

    val showMultilineStatus = (callState.phase == CallUiPhase.OUTGOING_RINGING && callState.isLineBusy) ||
        (callState.phase == CallUiPhase.ENDED && callState.endReason == CallEndReason.BUSY_TIMEOUT)

    val timerText = String.format(Locale.US, "%02d:%02d", durationSec / 60L, durationSec % 60L)

    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("in_call_screen"),
    ) { sidePadding ->
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = LodgeDimens.contentMaxWidth)
                    .fillMaxWidth()
                    .padding(horizontal = sidePadding, vertical = LodgeDimens.sectionGap),
                verticalArrangement = Arrangement.spacedBy(LodgeDimens.sectionGap),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                LodgeBrandHeader(subtitle = displayHotel)

                LodgeCard(
                    borderColor = if (callState.phase == CallUiPhase.CONNECTED) {
                        LodgeTheme.colors.accent
                    } else {
                        LodgeTheme.colors.border
                    },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(LodgeDimens.verticalGap),
                ) {
                    LodgeTintedIcon(
                        icon = Icons.Outlined.Phone,
                        contentDescription = stringResource(R.string.cd_phone_icon),
                        tone = if (callState.phase == CallUiPhase.CONNECTED ||
                            callState.phase == CallUiPhase.OUTGOING_RINGING ||
                            callState.phase == CallUiPhase.CONNECTING
                        ) {
                            LodgeBadgeTone.ACCENT
                        } else {
                            LodgeBadgeTone.NEUTRAL
                        },
                    )

                    Text(
                        text = displayHotel,
                        style = MaterialTheme.typography.headlineLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                    )

                    if (showMultilineStatus) {
                        val (bg, fg, border) = rememberToneColors(statusTone)
                        Surface(
                            color = bg,
                            shape = RoundedCornerShape(LodgeDimens.inputRadius),
                            border = BorderStroke(1.dp, border),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = statusText,
                                style = MaterialTheme.typography.bodyMedium,
                                color = fg,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            )
                        }
                    } else {
                        LodgeStatusBadge(
                            text = statusText,
                            tone = statusTone,
                        )
                    }

                    if (callState.phase == CallUiPhase.CONNECTED) {
                        Text(
                            text = timerText,
                            style = MaterialTheme.typography.headlineLarge.copy(
                                fontFeatureSettings = "tnum",
                            ),
                            color = MaterialTheme.colorScheme.onSurface,
                            textAlign = TextAlign.Center,
                        )
                    }

                    if (callState.phase != CallUiPhase.ENDED) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            CallControlTile(
                                icon = if (callState.isMuted) Icons.Filled.MicOff else Icons.Filled.Mic,
                                label = stringResource(
                                    if (callState.isMuted) R.string.in_call_unmute else R.string.in_call_mute,
                                ),
                                contentDescription = stringResource(R.string.cd_mute_toggle),
                                selected = callState.isMuted,
                                onClick = onToggleMute,
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("call_mute_button"),
                            )

                            CallControlTile(
                                icon = if (callState.isSpeakerOn) {
                                    Icons.AutoMirrored.Filled.VolumeUp
                                } else {
                                    Icons.AutoMirrored.Outlined.VolumeOff
                                },
                                label = stringResource(
                                    if (callState.isSpeakerOn) R.string.in_call_earpiece else R.string.in_call_speaker,
                                ),
                                contentDescription = stringResource(R.string.cd_speaker_toggle),
                                selected = callState.isSpeakerOn,
                                onClick = onToggleSpeaker,
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("call_speaker_button"),
                            )
                        }

                        LodgePrimaryButton(
                            text = stringResource(R.string.in_call_end),
                            onClick = onEndCall,
                            leadingIcon = Icons.Filled.CallEnd,
                            leadingIconContentDescription = stringResource(R.string.cd_end_call),
                            containerColor = LodgeTheme.colors.danger,
                            contentColor = LodgeTheme.colors.onDanger,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("call_end_button"),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CallControlTile(
    icon: ImageVector,
    label: String,
    contentDescription: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(LodgeDimens.tileRadius),
        color = if (selected) {
            MaterialTheme.colorScheme.primary
        } else {
            MaterialTheme.colorScheme.surfaceVariant
        },
        contentColor = if (selected) {
            MaterialTheme.colorScheme.onPrimary
        } else {
            MaterialTheme.colorScheme.onSurface
        },
        border = BorderStroke(
            width = 1.dp,
            color = if (selected) {
                MaterialTheme.colorScheme.primary
            } else {
                LodgeTheme.colors.border
            },
        ),
        modifier = modifier.heightIn(min = LodgeDimens.tileMinHeight),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = contentDescription,
                modifier = Modifier.size(22.dp),
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
