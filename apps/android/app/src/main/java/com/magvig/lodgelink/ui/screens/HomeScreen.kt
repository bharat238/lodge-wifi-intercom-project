package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material.icons.outlined.DryCleaning
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.WaterDrop
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.core.RequestType
import com.magvig.lodgelink.ui.components.LodgeBadgeTone
import com.magvig.lodgelink.ui.components.LodgeBrandHeader
import com.magvig.lodgelink.ui.components.LodgeCard
import com.magvig.lodgelink.ui.components.LodgeEyebrow
import com.magvig.lodgelink.ui.components.LodgePrimaryButton
import com.magvig.lodgelink.ui.components.LodgeSecondaryButton
import com.magvig.lodgelink.ui.components.LodgeStatusBadge
import com.magvig.lodgelink.ui.components.LodgeTintedIcon
import com.magvig.lodgelink.ui.components.OfflineStrip
import com.magvig.lodgelink.ui.components.lodgeTextFieldColors
import com.magvig.lodgelink.ui.components.rememberToneColors
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeTheme
import com.magvig.lodgelink.ui.viewmodel.LodgeUiState
import com.magvig.lodgelink.ui.viewmodel.RequestFeedback
import com.magvig.lodgelink.ui.viewmodel.WifiUiStatus
import com.magvig.lodgelink.wifi.WifiSuggestionOutcome
import java.text.DateFormat
import java.util.Date

@Composable
fun HomeScreen(
    state: LodgeUiState,
    hasLocationPermission: Boolean,
    onApproveWifi: () -> Unit,
    onDismissWifiPrePermission: () -> Unit,
    onRetryWifi: () -> Unit,
    onConnectWifiNow: () -> Unit,
    onRequestLocationPermission: () -> Unit,
    onSendRequest: (RequestType, String?) -> Unit,
    onCallReception: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var showOtherDialog by remember { mutableStateOf(false) }
    var otherNote by remember { mutableStateOf("") }

    val hotelTitle = state.hotelName.ifBlank { stringResource(R.string.default_hotel_name) }
    val checkOutText = remember(state.stay?.checkOutAtMs) {
        val ms = state.stay?.checkOutAtMs ?: 0L
        if (ms > 0L) {
            DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(ms))
        } else {
            "—"
        }
    }
    val roomText = state.stay?.roomNumber?.takeIf { it.isNotBlank() }
        ?.let { stringResource(R.string.room_label_format, it) }
        ?: stringResource(R.string.room_unassigned)

    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("home_screen"),
    ) { sidePadding ->
        Column(modifier = Modifier.fillMaxSize()) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                contentAlignment = Alignment.TopCenter,
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = LodgeDimens.contentMaxWidth)
                        .fillMaxWidth()
                        .padding(
                            start = sidePadding,
                            end = sidePadding,
                            top = LodgeDimens.sectionGap,
                            bottom = 16.dp,
                        ),
                    verticalArrangement = Arrangement.spacedBy(LodgeDimens.verticalGap),
                ) {
                    LodgeBrandHeader(subtitle = hotelTitle)

                    Spacer(modifier = Modifier.height(4.dp))

                    // Stay header: room and time remaining
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        LodgeEyebrow(text = hotelTitle)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = roomText,
                                style = MaterialTheme.typography.headlineLarge,
                                color = MaterialTheme.colorScheme.onBackground,
                            )
                            LodgeStatusBadge(
                                text = stringResource(
                                    R.string.home_time_left,
                                    Contract.formatCountdown(state.countdownMs),
                                ),
                                tone = LodgeBadgeTone.NEUTRAL,
                                leadingIcon = Icons.Outlined.Schedule,
                            )
                        }
                        Text(
                            text = stringResource(R.string.home_stay_ends, checkOutText),
                            style = MaterialTheme.typography.bodyMedium,
                            color = LodgeTheme.colors.muted,
                        )
                        if (!state.clockState.verified) {
                            LodgeStatusBadge(
                                text = stringResource(R.string.clock_not_verified),
                                tone = LodgeBadgeTone.WARNING,
                                leadingIcon = Icons.Outlined.Schedule,
                                leadingIconContentDescription = stringResource(R.string.cd_clock_warning),
                            )
                        }
                    }

                    if (!state.network.isOnline) {
                        OfflineStrip()
                    }

                    Spacer(modifier = Modifier.height(4.dp))

                    // WiFi status card (most prominent)
                    WifiSectionCard(
                        state = state,
                        hasLocationPermission = hasLocationPermission,
                        onApproveWifi = onApproveWifi,
                        onDismissWifiPrePermission = onDismissWifiPrePermission,
                        onRetryWifi = onRetryWifi,
                        onConnectWifiNow = onConnectWifiNow,
                        onRequestLocationPermission = onRequestLocationPermission,
                    )

                    // Reception intercom call card
                    CallSectionCard(
                        isOnline = state.network.isOnline,
                        onCallReception = onCallReception,
                    )
                }
            }

            // Pinned bottom request bar (inside Scaffold safeDrawing insets)
            RequestBottomBar(
                state = state,
                sidePadding = sidePadding,
                onQuickRequest = { type -> onSendRequest(type, null) },
                onOpenOther = { showOtherDialog = true },
            )
        }
    }

    if (showOtherDialog) {
        AlertDialog(
            onDismissRequest = { showOtherDialog = false },
            containerColor = MaterialTheme.colorScheme.surface,
            titleContentColor = MaterialTheme.colorScheme.onSurface,
            textContentColor = LodgeTheme.colors.muted,
            shape = RoundedCornerShape(LodgeDimens.cardRadius),
            tonalElevation = 0.dp,
            title = { Text(stringResource(R.string.requests_other_dialog_title)) },
            text = {
                OutlinedTextField(
                    value = otherNote,
                    onValueChange = { if (it.length <= Contract.MAX_REQUEST_NOTE_LENGTH) otherNote = it },
                    label = { Text(stringResource(R.string.requests_other_dialog_label)) },
                    placeholder = { Text(stringResource(R.string.requests_other_dialog_hint)) },
                    supportingText = {
                        Text(
                            text = stringResource(
                                R.string.requests_other_counter,
                                otherNote.length,
                            ),
                            color = LodgeTheme.colors.muted,
                        )
                    },
                    maxLines = 3,
                    shape = RoundedCornerShape(LodgeDimens.inputRadius),
                    colors = lodgeTextFieldColors(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("other_request_input"),
                )
            },
            confirmButton = {
                LodgePrimaryButton(
                    text = stringResource(R.string.send),
                    onClick = {
                        val trimmed = otherNote.trim()
                        onSendRequest(RequestType.OTHER, trimmed.ifEmpty { null })
                        otherNote = ""
                        showOtherDialog = false
                    },
                    modifier = Modifier.testTag("other_request_send_button"),
                )
            },
            dismissButton = {
                TextButton(onClick = { showOtherDialog = false }) {
                    Text(
                        text = stringResource(R.string.cancel),
                        color = LodgeTheme.colors.muted,
                    )
                }
            },
        )
    }
}

