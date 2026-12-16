package com.lodgelink.guest.ui.screens

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.lodgelink.guest.R
import com.lodgelink.guest.model.CallError
import com.lodgelink.guest.model.CallUiState
import com.lodgelink.guest.model.HomeUiState
import com.lodgelink.guest.model.LodgeInfo
import com.lodgelink.guest.model.QuickRequestStatus
import com.lodgelink.guest.model.QuickRequestType
import com.lodgelink.guest.model.StayCodeFormatter
import com.lodgelink.guest.model.StaySession
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.LodgeViewModel
import com.lodgelink.guest.ui.components.BannerTone
import com.lodgelink.guest.ui.components.LodgeBrandHeader
import com.lodgelink.guest.ui.components.LodgeCard
import com.lodgelink.guest.ui.components.LodgeDevFooter
import com.lodgelink.guest.ui.components.LodgeMessageBanner
import com.lodgelink.guest.ui.components.LodgePrimaryButton
import com.lodgelink.guest.ui.components.LodgeScreenLayout
import com.lodgelink.guest.ui.components.LodgeSecondaryButton
import com.lodgelink.guest.ui.components.LodgeStatusBadge
import com.lodgelink.guest.ui.components.LodgeTintedIconBox
import com.lodgelink.guest.ui.components.LucideIcon
import com.lodgelink.guest.ui.components.StayDateTimeFormatter
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme
import com.lodgelink.guest.ui.theme.LodgeMonoFamily
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    uiState: HomeUiState,
    lodgeInfo: LodgeInfo,
    currentTimeMillis: Long,
    checkoutWarningDismissed: Boolean,
    callbackRequested: Boolean,
    homeCallError: CallError?,
    callUiState: CallUiState,
    isCallMinimized: Boolean,
    onCallReception: (Boolean) -> Unit,
    onMicrophonePermissionResult: (Boolean) -> Unit,
    onQuickRequest: (QuickRequestType) -> Unit,
    onDismissCheckoutWarning: () -> Unit,
    onDismissCallbackBanner: () -> Unit,
    onRetryRefresh: () -> Unit,
    onGoToActivation: () -> Unit,
    onDismissStayExtended: () -> Unit,
    onDismissCallEnded: () -> Unit,
    onDismissCallError: () -> Unit,
    onSignOutConfirmed: () -> Unit,
    onRestoreCall: () -> Unit,
    onToggleMute: () -> Unit,
    onEndCall: () -> Unit,
    onOpenDev: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val haptic = LocalHapticFeedback.current

    var showSignOutDialog by remember { mutableStateOf(false) }
    var showLodgeInfoSheet by remember { mutableStateOf(false) }
    var copiedConfirmed by remember { mutableStateOf(false) }
    var wifiSuggestedFeedback by remember { mutableStateOf(false) }

    LaunchedEffect(copiedConfirmed) {
        if (copiedConfirmed) {
            delay(2_500L)
            copiedConfirmed = false
        }
    }

    LaunchedEffect(wifiSuggestedFeedback) {
        if (wifiSuggestedFeedback) {
            delay(3_500L)
            wifiSuggestedFeedback = false
        }
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        onMicrophonePermissionResult(granted)
    }

    if (showSignOutDialog) {
        AlertDialog(
            onDismissRequest = { showSignOutDialog = false },
            containerColor = LodgeColors.Surface,
            shape = RoundedCornerShape(18.dp),
            title = {
                Text(
                    text = "Sign out?",
                    style = MaterialTheme.typography.titleLarge,
                    color = LodgeColors.Ink
                )
            },
            text = {
                Text(
                    text = "This removes your stay from this phone. You will need a new code to sign in again.",
                    style = MaterialTheme.typography.bodyLarge,
                    color = LodgeColors.Muted
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showSignOutDialog = false
                        onSignOutConfirmed()
                    },
                    shape = CircleShape,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LodgeColors.Danger,
                        contentColor = LodgeColors.OnDanger
                    ),
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .testTag("confirm_sign_out_button")
                ) {
                    Text("Sign out", style = MaterialTheme.typography.labelLarge)
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showSignOutDialog = false },
                    shape = CircleShape,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .testTag("cancel_sign_out_button")
                ) {
                    Text("Cancel", style = MaterialTheme.typography.labelLarge, color = LodgeColors.Ink)
                }
            }
        )
    }

    if (showLodgeInfoSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { showLodgeInfoSheet = false },
            sheetState = sheetState,
            containerColor = LodgeColors.Surface,
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
        ) {
            LodgeInfoSheetContent(
                lodgeInfo = lodgeInfo,
                onClose = { showLodgeInfoSheet = false }
            )
        }
    }

    val hasFloatingCallBar = isCallMinimized && callUiState != CallUiState.Idle

    LodgeScreenLayout(
        modifier = modifier,
        maxContentWidth = 840.dp,
        bottomOverlay = if (hasFloatingCallBar) {
            {
                FloatingCallBar(
                    callUiState = callUiState,
                    onRestore = onRestoreCall,
                    onToggleMute = {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onToggleMute()
                    },
                    onEndCall = onEndCall
                )
            }
        } else {
            null
        }
    ) { availableWidth ->
        when (uiState) {
            is HomeUiState.Loading -> {
                LodgeBrandHeader(subtitle = "Your stay")
                Spacer(modifier = Modifier.weight(1f))
                LodgeCard {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        CircularProgressIndicator(
                            color = LodgeColors.Ink,
                            strokeWidth = 2.5.dp,
                            modifier = Modifier.size(30.dp)
                        )
                        Text(
                            text = "Loading your stay...",
                            style = MaterialTheme.typography.titleLarge,
                            color = LodgeColors.Ink
                        )
                    }
                }
                Spacer(modifier = Modifier.weight(1f))
                LodgeDevFooter(onOpenDev = onOpenDev)
            }

            is HomeUiState.NoActiveStay -> {
                LodgeBrandHeader(subtitle = "Your stay")
                Spacer(modifier = Modifier.weight(1f))
                LodgeMessageBanner(
                    message = "No active stay found on this device.",
                    tone = BannerTone.INFO,
                    iconResId = R.drawable.ic_lucide_home,
                    actionLabel = "Enter your code",
                    onAction = onGoToActivation
                )
                Spacer(modifier = Modifier.weight(1f))
                LodgeDevFooter(onOpenDev = onOpenDev)
            }

            is HomeUiState.Error -> {
                LodgeBrandHeader(subtitle = "Your stay")
                Spacer(modifier = Modifier.weight(1f))
                LodgeMessageBanner(
                    message = uiState.message,
                    tone = BannerTone.DANGER,
                    iconResId = R.drawable.ic_lucide_alert_circle,
                    actionLabel = "Try again",
                    onAction = onRetryRefresh,
                    secondaryActionLabel = "Back",
                    onSecondaryAction = onGoToActivation
                )
                Spacer(modifier = Modifier.weight(1f))
                LodgeDevFooter(onOpenDev = onOpenDev)
            }

            is HomeUiState.Ready -> {
                val session = uiState.session
                val isWide = availableWidth >= 600.dp
                val remainingMillis = (session.validTillMillis - currentTimeMillis).coerceAtLeast(0L)
                val showTwoHourWarning = remainingMillis in 1L..LodgeViewModel.TWO_HOURS_MILLIS &&
                    !checkoutWarningDismissed &&
                    (uiState.quickRequests[QuickRequestType.LATE_CHECKOUT] is QuickRequestStatus.Idle)

                LodgeBrandHeader(
                    subtitle = lodgeInfo.lodgeName,
                    trailing = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(
                                onClick = { showLodgeInfoSheet = true },
                                shape = CircleShape,
                                border = BorderStroke(1.dp, LodgeColors.Border),
                                contentPadding = PaddingValues(0.dp),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = LodgeColors.Surface,
                                    contentColor = LodgeColors.Ink
                                ),
                                modifier = Modifier
                                    .size(48.dp)
                                    .testTag("lodge_info_icon_button")
                            ) {
                                LucideIcon(
                                    resId = R.drawable.ic_lucide_info,
                                    contentDescription = stringResource(R.string.cd_info),
                                    size = 18.dp,
                                    tint = LodgeColors.Ink
                                )
                            }

                            OutlinedButton(
                                onClick = { showSignOutDialog = true },
                                shape = CircleShape,
                                border = BorderStroke(1.dp, LodgeColors.Border),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = LodgeColors.Surface,
                                    contentColor = LodgeColors.Ink
                                ),
                                modifier = Modifier
                                    .heightIn(min = 48.dp)
                                    .testTag("sign_out_button")
                            ) {
                                LucideIcon(
                                    resId = R.drawable.ic_lucide_log_out,
                                    contentDescription = null,
                                    size = 16.dp,
                                    tint = LodgeColors.Ink
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "Sign out",
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.Medium,
                                    color = LodgeColors.Ink,
                                    maxLines = 1,
                                    softWrap = false
                                )
                            }
                        }
                    }
                )

                Spacer(modifier = Modifier.height(16.dp))

                if (uiState.isOffline) {
                    LodgeMessageBanner(
                        message = "Connect to ${session.wifiSsid} to call reception. Your saved stay pass and Wi-Fi token remain available below.",
                        tone = BannerTone.WARNING,
                        iconResId = R.drawable.ic_lucide_wifi_off,
                        actionLabel = "Wi-Fi Settings",
                        onAction = { openWifiPanelOrSettings(context) },
                        secondaryActionLabel = "Try again",
                        onSecondaryAction = onRetryRefresh
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                }

                if (showTwoHourWarning) {
                    LodgeMessageBanner(
                        message = "Checkout is in less than 2 hours.",
                        tone = BannerTone.WARNING,
                        iconResId = R.drawable.ic_lucide_clock,
                        actionLabel = "Ask for late checkout",
                        onAction = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onQuickRequest(QuickRequestType.LATE_CHECKOUT)
                        },
                        secondaryActionLabel = "Dismiss",
                        onSecondaryAction = onDismissCheckoutWarning
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                }

                if (callbackRequested) {
                    LodgeMessageBanner(
                        message = "Callback requested. Reception will reach out shortly.",
                        tone = BannerTone.SUCCESS,
                        iconResId = R.drawable.ic_lucide_phone_incoming,
                        actionLabel = "OK",
                        onAction = onDismissCallbackBanner
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                }

                if (uiState.stayExtendedNotice) {
                    LodgeMessageBanner(
                        message = "Your stay was extended",
                        tone = BannerTone.SUCCESS,
                        iconResId = R.drawable.ic_lucide_clock,
                        actionLabel = "OK",
                        onAction = onDismissStayExtended
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                }

                if (uiState.callEndedNotice) {
                    LodgeMessageBanner(
                        message = "Call ended",
                        tone = BannerTone.INFO,
                        iconResId = R.drawable.ic_lucide_phone_off,
                        actionLabel = "OK",
                        onAction = onDismissCallEnded
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                }

                if (homeCallError != null) {
                    val isMicError = homeCallError.requiresAppSettings
                    val isOfflineCallError = homeCallError == CallError.Offline
                    LodgeMessageBanner(
                        message = if (isOfflineCallError) {
                            "Connect to ${session.wifiSsid} to call reception"
                        } else {
                            homeCallError.message
                        },
                        tone = if (isMicError || isOfflineCallError) BannerTone.WARNING else BannerTone.DANGER,
                        iconResId = if (isMicError) R.drawable.ic_lucide_mic_off else R.drawable.ic_lucide_alert_circle,
                        actionLabel = when {
                            isMicError -> "Open Settings"
                            isOfflineCallError -> "Wi-Fi Settings"
                            else -> "Try again"
                        },
                        onAction = {
                            when {
                                isMicError -> {
                                    val intent = Intent(
                                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                        Uri.fromParts("package", context.packageName, null)
                                    )
                                    context.startActivity(intent)
                                }

                                isOfflineCallError -> openWifiPanelOrSettings(context)

                                else -> {
                                    val hasAudio = ContextCompat.checkSelfPermission(
                                        context,
                                        Manifest.permission.RECORD_AUDIO
                                    ) == PackageManager.PERMISSION_GRANTED
                                    onCallReception(hasAudio)
                                }
                            }
                        },
                        secondaryActionLabel = "Back",
                        onSecondaryAction = onDismissCallError
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                }

                val onCopyToken: (String) -> Unit = { unspaced ->
                    clipboardManager.setText(AnnotatedString(unspaced))
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    copiedConfirmed = true
                }

                val onConnectWifi: (String) -> Unit = { unspaced ->
                    clipboardManager.setText(AnnotatedString(unspaced))
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    copiedConfirmed = true
                    suggestLodgeWifiAndOpenPanel(context, session.wifiSsid)
                    wifiSuggestedFeedback = true
                }

                if (isWide) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                        verticalAlignment = Alignment.Top
                    ) {
                        DigitalStayPassCard(
                            lodgeName = lodgeInfo.lodgeName,
                            session = session,
                            currentTimeMillis = currentTimeMillis,
                            modifier = Modifier.weight(1f)
                        )
                        WifiTokenCard(
                            session = session,
                            copiedConfirmed = copiedConfirmed,
                            wifiSuggestedFeedback = wifiSuggestedFeedback,
                            onConnectWifi = onConnectWifi,
                            onCopyToken = onCopyToken,
                            modifier = Modifier.weight(1f)
                        )
                    }
                } else {
                    DigitalStayPassCard(
                        lodgeName = lodgeInfo.lodgeName,
                        session = session,
                        currentTimeMillis = currentTimeMillis
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    WifiTokenCard(
                        session = session,
                        copiedConfirmed = copiedConfirmed,
                        wifiSuggestedFeedback = wifiSuggestedFeedback,
                        onConnectWifi = onConnectWifi,
                        onCopyToken = onCopyToken
                    )
                }

                Spacer(modifier = Modifier.height(16.dp))

                QuickRequestsSection(
                    requests = uiState.quickRequests,
                    onRequestClick = { type ->
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onQuickRequest(type)
                    }
                )

                Spacer(modifier = Modifier.height(16.dp))

                LodgeSecondaryButton(
                    text = "Lodge Info & House Rules",
                    iconResId = R.drawable.ic_lucide_info,
                    contentColor = LodgeColors.Ink,
                    borderColor = LodgeColors.Border,
                    containerColor = LodgeColors.Surface,
                    onClick = { showLodgeInfoSheet = true },
                    testTag = "lodge_info_button"
                )

                Spacer(modifier = Modifier.weight(1f))
                Spacer(modifier = Modifier.height(20.dp))

                if (!hasFloatingCallBar) {
                    Box(
                        modifier = Modifier.fillMaxWidth(),
                        contentAlignment = Alignment.Center
                    ) {
                        LodgePrimaryButton(
                            text = if (uiState.isOffline) "Call reception (offline)" else "Call reception",
                            enabled = !uiState.isOffline,
                            iconResId = R.drawable.ic_lucide_phone,
                            testTag = "call_reception_button",
                            modifier = if (isWide) Modifier.widthIn(max = 460.dp) else Modifier,
                            onClick = {
                                val granted = ContextCompat.checkSelfPermission(
                                    context,
                                    Manifest.permission.RECORD_AUDIO
                                ) == PackageManager.PERMISSION_GRANTED
                                if (granted) {
                                    onCallReception(true)
                                } else {
                                    micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                }
                            }
                        )
                    }
                } else {
                    Spacer(modifier = Modifier.height(80.dp))
                }

                LodgeDevFooter(onOpenDev = onOpenDev)
                Spacer(modifier = Modifier.height(4.dp))
            }
        }
    }
}

