package com.lodgelink.guest.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.lodgelink.guest.R
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.components.BannerTone
import com.lodgelink.guest.ui.components.LodgeBrandHeader
import com.lodgelink.guest.ui.components.LodgeCard
import com.lodgelink.guest.ui.components.LodgeDevFooter
import com.lodgelink.guest.ui.components.LodgePrimaryButton
import com.lodgelink.guest.ui.components.LodgeScreenLayout
import com.lodgelink.guest.ui.components.LodgeTintedIconBox
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme

@Composable
fun StayEndedScreen(
    onActivateNewStay: () -> Unit,
    onOpenDev: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    LodgeScreenLayout(modifier = modifier) {
        LodgeBrandHeader(subtitle = "Stay ended")

        Spacer(modifier = Modifier.weight(1f))

        LodgeCard(
            modifier = Modifier.testTag("stay_ended_card")
        ) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                LodgeTintedIconBox(
                    iconResId = R.drawable.ic_lucide_check,
                    tone = BannerTone.SUCCESS,
                    boxSize = 48.dp,
                    iconSize = 20.dp
                )

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Thank you for visiting",
                        style = MaterialTheme.typography.headlineLarge,
                        color = LodgeColors.Ink
                    )
                    Text(
                        text = "Your stay has ended.",
                        style = MaterialTheme.typography.titleLarge,
                        color = LodgeColors.Ink
                    )
                    Text(
                        text = "To use this app again, please visit us again.",
                        style = MaterialTheme.typography.bodyLarge,
                        color = LodgeColors.Muted
                    )
                }
            }
        }

        Spacer(modifier = Modifier.weight(1f))
        Spacer(modifier = Modifier.height(24.dp))

        LodgePrimaryButton(
            text = "Activate new stay",
            iconResId = R.drawable.ic_lucide_qr_code,
            onClick = onActivateNewStay,
            testTag = "activate_new_stay_button"
        )

        LodgeDevFooter(onOpenDev = onOpenDev)
        Spacer(modifier = Modifier.height(4.dp))
    }
}

@Preview(showBackground = true, name = "StayEnded Light")
@Composable
private fun StayEndedLightPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.LIGHT) {
        StayEndedScreen(
            onActivateNewStay = {}
        )
    }
}

@Preview(showBackground = true, name = "StayEnded Dark")
@Composable
private fun StayEndedDarkPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.DARK) {
        StayEndedScreen(
            onActivateNewStay = {}
        )
    }
}
