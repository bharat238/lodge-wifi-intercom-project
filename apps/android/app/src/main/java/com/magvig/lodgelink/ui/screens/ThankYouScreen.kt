package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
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
import com.magvig.lodgelink.ui.components.LodgeEyebrow
import com.magvig.lodgelink.ui.components.LodgeTintedIcon
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeDimens

/**
 * Ended / cancelled stay screen.
 * Per contract: shows only the exact thank-you text and the hotel name, centered, with no buttons.
 */
@Composable
fun ThankYouScreen(
    hotelName: String,
    modifier: Modifier = Modifier,
) {
    val displayHotel = hotelName.ifBlank { stringResource(R.string.default_hotel_name) }
    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("thank_you_screen"),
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
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(LodgeDimens.verticalGap),
                ) {
                    LodgeTintedIcon(
                        icon = Icons.Outlined.CheckCircle,
                        contentDescription = stringResource(R.string.cd_thank_you_icon),
                        tone = LodgeBadgeTone.SUCCESS,
                    )
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        LodgeEyebrow(text = displayHotel)
                        Text(
                            text = stringResource(R.string.thank_you_exact),
                            style = MaterialTheme.typography.headlineLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}