@Composable
private fun DigitalStayPassCard(
    lodgeName: String,
    session: StaySession,
    currentTimeMillis: Long,
    modifier: Modifier = Modifier
) {
    val remainingMillis = (session.validTillMillis - currentTimeMillis).coerceAtLeast(0L)
    val remainingLabel = StayDateTimeFormatter.formatRemainingTime(remainingMillis)
    val progress = StayDateTimeFormatter.computeStayProgress(
        checkInMillis = session.checkInTimeMillis,
        validTillMillis = session.validTillMillis,
        nowMillis = currentTimeMillis
    )
    val isUrgent = remainingMillis in 1L..LodgeViewModel.TWO_HOURS_MILLIS

    LodgeCard(modifier = modifier, contentPadding = 0.dp) {
        // Editorial Wallet Pass Header (elevated monochrome with Champagne Brass room badge)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(LodgeColors.SurfaceVariant.copy(alpha = 0.65f))
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = lodgeName.uppercase(),
                    style = MaterialTheme.typography.labelSmall,
                    color = LodgeColors.Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(8.dp))
                LodgeStatusBadge(
                    label = "Active",
                    tone = BannerTone.SUCCESS,
                    modifier = Modifier.testTag("home_status_badge")
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = session.guestName,
                        style = MaterialTheme.typography.headlineLarge,
                        color = LodgeColors.Ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.testTag("home_guest_name")
                    )
                    Text(
                        text = "Digital stay pass",
                        style = MaterialTheme.typography.bodyMedium,
                        color = LodgeColors.Muted
                    )
                }

                Spacer(modifier = Modifier.width(12.dp))

                Box(
                    modifier = Modifier
                        .background(
                            LodgeColors.Surface,
                            RoundedCornerShape(10.dp)
                        )
                        .border(
                            1.dp,
                            LodgeColors.Accent.copy(alpha = 0.65f),
                            RoundedCornerShape(10.dp)
                        )
                        .padding(horizontal = 12.dp, vertical = 7.dp)
                ) {
                    Text(
                        text = session.roomLabel,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = LodgeColors.Accent,
                        modifier = Modifier.testTag("home_room_label")
                    )
                }
            }
        }

        HorizontalDivider(color = LodgeColors.Border, thickness = 1.dp)

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                StayInfoBlock(
                    label = "Check in",
                    value = StayDateTimeFormatter.formatCheckIn(session.checkInTimeMillis),
                    modifier = Modifier.weight(1f)
                )
                StayInfoBlock(
                    label = "Check out",
                    value = "Valid till ${StayDateTimeFormatter.formatValidTill(session.validTillMillis)}",
                    modifier = Modifier.weight(1f),
                    testTag = "home_valid_till"
                )
            }

            HorizontalDivider(color = LodgeColors.Border, thickness = 1.dp)

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Stay window",
                        style = MaterialTheme.typography.bodyMedium,
                        color = LodgeColors.Muted
                    )
                    Text(
                        text = remainingLabel,
                        style = MaterialTheme.typography.labelMedium.copy(
                            fontFeatureSettings = "tnum",
                            fontWeight = FontWeight.SemiBold
                        ),
                        color = if (isUrgent) LodgeColors.Warning else LodgeColors.Accent,
                        modifier = Modifier.testTag("home_stay_remaining")
                    )
                }

                // Thin 3.dp minimal checkout progress bar
                LinearProgressIndicator(
                    progress = { progress },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .clip(CircleShape)
                        .testTag("home_stay_progress"),
                    color = if (isUrgent) LodgeColors.Warning else LodgeColors.Accent,
                    trackColor = LodgeColors.SurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun WifiTokenCard(
    session: StaySession,
    copiedConfirmed: Boolean,
    wifiSuggestedFeedback: Boolean,
    onConnectWifi: (String) -> Unit,
    onCopyToken: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val formattedToken = StayCodeFormatter.groupByFour(session.wifiToken)
    val unspacedToken = StayCodeFormatter.normalize(session.wifiToken)

    LodgeCard(modifier = modifier) {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                LodgeTintedIconBox(
                    iconResId = R.drawable.ic_lucide_wifi,
                    tone = BannerTone.INFO,
                    boxSize = 40.dp,
                    iconSize = 18.dp
                )
                Column {
                    Text(
                        text = "WiFi token",
                        style = MaterialTheme.typography.titleLarge,
                        color = LodgeColors.Ink
                    )
                    Text(
                        text = "Network: ${session.wifiSsid}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = LodgeColors.Muted,
                        modifier = Modifier.testTag("home_wifi_ssid")
                    )
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(LodgeColors.SurfaceVariant, RoundedCornerShape(14.dp))
                    .border(1.dp, LodgeColors.Border, RoundedCornerShape(14.dp))
                    .padding(horizontal = 16.dp, vertical = 14.dp)
                    .semantics {
                        contentDescription = "WiFi token $formattedToken for network ${session.wifiSsid}"
                    },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = formattedToken,
                    style = TextStyle(
                        fontFamily = LodgeMonoFamily,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 26.sp,
                        color = LodgeColors.Ink,
                        letterSpacing = 1.8.sp,
                        textAlign = TextAlign.Center
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("home_wifi_token")
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Button(
                    onClick = { onConnectWifi(unspacedToken) },
                    shape = CircleShape,
                    elevation = ButtonDefaults.buttonElevation(
                        defaultElevation = 0.dp,
                        pressedElevation = 0.dp
                    ),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LodgeColors.Primary,
                        contentColor = LodgeColors.OnPrimary
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                    modifier = Modifier
                        .weight(1.25f)
                        .heightIn(min = 48.dp)
                        .testTag("connect_wifi_button")
                ) {
                    LucideIcon(
                        resId = R.drawable.ic_lucide_wifi,
                        contentDescription = null,
                        size = 17.dp,
                        tint = LodgeColors.OnPrimary
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Connect to Wi-Fi",
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                OutlinedButton(
                    onClick = { onCopyToken(unspacedToken) },
                    modifier = Modifier
                        .weight(0.85f)
                        .heightIn(min = 48.dp)
                        .testTag("copy_wifi_token_button"),
                    shape = CircleShape,
                    border = BorderStroke(
                        1.dp,
                        if (copiedConfirmed) LodgeColors.Success.copy(alpha = 0.55f) else LodgeColors.Border
                    ),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = if (copiedConfirmed) LodgeColors.SuccessContainer else LodgeColors.PrimaryContainer.copy(alpha = 0.45f),
                        contentColor = if (copiedConfirmed) LodgeColors.Success else LodgeColors.Ink
                    )
                ) {
                    LucideIcon(
                        resId = if (copiedConfirmed) R.drawable.ic_lucide_check else R.drawable.ic_lucide_copy,
                        contentDescription = stringResource(
                            if (copiedConfirmed) R.string.cd_copied else R.string.cd_copy
                        ),
                        size = 16.dp,
                        tint = if (copiedConfirmed) LodgeColors.Success else LodgeColors.Ink
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = if (copiedConfirmed) "Copied" else "Copy token",
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1
                    )
                }
            }

            Text(
                text = if (wifiSuggestedFeedback) {
                    "Token copied and ${session.wifiSsid} suggested. Pick ${session.wifiSsid} in Wi-Fi settings and paste token on login."
                } else {
                    "Join ${session.wifiSsid}, then enter this token on the login page."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = if (wifiSuggestedFeedback) LodgeColors.Success else LodgeColors.Muted
            )
        }
    }
}

@Composable
private fun QuickRequestsSection(
    requests: Map<QuickRequestType, QuickRequestStatus>,
    onRequestClick: (QuickRequestType) -> Unit
) {
    LodgeCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = "Quick requests",
                    style = MaterialTheme.typography.titleLarge,
                    color = LodgeColors.Ink
                )
                Text(
                    text = "Tap once to notify reception without calling",
                    style = MaterialTheme.typography.bodyMedium,
                    color = LodgeColors.Muted
                )
            }

            val rows = QuickRequestType.entries.chunked(2)
            rows.forEach { rowItems ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    rowItems.forEach { type ->
                        QuickRequestChip(
                            type = type,
                            status = requests[type] ?: QuickRequestStatus.Idle,
                            onClick = { onRequestClick(type) },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickRequestChip(
    type: QuickRequestType,
    status: QuickRequestStatus,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val iconResId = when (type) {
        QuickRequestType.WATER_BOTTLE -> R.drawable.ic_lucide_droplet
        QuickRequestType.FRESH_TOWELS -> R.drawable.ic_lucide_towels
        QuickRequestType.ROOM_CLEANING -> R.drawable.ic_lucide_sparkles
        QuickRequestType.LATE_CHECKOUT -> R.drawable.ic_lucide_clock
    }

    val isIdle = status is QuickRequestStatus.Idle
    val isConfirmedOrDone = status is QuickRequestStatus.Confirmed || status is QuickRequestStatus.Done
    val isSending = status is QuickRequestStatus.Sending

    val statusText = when (status) {
        QuickRequestStatus.Idle -> "Tap to request"
        QuickRequestStatus.Sending -> "Sending..."
        is QuickRequestStatus.Requested -> "Requested"
        is QuickRequestStatus.Confirmed -> "Confirmed"
        is QuickRequestStatus.Done -> "Done"
    }

    val bg = when {
        isConfirmedOrDone -> LodgeColors.SuccessContainer
        !isIdle -> LodgeColors.SurfaceVariant
        else -> LodgeColors.SurfaceVariant.copy(alpha = 0.6f)
    }
    val border = when {
        isConfirmedOrDone -> LodgeColors.Success.copy(alpha = 0.45f)
        !isIdle -> LodgeColors.Accent.copy(alpha = 0.65f)
        else -> LodgeColors.Border
    }
    val tint = when {
        isConfirmedOrDone -> LodgeColors.Success
        !isIdle -> LodgeColors.Accent
        else -> LodgeColors.Ink
    }

    Surface(
        onClick = onClick,
        enabled = isIdle,
        shape = RoundedCornerShape(14.dp),
        color = bg,
        shadowElevation = 0.dp,
        border = BorderStroke(1.dp, border),
        modifier = modifier
            .heightIn(min = 68.dp)
            .testTag("quick_request_${type.name.lowercase()}")
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (isSending) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    color = LodgeColors.Accent,
                    strokeWidth = 2.dp
                )
            } else {
                LucideIcon(
                    resId = if (isConfirmedOrDone) R.drawable.ic_lucide_check else iconResId,
                    contentDescription = null,
                    size = 18.dp,
                    tint = tint
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = type.label,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = LodgeColors.Ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (isIdle) LodgeColors.Muted else tint,
                    maxLines = 1
                )
            }
        }
    }
}

@Composable
private fun FloatingCallBar(
    callUiState: CallUiState,
    onRestore: () -> Unit,
    onToggleMute: () -> Unit,
    onEndCall: () -> Unit
) {
    val statusText = when (callUiState) {
        CallUiState.Ringing -> "Ringing reception..."
        CallUiState.Connecting -> "Connecting..."
        is CallUiState.Connected -> "Reception • ${StayDateTimeFormatter.formatCallDuration(callUiState.elapsedSeconds)}"
        is CallUiState.Reconnecting -> "Reconnecting • ${StayDateTimeFormatter.formatCallDuration(callUiState.elapsedSeconds)}"
        else -> "Reception call"
    }
    val isConnected = callUiState is CallUiState.Connected || callUiState is CallUiState.Reconnecting
    val isMuted = when (callUiState) {
        is CallUiState.Connected -> callUiState.isMuted
        is CallUiState.Reconnecting -> callUiState.isMuted
        else -> false
    }
    val dotColor = when (callUiState) {
        is CallUiState.Connected -> LodgeColors.Success
        is CallUiState.Reconnecting -> LodgeColors.Warning
        else -> LodgeColors.Accent
    }

    Surface(
        shape = CircleShape,
        color = LodgeColors.Surface,
        border = BorderStroke(1.dp, LodgeColors.Accent.copy(alpha = 0.55f)),
        shadowElevation = 0.dp,
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onRestore)
            .testTag("floating_call_bar")
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 18.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f)
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .background(dotColor, CircleShape)
                )
                Column {
                    Text(
                        text = statusText,
                        style = MaterialTheme.typography.labelLarge.copy(
                            fontFeatureSettings = "tnum"
                        ),
                        color = LodgeColors.Ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "Tap to return to call",
                        style = MaterialTheme.typography.bodyMedium,
                        color = LodgeColors.Muted
                    )
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                if (isConnected) {
                    IconButton(
                        onClick = onToggleMute,
                        modifier = Modifier
                            .size(48.dp)
                            .testTag("floating_call_mute_button")
                    ) {
                        LucideIcon(
                            resId = if (isMuted) R.drawable.ic_lucide_mic_off else R.drawable.ic_lucide_mic,
                            contentDescription = stringResource(R.string.cd_mic),
                            tint = if (isMuted) LodgeColors.Warning else LodgeColors.Ink
                        )
                    }
                }
                IconButton(
                    onClick = onEndCall,
                    modifier = Modifier
                        .size(48.dp)
                        .background(LodgeColors.Danger, CircleShape)
                        .testTag("floating_call_end_button")
                ) {
                    LucideIcon(
                        resId = R.drawable.ic_lucide_phone_off,
                        contentDescription = stringResource(R.string.cd_end_call),
                        tint = LodgeColors.OnDanger
                    )
                }
            }
        }
    }
}

