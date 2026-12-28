package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.example.R
import com.magvig.lodgelink.core.Contract
import com.magvig.lodgelink.ui.components.LodgeBadgeTone
import com.magvig.lodgelink.ui.components.LodgeBrandHeader
import com.magvig.lodgelink.ui.components.LodgeCard
import com.magvig.lodgelink.ui.components.LodgeEyebrow
import com.magvig.lodgelink.ui.components.LodgeStatusBadge
import com.magvig.lodgelink.ui.components.LodgeTintedIcon
import com.magvig.lodgelink.ui.components.OfflineStrip
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeTheme
import com.magvig.lodgelink.ui.viewmodel.LodgeUiState
import java.text.DateFormat
import java.util.Date

@Composable
fun WaitingScreen(
    state: LodgeUiState,
    modifier: Modifier = Modifier,
) {
    val hotelTitle = state.hotelName.ifBlank { stringResource(R.string.default_hotel_name) }
    val checkInFormatted = remember(state.stay?.checkInAtMs) {
        val ms = state.stay?.checkInAtMs ?: 0L
        if (ms > 0L) {
            DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(ms))
        } else {
            "—"
        }
    }
    val countdown = Contract.formatCountdown(state.countdownMs)

    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("waiting_screen"),
    ) { sidePadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState()),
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
                LodgeBrandHeader(subtitle = hotelTitle)

                if (!state.network.isOnline) {
                    OfflineStrip()
                }

                LodgeCard(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(LodgeDimens.verticalGap),
                ) {
                    LodgeTintedIcon(
                        icon = Icons.Outlined.Schedule,
                        contentDescription = stringResource(R.string.cd_waiting_icon),
                        tone = LodgeBadgeTone.ACCENT,
                    )

                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        LodgeEyebrow(text = hotelTitle)
                        Text(
                            text = stringResource(R.string.waiting_title),
                            style = MaterialTheme.typography.headlineLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                            textAlign = TextAlign.Center,
                        )
                    }

                    Text(
                        text = stringResource(R.string.waiting_message, checkInFormatted),
                        style = MaterialTheme.typography.bodyLarge,
                        color = LodgeTheme.colors.muted,
                        textAlign = TextAlign.Center,
                    )

                    Text(
                        text = stringResource(R.string.waiting_starts_in, countdown),
                        style = MaterialTheme.typography.titleLarge.copy(
                            fontFeatureSettings = "tnum",
                        ),
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                    )

                    if (!state.stay?.guestName.isNullOrBlank()) {
                        val roomText = state.stay?.roomNumber?.takeIf { it.isNotBlank() }
                            ?.let { stringResource(R.string.room_label_format, it) }
                            ?: stringResource(R.string.room_unassigned)
                        Text(
                            text = "${state.stay?.guestName.orEmpty()} · $roomText",
                            style = MaterialTheme.typography.bodyMedium,
                            color = LodgeTheme.colors.muted,
                            textAlign = TextAlign.Center,
                        )
                    }

                    if (!state.clockState.verified) {
                        LodgeStatusBadge(
                            text = stringResource(R.string.clock_not_verified),
                            tone = LodgeBadgeTone.WARNING,
                            leadingIcon = Icons.Outlined.Schedule,
                            leadingIconContentDescription = stringResource(R.string.cd_clock_warning),
                        )
                    }
                }

                Text(
                    text = stringResource(R.string.waiting_note),
                    style = MaterialTheme.typography.bodyMedium,
                    color = LodgeTheme.colors.muted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }
        }
    }
}