@Composable
private fun WifiSectionCard(
    state: LodgeUiState,
    hasLocationPermission: Boolean,
    onApproveWifi: () -> Unit,
    onDismissWifiPrePermission: () -> Unit,
    onRetryWifi: () -> Unit,
    onConnectWifiNow: () -> Unit,
    onRequestLocationPermission: () -> Unit,
) {
    val statusText = when (state.wifiStatus) {
        WifiUiStatus.LOADING -> stringResource(R.string.wifi_status_loading)
        WifiUiStatus.CONNECTED_SSID ->
            stringResource(R.string.wifi_status_connected_ssid, state.wifiConnectedSsid.orEmpty())
        WifiUiStatus.CONNECTED_GENERIC -> stringResource(R.string.wifi_status_connected_generic)
        WifiUiStatus.CONNECTING -> stringResource(R.string.wifi_status_connecting)
        WifiUiStatus.NEEDS_APPROVAL -> stringResource(R.string.wifi_status_allow_android)
        WifiUiStatus.EMPTY -> stringResource(R.string.wifi_status_empty)
        WifiUiStatus.OFFLINE -> stringResource(R.string.wifi_status_offline)
        WifiUiStatus.NOT_CONNECTED, WifiUiStatus.IDLE -> stringResource(R.string.wifi_status_not_connected)
    }

    val outcomeMessage = when (state.wifiAutoState.outcome) {
        WifiSuggestionOutcome.SUCCESS -> stringResource(R.string.wifi_result_success)
        WifiSuggestionOutcome.DUPLICATE -> stringResource(R.string.wifi_result_duplicate)
        WifiSuggestionOutcome.EXCEEDED_MAX_PER_APP -> stringResource(R.string.wifi_result_exceeded)
        WifiSuggestionOutcome.DISALLOWED -> stringResource(R.string.wifi_result_disallowed)
        WifiSuggestionOutcome.REMOVED_BY_USER -> stringResource(R.string.wifi_result_removed)
        WifiSuggestionOutcome.INTERNAL_ERROR -> stringResource(R.string.wifi_result_internal_error)
        WifiSuggestionOutcome.SPECIFIER_CONNECTED -> stringResource(R.string.wifi_result_specifier_connected)
        WifiSuggestionOutcome.SPECIFIER_FAILED -> stringResource(R.string.wifi_result_specifier_failed)
        WifiSuggestionOutcome.IDLE, WifiSuggestionOutcome.SPECIFIER_CONNECTING -> null
    }

    val isConnected = state.wifiStatus == WifiUiStatus.CONNECTED_SSID ||
        state.wifiStatus == WifiUiStatus.CONNECTED_GENERIC

    val wifiTone = when {
        isConnected -> LodgeBadgeTone.SUCCESS
        state.wifiStatus == WifiUiStatus.OFFLINE ||
            state.wifiStatus == WifiUiStatus.NEEDS_APPROVAL -> LodgeBadgeTone.WARNING
        state.wifiStatus == WifiUiStatus.CONNECTING -> LodgeBadgeTone.ACCENT
        else -> LodgeBadgeTone.NEUTRAL
    }

    LodgeCard(
        borderColor = if (isConnected) {
            LodgeTheme.colors.success.copy(alpha = 0.25f)
        } else {
            LodgeTheme.colors.border
        },
        modifier = Modifier.testTag("wifi_card"),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            LodgeTintedIcon(
                icon = Icons.Outlined.Wifi,
                contentDescription = stringResource(R.string.cd_wifi_icon),
                tone = wifiTone,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                LodgeEyebrow(text = stringResource(R.string.wifi_section_title))
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        }

        if (outcomeMessage != null && !state.showWifiPrePermission) {
            Text(
                text = outcomeMessage,
                style = MaterialTheme.typography.bodyMedium,
                color = LodgeTheme.colors.muted,
            )
        }

        Text(
            text = stringResource(R.string.wifi_note),
            style = MaterialTheme.typography.bodyMedium,
            color = LodgeTheme.colors.muted,
        )

        if (state.showWifiPrePermission) {
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(LodgeDimens.inputRadius),
                border = BorderStroke(1.dp, LodgeTheme.colors.border),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        text = stringResource(R.string.wifi_pre_permission_title),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Text(
                        text = stringResource(R.string.wifi_pre_permission_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = LodgeTheme.colors.muted,
                    )
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        LodgePrimaryButton(
                            text = stringResource(R.string.wifi_allow_button),
                            onClick = onApproveWifi,
                            modifier = Modifier.testTag("wifi_allow_button"),
                        )
                        TextButton(
                            onClick = onDismissWifiPrePermission,
                            modifier = Modifier.heightIn(min = 48.dp),
                        ) {
                            Text(
                                text = stringResource(R.string.not_now),
                                color = LodgeTheme.colors.muted,
                            )
                        }
                    }
                }
            }
        } else if (state.showWifiFallbackCard || (state.hasActiveWifiNetworks && state.wifiStatus == WifiUiStatus.NOT_CONNECTED)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                LodgeSecondaryButton(
                    text = stringResource(R.string.retry),
                    onClick = onRetryWifi,
                    modifier = Modifier
                        .weight(1f)
                        .testTag("wifi_retry_button"),
                )
                LodgePrimaryButton(
                    text = stringResource(R.string.wifi_connect_now),
                    onClick = onConnectWifiNow,
                    modifier = Modifier
                        .weight(1f)
                        .testTag("wifi_connect_now_button"),
                )
            }
        }

        if (state.network.isOnWifi && state.wifiConnectedSsid == null && !hasLocationPermission) {
            LodgeSecondaryButton(
                text = stringResource(R.string.wifi_show_ssid_button),
                onClick = onRequestLocationPermission,
                modifier = Modifier.testTag("wifi_show_ssid_button"),
            )
        }
    }
}