@Composable
private fun LodgeInfoSheetContent(
    lodgeInfo: LodgeInfo,
    onClose: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = lodgeInfo.lodgeName,
            style = MaterialTheme.typography.headlineLarge,
            color = LodgeColors.Ink
        )

        LodgeInfoDetailRow(
            iconResId = R.drawable.ic_lucide_clock,
            title = "Reception hours",
            body = lodgeInfo.receptionHours
        )
        LodgeInfoDetailRow(
            iconResId = R.drawable.ic_lucide_wifi,
            title = "Wi-Fi network",
            body = lodgeInfo.wifiSsid
        )
        LodgeInfoDetailRow(
            iconResId = R.drawable.ic_lucide_phone,
            title = "Help",
            body = lodgeInfo.helpText
        )

        LodgePrimaryButton(
            text = "Done",
            onClick = onClose,
            testTag = "lodge_info_done_button"
        )

        Spacer(modifier = Modifier.height(8.dp))
    }
}

@Composable
private fun LodgeInfoDetailRow(
    @DrawableRes iconResId: Int,
    title: String,
    body: String
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top
    ) {
        LodgeTintedIconBox(
            iconResId = iconResId,
            tone = BannerTone.INFO,
            boxSize = 40.dp,
            iconSize = 18.dp
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = title,
                style = MaterialTheme.typography.labelLarge,
                color = LodgeColors.Ink
            )
            Text(
                text = body,
                style = MaterialTheme.typography.bodyMedium,
                color = LodgeColors.Muted
            )
        }
    }
}

