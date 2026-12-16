package com.lodgelink.guest.ui.dev

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.data.MockCallOutcome
import com.lodgelink.guest.data.MockLodgeData
import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationUiState
import com.lodgelink.guest.model.CallError
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.LodgeViewModel
import com.lodgelink.guest.ui.theme.LodgeColors

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun DevMenuSheet(
    viewModel: LodgeViewModel,
    isOffline: Boolean,
    currentThemeMode: ThemeMode,
    useMockSandbox: Boolean,
    currentBaseUrl: String,
    onDismiss: () -> Unit
) {
    if (!BuildConfig.DEBUG) return

    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = LodgeColors.Surface,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "Developer switch (Debug only)",
                style = MaterialTheme.typography.titleLarge,
                color = LodgeColors.Ink
            )

            DevSectionTitle("Backend target ($currentBaseUrl)")
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                DevChip(
                    label = "Live Server${if (!useMockSandbox) " ✓" else ""}",
                    highlighted = !useMockSandbox
                ) {
                    viewModel.devSetUseMockSandbox(false)
                }
                DevChip(
                    label = "Mock Sandbox${if (useMockSandbox) " ✓" else ""}",
                    highlighted = useMockSandbox
                ) {
                    viewModel.devSetUseMockSandbox(true)
                }
                DevChip(
                    label = "10.0.2.2 (Emu)",
                    highlighted = !useMockSandbox && currentBaseUrl == "https://10.0.2.2"
                ) {
                    viewModel.devSetBaseUrl("https://10.0.2.2")
                }
                DevChip(
                    label = "Default LAN",
                    highlighted = !useMockSandbox && currentBaseUrl == BuildConfig.BASE_URL.trimEnd('/')
                ) {
                    viewModel.devSetBaseUrl(BuildConfig.BASE_URL)
                }
            }

            HorizontalDivider(color = LodgeColors.Border)

            DevSectionTitle("Theme appearance (defaults to System)")
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ThemeMode.entries.forEach { mode ->
                    DevChip(
                        label = "${mode.label}${if (mode == currentThemeMode) " ✓" else ""}",
                        highlighted = mode == currentThemeMode
                    ) {
                        viewModel.setThemeMode(mode)
                    }
                }
            }

            HorizontalDivider(color = LodgeColors.Border)

            DevSectionTitle("Activation states")
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                DevChip("Reset & clear all") {
                    viewModel.devGoToActivation(resetAll = true)
                    onDismiss()
                }
                DevChip("Fill DEMO2345") {
                    viewModel.devSetActivationState(ActivationUiState.Idle, MockLodgeData.CODE_VALID_DEMO)
                    onDismiss()
                }
                DevChip("Loading") {
                    viewModel.devSetActivationState(ActivationUiState.Loading, MockLodgeData.CODE_VALID_DEMO)
                    onDismiss()
                }
                DevChip("Invalid code") {
                    viewModel.devSetActivationState(ActivationUiState.Error(ActivationError.InvalidCode), "BADCODE1")
                    onDismiss()
                }
                DevChip("Expired") {
                    viewModel.devSetActivationState(ActivationUiState.Error(ActivationError.ExpiredCode), MockLodgeData.CODE_EXPIRED)
                    onDismiss()
                }
                DevChip("Used") {
                    viewModel.devSetActivationState(ActivationUiState.Error(ActivationError.UsedCode), MockLodgeData.CODE_USED)
                    onDismiss()
                }
                DevChip("Rate limit") {
                    viewModel.devSetActivationState(ActivationUiState.Error(ActivationError.RateLimited), MockLodgeData.CODE_LIMIT)
                    onDismiss()
                }
                DevChip("Offline error") {
                    viewModel.devSetActivationState(ActivationUiState.Error(ActivationError.Offline), MockLodgeData.CODE_OFFLINE)
                    onDismiss()
                }
                DevChip("Generic error") {
                    viewModel.devSetActivationState(ActivationUiState.Error(ActivationError.Generic), MockLodgeData.CODE_ERROR)
                    onDismiss()
                }
            }

            HorizontalDivider(color = LodgeColors.Border)

            DevSectionTitle("Home states, countdown & quick requests")
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                DevChip("Home active") {
                    viewModel.devGoToHomeWithPreview(offline = false)
                    onDismiss()
                }
                DevChip("Home loading") {
                    viewModel.devShowHomeLoading()
                    onDismiss()
                }
                DevChip("Home no stay") {
                    viewModel.devGoToHomeWithPreview(noActiveStay = true)
                    onDismiss()
                }
                DevChip("Home error") {
                    viewModel.devGoToHomeWithPreview(homeError = "Could not load your stay. Try again.")
                    onDismiss()
                }
                DevChip(if (isOffline) "Offline: ON" else "Offline: OFF") {
                    viewModel.devToggleOffline()
                    onDismiss()
                }
                DevChip("2h checkout warning") {
                    viewModel.devTriggerTwoHourWarning()
                    onDismiss()
                }
                DevChip("Extend stay") {
                    viewModel.devTriggerExtendStay()
                    onDismiss()
                }
                DevChip("Reset quick requests") {
                    viewModel.devResetQuickRequests()
                    onDismiss()
                }
                DevChip("Check out (Screen 5)") {
                    viewModel.devTriggerCheckOut()
                    onDismiss()
                }
                DevChip("Unauthorised (Screen 5)") {
                    viewModel.devTriggerUnauthorised()
                    onDismiss()
                }
                DevChip("Expire checkout now") {
                    viewModel.devTriggerExpireCheckoutNow()
                    onDismiss()
                }
            }

            HorizontalDivider(color = LodgeColors.Border)

            DevSectionTitle("Call screens & triggers")
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                DevChip("Call -> Accept") {
                    viewModel.devJumpToCalling(MockCallOutcome.ACCEPT)
                    onDismiss()
                }
                DevChip("Accept now") {
                    viewModel.devTriggerAcceptCallNow()
                    onDismiss()
                }
                DevChip("Decline") {
                    viewModel.devTriggerCallError(CallError.Declined)
                    onDismiss()
                }
                DevChip("Busy (callback)") {
                    viewModel.devTriggerCallError(CallError.Busy)
                    onDismiss()
                }
                DevChip("No answer (30s)") {
                    viewModel.devJumpToCalling(MockCallOutcome.NO_ANSWER)
                    onDismiss()
                }
                DevChip("No answer (callback)") {
                    viewModel.devTriggerCallError(CallError.NoAnswer)
                    onDismiss()
                }
                DevChip("In call") {
                    viewModel.devJumpToInCall(reconnecting = false)
                    onDismiss()
                }
                DevChip("Reconnecting") {
                    viewModel.devTriggerReconnecting()
                    onDismiss()
                }
                DevChip("Call offline") {
                    viewModel.devTriggerCallError(CallError.Offline)
                    onDismiss()
                }
                DevChip("Mic off") {
                    viewModel.devTriggerCallError(CallError.MicrophoneOff)
                    onDismiss()
                }
            }

            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}

@Composable
private fun DevSectionTitle(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.labelMedium,
        color = LodgeColors.Muted
    )
}

@Composable
private fun DevChip(
    label: String,
    highlighted: Boolean = false,
    onClick: () -> Unit
) {
    OutlinedButton(
        onClick = onClick,
        shape = CircleShape,
        border = BorderStroke(1.dp, if (highlighted) LodgeColors.Primary else LodgeColors.Border),
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (highlighted) LodgeColors.Primary else LodgeColors.SurfaceVariant,
            contentColor = if (highlighted) LodgeColors.OnPrimary else LodgeColors.Ink
        ),
        modifier = Modifier
            .heightIn(min = 48.dp)
            .testTag("dev_chip_${label.lowercase().replace(" ", "_")}")
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium
        )
    }
}
