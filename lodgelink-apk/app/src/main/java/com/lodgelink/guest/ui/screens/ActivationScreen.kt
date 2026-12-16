package com.lodgelink.guest.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.lodgelink.guest.R
import com.lodgelink.guest.model.ActivationError
import com.lodgelink.guest.model.ActivationUiState
import com.lodgelink.guest.model.StayCodeFormatter
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.components.BannerTone
import com.lodgelink.guest.ui.components.FourCharGroupVisualTransformation
import com.lodgelink.guest.ui.components.LodgeBrandHeader
import com.lodgelink.guest.ui.components.LodgeCard
import com.lodgelink.guest.ui.components.LodgeDevFooter
import com.lodgelink.guest.ui.components.LodgeMessageBanner
import com.lodgelink.guest.ui.components.LodgePrimaryButton
import com.lodgelink.guest.ui.components.LodgeScreenLayout
import com.lodgelink.guest.ui.components.LodgeSecondaryButton
import com.lodgelink.guest.ui.components.LucideIcon
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme
import com.lodgelink.guest.ui.theme.LodgeMonoFamily
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ActivationScreen(
    codeInput: String,
    uiState: ActivationUiState,
    cameraPermissionDeniedMessage: String?,
    onCodeChanged: (String) -> Unit,
    onContinue: () -> Unit,
    onClearError: () -> Unit,
    onScanQrClicked: (Boolean) -> Unit,
    onCameraPermissionResult: (Boolean) -> Unit,
    onOpenDev: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        onCameraPermissionResult(granted)
    }

    val isLoading = uiState is ActivationUiState.Loading
    val isCodeValid = StayCodeFormatter.isValidLength(codeInput)
    val manualCardBringIntoView = remember { BringIntoViewRequester() }
    val scope = rememberCoroutineScope()

    val launchQrScan = {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            onScanQrClicked(true)
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    LodgeScreenLayout(modifier = modifier) {
        LodgeBrandHeader(subtitle = "Guest stay pass")

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "Welcome",
            style = MaterialTheme.typography.headlineLarge,
            color = LodgeColors.Ink
        )

        Spacer(modifier = Modifier.height(4.dp))

        Text(
            text = "Scan your welcome card or enter your stay code.",
            style = MaterialTheme.typography.bodyLarge,
            color = LodgeColors.Muted
        )

        Spacer(modifier = Modifier.height(20.dp))

        // Minimal Editorial QR-First Card
        LodgeCard {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    AnimatedQrViewfinderPreview(
                        modifier = Modifier.size(68.dp)
                    )
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = "INSTANT CHECK-IN",
                            style = MaterialTheme.typography.labelSmall,
                            color = LodgeColors.Accent
                        )
                        Text(
                            text = "Scan welcome QR",
                            style = MaterialTheme.typography.titleLarge,
                            color = LodgeColors.Ink
                        )
                        Text(
                            text = "Point at the card on your key folder or desk.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = LodgeColors.Muted
                        )
                    }
                }

                LodgePrimaryButton(
                    text = "Scan QR",
                    enabled = !isLoading,
                    iconResId = R.drawable.ic_lucide_qr_code,
                    onClick = launchQrScan,
                    testTag = "scan_qr_button"
                )
            }
        }

        if (cameraPermissionDeniedMessage != null) {
            Spacer(modifier = Modifier.height(16.dp))
            LodgeMessageBanner(
                message = cameraPermissionDeniedMessage,
                tone = BannerTone.WARNING,
                iconResId = R.drawable.ic_lucide_alert_circle,
                actionLabel = "Open Settings",
                onAction = {
                    val intent = Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", context.packageName, null)
                    )
                    context.startActivity(intent)
                },
                secondaryActionLabel = "Try again",
                onSecondaryAction = {
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                }
            )
        }

        Spacer(modifier = Modifier.height(16.dp))

        // Manual code entry card cleanly accessible below
        LodgeCard(
            modifier = Modifier.bringIntoViewRequester(manualCardBringIntoView)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = "Enter your code",
                    style = MaterialTheme.typography.titleLarge,
                    color = LodgeColors.Ink
                )

                OutlinedTextField(
                    value = codeInput,
                    onValueChange = onCodeChanged,
                    enabled = !isLoading,
                    singleLine = true,
                    label = {
                        Text(
                            text = "Stay code",
                            style = MaterialTheme.typography.bodyMedium
                        )
                    },
                    placeholder = {
                        Text(
                            text = "DEMO 2345",
                            style = TextStyle(
                                fontFamily = LodgeMonoFamily,
                                fontSize = 20.sp,
                                color = LodgeColors.Muted
                            )
                        )
                    },
                    trailingIcon = if (codeInput.isNotEmpty() && !isLoading) {
                        {
                            IconButton(
                                onClick = { onCodeChanged("") },
                                modifier = Modifier
                                    .size(48.dp)
                                    .testTag("clear_code_button")
                            ) {
                                LucideIcon(
                                    resId = R.drawable.ic_lucide_x,
                                    contentDescription = stringResource(R.string.cd_clear),
                                    tint = LodgeColors.Muted
                                )
                            }
                        }
                    } else {
                        null
                    },
                    textStyle = TextStyle(
                        fontFamily = LodgeMonoFamily,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 20.sp,
                        color = LodgeColors.Ink,
                        letterSpacing = 1.sp
                    ),
                    visualTransformation = FourCharGroupVisualTransformation(),
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.Characters,
                        autoCorrectEnabled = false,
                        imeAction = ImeAction.Done
                    ),
                    keyboardActions = KeyboardActions(
                        onDone = {
                            if (isCodeValid && !isLoading) {
                                onContinue()
                            }
                        }
                    ),
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = LodgeColors.Accent,
                        unfocusedBorderColor = LodgeColors.Border,
                        focusedLabelColor = LodgeColors.Ink,
                        unfocusedLabelColor = LodgeColors.Muted,
                        cursorColor = LodgeColors.Ink,
                        focusedContainerColor = LodgeColors.SurfaceVariant,
                        unfocusedContainerColor = LodgeColors.SurfaceVariant
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { focusState ->
                            if (focusState.isFocused) {
                                scope.launch {
                                    delay(180L)
                                    manualCardBringIntoView.bringIntoView()
                                }
                            }
                        }
                        .testTag("activation_code_input")
                        .semantics {
                            contentDescription = "Enter your 6 to 32 character stay code"
                        }
                )

                Text(
                    text = "6 to 32 characters shown in groups of 4",
                    style = MaterialTheme.typography.bodyMedium,
                    color = LodgeColors.Muted
                )

                LodgeSecondaryButton(
                    text = if (isLoading) "Checking code..." else "Continue",
                    enabled = isCodeValid && !isLoading,
                    contentColor = if (isCodeValid) LodgeColors.Ink else LodgeColors.Muted,
                    borderColor = if (isCodeValid) LodgeColors.Ink else LodgeColors.Border,
                    containerColor = if (isCodeValid) LodgeColors.PrimaryContainer else LodgeColors.Surface,
                    onClick = onContinue,
                    testTag = "continue_button"
                )
            }
        }

        if (uiState is ActivationUiState.Error) {
            Spacer(modifier = Modifier.height(16.dp))
            val isOfflineError = uiState.error == ActivationError.Offline
            LodgeMessageBanner(
                message = uiState.error.message,
                tone = if (isOfflineError) BannerTone.WARNING else BannerTone.DANGER,
                iconResId = if (isOfflineError) R.drawable.ic_lucide_wifi_off else R.drawable.ic_lucide_alert_circle,
                actionLabel = if (isOfflineError) "Settings" else "Try again",
                onAction = {
                    if (isOfflineError) {
                        context.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS))
                    } else {
                        onContinue()
                    }
                },
                secondaryActionLabel = if (isOfflineError) "Try again" else "Back",
                onSecondaryAction = {
                    if (isOfflineError) {
                        onContinue()
                    } else {
                        onClearError()
                    }
                }
            )
        }

        Spacer(modifier = Modifier.weight(1f))
        LodgeDevFooter(onOpenDev = onOpenDev)
        Spacer(modifier = Modifier.height(4.dp))
    }
}

