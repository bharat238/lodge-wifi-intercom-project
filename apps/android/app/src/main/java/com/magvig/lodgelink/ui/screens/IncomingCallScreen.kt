package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.example.R
import com.magvig.lodgelink.ui.components.LodgeBadgeTone
import com.magvig.lodgelink.ui.components.LodgeBrandHeader
import com.magvig.lodgelink.ui.components.LodgeCard
import com.magvig.lodgelink.ui.components.LodgePrimaryButton
import com.magvig.lodgelink.ui.components.LodgeStatusBadge
import com.magvig.lodgelink.ui.components.LodgeTintedIcon
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeTheme

@Composable
fun IncomingCallScreen(
    hotelName: String,
    onAnswer: () -> Unit,
    onDecline: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val displayHotel = hotelName.ifBlank { stringResource(R.string.default_hotel_name) }

    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("incoming_call_screen"),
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
                    borderColor = LodgeTheme.colors.accent,
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(LodgeDimens.verticalGap),
                ) {
                    LodgeTintedIcon(
                        icon = Icons.Filled.Call,
                        contentDescription = stringResource(R.string.cd_phone_icon),
                        tone = LodgeBadgeTone.ACCENT,
                    )

                    Text(
                        text = displayHotel,
                        style = MaterialTheme.typography.headlineLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                    )

                    LodgeStatusBadge(
                        text = stringResource(R.string.incoming_call_label),
                        tone = LodgeBadgeTone.ACCENT,
                    )

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        LodgePrimaryButton(
                            text = stringResource(R.string.incoming_call_decline),
                            onClick = onDecline,
                            leadingIcon = Icons.Filled.CallEnd,
                            leadingIconContentDescription = stringResource(R.string.cd_decline_call),
                            containerColor = LodgeTheme.colors.danger,
                            contentColor = LodgeTheme.colors.onDanger,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("incoming_decline_button"),
                        )

                        LodgePrimaryButton(
                            text = stringResource(R.string.incoming_call_answer),
                            onClick = onAnswer,
                            leadingIcon = Icons.Filled.Call,
                            leadingIconContentDescription = stringResource(R.string.cd_answer_call),
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("incoming_answer_button"),
                        )
                    }
                }
            }
        }
    }
}