@Composable
private fun CallSectionCard(
    isOnline: Boolean,
    onCallReception: () -> Unit,
) {
    LodgeCard(modifier = Modifier.testTag("call_reception_card")) {
        LodgePrimaryButton(
            text = stringResource(R.string.call_reception_button),
            onClick = onCallReception,
            enabled = isOnline,
            leadingIcon = Icons.Filled.Call,
            leadingIconContentDescription = stringResource(R.string.cd_phone_icon),
            modifier = Modifier
                .fillMaxWidth()
                .testTag("call_reception_button"),
        )
        Text(
            text = if (isOnline) {
                stringResource(R.string.call_section_subtitle)
            } else {
                stringResource(R.string.call_status_offline)
            },
            style = MaterialTheme.typography.bodyMedium,
            color = LodgeTheme.colors.muted,
        )
    }
}

@Composable
private fun RequestBottomBar(
    state: LodgeUiState,
    sidePadding: androidx.compose.ui.unit.Dp,
    onQuickRequest: (RequestType) -> Unit,
    onOpenOther: () -> Unit,
) {
    val feedbackText = when (state.requestFeedback) {
        RequestFeedback.SENT -> stringResource(R.string.requests_sent_confirmation)
        RequestFeedback.OFFLINE -> stringResource(R.string.requests_error_offline)
        RequestFeedback.PERMISSION_DENIED -> stringResource(R.string.requests_error_contact_reception)
        RequestFeedback.ERROR -> stringResource(R.string.requests_error_generic)
        RequestFeedback.NONE -> null
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = sidePadding, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = LodgeDimens.contentMaxWidth)
                .fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (feedbackText != null) {
                val tone = if (state.requestFeedback == RequestFeedback.SENT) {
                    LodgeBadgeTone.SUCCESS
                } else {
                    LodgeBadgeTone.DANGER
                }
                val (bg, fg, border) = rememberToneColors(tone)
                Surface(
                    color = bg,
                    shape = RoundedCornerShape(LodgeDimens.inputRadius),
                    border = BorderStroke(1.dp, border),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = feedbackText,
                        style = MaterialTheme.typography.bodyMedium,
                        color = fg,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                    )
                }
            }

            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(LodgeDimens.cardRadius),
                border = BorderStroke(1.dp, LodgeTheme.colors.border),
                tonalElevation = 0.dp,
                shadowElevation = 0.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("requests_card"),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 4.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RequestBarItem(
                        label = stringResource(R.string.requests_water),
                        icon = Icons.Outlined.WaterDrop,
                        cooldownSec = state.requestCooldownSec[RequestType.WATER_BOTTLE] ?: 0,
                        isSending = state.sendingRequestType == RequestType.WATER_BOTTLE,
                        enabled = state.sendingRequestType == null,
                        onClick = { onQuickRequest(RequestType.WATER_BOTTLE) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("request_water_button"),
                    )
                    RequestBarItem(
                        label = stringResource(R.string.requests_towels),
                        icon = Icons.Outlined.DryCleaning,
                        cooldownSec = state.requestCooldownSec[RequestType.TOWELS] ?: 0,
                        isSending = state.sendingRequestType == RequestType.TOWELS,
                        enabled = state.sendingRequestType == null,
                        onClick = { onQuickRequest(RequestType.TOWELS) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("request_towels_button"),
                    )
                    RequestBarItem(
                        label = stringResource(R.string.requests_cleaning),
                        icon = Icons.Outlined.CleaningServices,
                        cooldownSec = state.requestCooldownSec[RequestType.CLEANING] ?: 0,
                        isSending = state.sendingRequestType == RequestType.CLEANING,
                        enabled = state.sendingRequestType == null,
                        onClick = { onQuickRequest(RequestType.CLEANING) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("request_cleaning_button"),
                    )
                    RequestBarItem(
                        label = stringResource(R.string.requests_other),
                        icon = Icons.Outlined.EditNote,
                        cooldownSec = state.requestCooldownSec[RequestType.OTHER] ?: 0,
                        isSending = state.sendingRequestType == RequestType.OTHER,
                        enabled = state.sendingRequestType == null,
                        onClick = onOpenOther,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("request_other_button"),
                    )
                }
            }
        }
    }
}

@Composable
private fun RequestBarItem(
    label: String,
    icon: ImageVector,
    cooldownSec: Int,
    isSending: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val active = enabled && cooldownSec <= 0
    val contentColor = if (active) {
        MaterialTheme.colorScheme.onSurface
    } else {
        LodgeTheme.colors.muted
    }
    Surface(
        onClick = onClick,
        enabled = active,
        shape = RoundedCornerShape(LodgeDimens.inputRadius),
        color = MaterialTheme.colorScheme.surface,
        contentColor = contentColor,
        tonalElevation = 0.dp,
        modifier = modifier.heightIn(min = 64.dp),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            if (isSending) {
                CircularProgressIndicator(
                    strokeWidth = 2.dp,
                    color = LodgeTheme.colors.accent,
                    modifier = Modifier.size(22.dp),
                )
            } else {
                Icon(
                    imageVector = icon,
                    contentDescription = stringResource(R.string.cd_request_icon),
                    modifier = Modifier.size(22.dp),
                )
            }
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = if (cooldownSec > 0) {
                    stringResource(R.string.requests_cooldown_seconds, cooldownSec)
                } else {
                    label
                },
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
