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
import com.lodgelink.guest.ui.components.LodgeTextAction
import com.lodgelink.guest.ui.components.LodgeTintedIconBox
import com.lodgelink.guest.ui.components.StayDateTimeFormatter
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme

/**
 * Shown when the server answers 403 NOT_YET_CHECKED_IN (before the check-in time).
 * The stay window is server-authoritative; this screen only reports it.
 */
@Composable
fun StayNotStartedScreen(
    checkInAtMillis: Long?,
    onTryAgain: () -> Unit,
    onEnterDifferentCode: () -> Unit,
    onOpenDev: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    LodgeScreenLayout(modifier = modifier) {
        LodgeBrandHeader(subtitle = "Your stay")

        Spacer(modifier = Modifier.weight(1f))

        LodgeCard(
            modifier = Modifier.testTag("stay_not_started_card")
        ) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                LodgeTintedIconBox(
                    iconResId = R.drawable.ic_lucide_clock,
                    tone = BannerTone.WARNING,
                    boxSize = 48.dp,
                    iconSize = 20.dp
                )

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Your stay has not started yet.",
                        style = MaterialTheme.typography.headlineLarge,
                        color = LodgeColors.Ink
                    )
                    Text(
                        text = if (checkInAtMillis != null) {
                            "It begins on ${StayDateTimeFormatter.formatValidTill(checkInAtMillis)}."
                        } else {
                            "It begins soon. Please ask reception."
                        },
                        style = MaterialTheme.typography.titleLarge,
                        color = LodgeColors.Ink,
                        modifier = Modifier.testTag("stay_not_started_time")
                    )
                }
            }
        }

        Spacer(modifier = Modifier.weight(1f))
        Spacer(modifier = Modifier.height(24.dp))

        LodgePrimaryButton(
            text = "Try again",
            iconResId = R.drawable.ic_lucide_refresh_cw,
            onClick = onTryAgain,
            testTag = "stay_not_started_try_again_button"
        )

        LodgeTextAction(
            text = "Enter a different code",
            onClick = onEnterDifferentCode,
            color = LodgeColors.Ink,
            testTag = "stay_not_started_enter_code_button"
        )

        LodgeDevFooter(onOpenDev = onOpenDev)
        Spacer(modifier = Modifier.height(4.dp))
    }
}

@Preview(showBackground = true, name = "StayNotStarted Light")
@Composable
private fun StayNotStartedLightPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.LIGHT) {
        StayNotStartedScreen(
            checkInAtMillis = 1_700_000_000_000L,
            onTryAgain = {},
            onEnterDifferentCode = {}
        )
    }
}

@Preview(showBackground = true, name = "StayNotStarted Dark")
@Composable
private fun StayNotStartedDarkPreview() {
    LodgeLinkTheme(themeMode = ThemeMode.DARK) {
        StayNotStartedScreen(
            checkInAtMillis = null,
            onTryAgain = {},
            onEnterDifferentCode = {}
        )
    }
}