@Composable
private fun StayInfoBlock(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    testTag: String? = null
) {
    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = LodgeColors.Muted
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.SemiBold,
            color = LodgeColors.Ink,
            modifier = if (testTag != null) Modifier.testTag(testTag) else Modifier
        )
    }
}

private fun suggestLodgeWifiAndOpenPanel(context: Context, ssid: String) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        runCatching {
            val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val suggestion = WifiNetworkSuggestion.Builder()
                .setSsid(ssid)
                .build()
            wifiManager?.addNetworkSuggestions(listOf(suggestion))
        }
    }
    openWifiPanelOrSettings(context)
}

private fun openWifiPanelOrSettings(context: Context) {
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        Intent(Settings.Panel.ACTION_WIFI)
    } else {
        Intent(Settings.ACTION_WIFI_SETTINGS)
    }
    runCatching {
        context.startActivity(intent)
    }.onFailure {
        context.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS))
    }
}

@Preview(showBackground = true, name = "Home Light")
@Composable
private fun HomeScreenLightPreview() {
    val now = 1_700_000_000_000L
    LodgeLinkTheme(themeMode = ThemeMode.LIGHT) {
        HomeScreen(
            uiState = HomeUiState.Ready(
                session = StaySession(
                    roomLabel = "Room 101",
                    guestName = "Asha Patel",
                    checkInTimeMillis = now - 6 * 3_600_000L,
                    validTillMillis = now + 90 * 60_000L,
                    wifiToken = "7KQ4M9TX",
                    activationCodeHash = "hash",
                    wifiSsid = "LodgeLink-Guest"
                ),
                isOffline = false,
                quickRequests = mapOf(
                    QuickRequestType.WATER_BOTTLE to QuickRequestStatus.Done(now),
                    QuickRequestType.FRESH_TOWELS to QuickRequestStatus.Confirmed(now),
                    QuickRequestType.ROOM_CLEANING to QuickRequestStatus.Requested(now),
                    QuickRequestType.LATE_CHECKOUT to QuickRequestStatus.Idle
                )
            ),
            lodgeInfo = LodgeInfo(
                lodgeName = "LodgeLink Test Lodge",
                wifiSsid = "Lodge Guest",
                receptionHours = "08:00-22:00",
                helpText = "Contact reception for assistance."
            ),
            currentTimeMillis = now,
            checkoutWarningDismissed = false,
            callbackRequested = false,
            homeCallError = null,
            callUiState = CallUiState.Idle,
            isCallMinimized = false,
            onCallReception = {},
            onMicrophonePermissionResult = {},
            onQuickRequest = {},
            onDismissCheckoutWarning = {},
            onDismissCallbackBanner = {},
            onRetryRefresh = {},
            onGoToActivation = {},
            onDismissStayExtended = {},
            onDismissCallEnded = {},
            onDismissCallError = {},
            onSignOutConfirmed = {},
            onRestoreCall = {},
            onToggleMute = {},
            onEndCall = {}
        )
    }
}

