package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.R
import com.magvig.lodgelink.ui.components.LodgeBadgeTone
import com.magvig.lodgelink.ui.components.LodgeBrandHeader
import com.magvig.lodgelink.ui.components.LodgeCard
import com.magvig.lodgelink.ui.components.LodgePrimaryButton
import com.magvig.lodgelink.ui.components.OfflineStrip
import com.magvig.lodgelink.ui.components.lodgeTextFieldColors
import com.magvig.lodgelink.ui.components.rememberToneColors
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeAccessCodeStyle
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeTheme
import com.magvig.lodgelink.ui.viewmodel.ActivateError
import com.magvig.lodgelink.ui.viewmodel.LodgeUiState

@Composable
fun ActivateScreen(
    state: LodgeUiState,
    onPhoneChange: (String) -> Unit,
    onCodeChange: (String) -> Unit,
    onActivateClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val errorText = when {
        state.lockoutRemainingSec > 0 ->
            stringResource(R.string.activate_rate_limited, state.lockoutRemainingSec)
        state.activateError == ActivateError.PHONE_INVALID ->
            stringResource(R.string.activate_error_phone_invalid)
        state.activateError == ActivateError.CODE_INVALID ->
            stringResource(R.string.activate_error_code_invalid)
        state.activateError == ActivateError.DENIED ->
            stringResource(R.string.activate_error_denied)
        state.activateError == ActivateError.OFFLINE ->
            stringResource(R.string.activate_error_offline)
        state.activateError == ActivateError.AUTH_FAILED ->
            stringResource(R.string.activate_auth_failed)
        state.activateError == ActivateError.GENERIC ->
            stringResource(R.string.activate_error_generic)
        else -> null
    }

    val buttonEnabled = !state.isActivating && state.lockoutRemainingSec <= 0

    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("activate_screen"),
    ) { sidePadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .imePadding(),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = LodgeDimens.contentMaxWidth)
                    .fillMaxWidth()
                    .padding(horizontal = sidePadding, vertical = LodgeDimens.sectionGap),
                verticalArrangement = Arrangement.spacedBy(LodgeDimens.sectionGap),
            ) {
                LodgeBrandHeader()

                if (!state.network.isOnline) {
                    OfflineStrip()
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = stringResource(R.string.activate_title),
                        style = MaterialTheme.typography.headlineLarge,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                    Text(
                        text = stringResource(R.string.activate_subtitle),
                        style = MaterialTheme.typography.bodyLarge,
                        color = LodgeTheme.colors.muted,
                    )
                }

                LodgeCard {
                    OutlinedTextField(
                        value = state.phoneInput,
                        onValueChange = onPhoneChange,
                        label = { Text(stringResource(R.string.activate_phone_label)) },
                        placeholder = { Text(stringResource(R.string.activate_phone_hint)) },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Outlined.Phone,
                                contentDescription = null,
                            )
                        },
                        singleLine = true,
                        enabled = buttonEnabled,
                        shape = RoundedCornerShape(LodgeDimens.inputRadius),
                        colors = lodgeTextFieldColors(),
                        textStyle = MaterialTheme.typography.bodyLarge,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Phone,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("activate_phone_input"),
                    )

                    OutlinedTextField(
                        value = state.codeInput,
                        onValueChange = onCodeChange,
                        label = { Text(stringResource(R.string.activate_code_label)) },
                        placeholder = {
                            Text(
                                text = stringResource(R.string.activate_code_hint),
                                style = LodgeAccessCodeStyle,
                            )
                        },
                        supportingText = {
                            Text(
                                text = stringResource(R.string.activate_code_helper),
                                color = LodgeTheme.colors.muted,
                            )
                        },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Outlined.Key,
                                contentDescription = null,
                            )
                        },
                        singleLine = true,
                        enabled = buttonEnabled,
                        shape = RoundedCornerShape(LodgeDimens.inputRadius),
                        colors = lodgeTextFieldColors(),
                        textStyle = LodgeAccessCodeStyle,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Characters,
                            keyboardType = KeyboardType.Ascii,
                            imeAction = ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = { if (buttonEnabled) onActivateClick() },
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("activate_code_input"),
                    )

                    if (errorText != null) {
                        val (bg, fg, border) = rememberToneColors(LodgeBadgeTone.DANGER)
                        Surface(
                            color = bg,
                            shape = RoundedCornerShape(LodgeDimens.inputRadius),
                            border = BorderStroke(1.dp, border),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = errorText,
                                style = MaterialTheme.typography.bodyMedium,
                                color = fg,
                                modifier = Modifier
                                    .padding(14.dp)
                                    .testTag("activate_error_text"),
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(4.dp))

                    LodgePrimaryButton(
                        text = if (state.isActivating) {
                            stringResource(R.string.activate_checking)
                        } else {
                            stringResource(R.string.activate_button)
                        },
                        onClick = onActivateClick,
                        enabled = buttonEnabled,
                        isLoading = state.isActivating,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("activate_button"),
                    )
                }
            }
        }
    }
}