@Composable
private fun AnimatedQrViewfinderPreview(
    modifier: Modifier = Modifier
) {
    val transition = rememberInfiniteTransition(label = "qr_corners")
    val insetFraction by transition.animateFloat(
        initialValue = 0.14f,
        targetValue = 0.2f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1_400),
            repeatMode = RepeatMode.Reverse
        ),
        label = "qr_corner_pulse"
    )
    val bracketColor = LodgeColors.Accent
    val bgColor = LodgeColors.SurfaceVariant

    Box(
        modifier = modifier
            .background(bgColor, RoundedCornerShape(14.dp))
            .border(1.dp, LodgeColors.Border, RoundedCornerShape(14.dp)),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.matchParentSize()) {
            val pad = size.minDimension * insetFraction
            val arm = size.minDimension * 0.22f
            val stroke = 2.dp.toPx()

            // Top-left
            drawLine(bracketColor, Offset(pad, pad), Offset(pad + arm, pad), stroke, StrokeCap.Round)
            drawLine(bracketColor, Offset(pad, pad), Offset(pad, pad + arm), stroke, StrokeCap.Round)
            // Top-right
            drawLine(bracketColor, Offset(size.width - pad, pad), Offset(size.width - pad - arm, pad), stroke, StrokeCap.Round)
            drawLine(bracketColor, Offset(size.width - pad, pad), Offset(size.width - pad, pad + arm), stroke, StrokeCap.Round)
            // Bottom-left
            drawLine(bracketColor, Offset(pad, size.height - pad), Offset(pad + arm, size.height - pad), stroke, StrokeCap.Round)
            drawLine(bracketColor, Offset(pad, size.height - pad), Offset(pad, size.height - pad - arm), stroke, StrokeCap.Round)
            // Bottom-right
            drawLine(bracketColor, Offset(size.width - pad, size.height - pad), Offset(size.width - pad - arm, size.height - pad), stroke, StrokeCap.Round)
            drawLine(bracketColor, Offset(size.width - pad, size.height - pad), Offset(size.width - pad, size.height - pad - arm), stroke, StrokeCap.Round)
        }

        LucideIcon(
            resId = R.drawable.ic_lucide_qr_code,
            contentDescription = null,
            size = 24.dp,
            tint = LodgeColors.Ink
        )
    }
}

@Preview(showBackground = true, name = "Activation Light")
@Composable
private fun ActivationScreenLightPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.LIGHT) {
        ActivationScreen(
            codeInput = "DEMO2345",
            uiState = ActivationUiState.Idle,
            cameraPermissionDeniedMessage = null,
            onCodeChanged = {},
            onContinue = {},
            onClearError = {},
            onScanQrClicked = {},
            onCameraPermissionResult = {}
        )
    }
}

@Preview(showBackground = true, name = "Activation Dark")
@Composable
private fun ActivationScreenDarkPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.DARK) {
        ActivationScreen(
            codeInput = "",
            uiState = ActivationUiState.Idle,
            cameraPermissionDeniedMessage = "Camera access is off. Open Settings to allow camera scanning, or type your code below.",
            onCodeChanged = {},
            onContinue = {},
            onClearError = {},
            onScanQrClicked = {},
            onCameraPermissionResult = {}
        )
    }
}