@Preview(showBackground = true, name = "Home Dark")
@Composable
private fun HomeScreenDarkPreview() {
    val now = 1_700_000_000_000L
    LodgeLinkTheme(themeMode = ThemeMode.DARK) {
        HomeScreen(
            uiState = HomeUiState.Ready(
                session = StaySession(
                    roomLabel = "Room 101",
                    guestName = "Asha Patel",
                    checkInTimeMillis = now - 2 * 3_600_000L,
                    validTillMillis = now + 18 * 3_600_000L,
                    wifiToken = "7KQ4M9TX",
                    activationCodeHash = "hash",
                    wifiSsid = "LodgeLink-Guest"
                ),
                isOffline = false
            ),
            lodgeInfo = LodgeInfo(
                lodgeName = "LodgeLink Test Lodge",
                wifiSsid = "Lodge Guest",
                receptionHours = "08:00-22:00",
                helpText = "Contact reception for assistance."
            ),
            currentTimeMillis = now,
            checkoutWarningDismissed = true,
            callbackRequested = false,
            homeCallError = null,
            callUiState = CallUiState.Connected(elapsedSeconds = 42, isMuted = false, isSpeakerOn = false),
            isCallMinimized = true,
            onCallReception = {},
            onMicrophonePermissionResult = {},
            onQuickRequest = {},
            onDismissCheckoutWarning = {},
            onDismissCallbackBanner = {},
            onRetryRefresh = {},
            onGoToActivation = {},
            onDismissStayExtended = {},
            onDismissCallEnded = {},
            onDismissCallError = {},
            onSignOutConfirmed = {},
            onRestoreCall = {},
            onToggleMute = {},
            onEndCall = {}
        )
    }
}
