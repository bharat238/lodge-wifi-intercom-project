package com.magvig.lodgelink.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import com.magvig.lodgelink.ui.components.LodgeTintedIcon
import com.magvig.lodgelink.ui.components.responsiveSidePadding
import com.magvig.lodgelink.ui.theme.LodgeAccessCodeStyle
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeTheme

@Composable
fun NotConfiguredScreen(
    projectId: String,
    modifier: Modifier = Modifier,
) {
    responsiveSidePadding(
        modifier = modifier
            .fillMaxSize()
            .testTag("not_configured_screen"),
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
                LodgeBrandHeader()

                LodgeCard(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(LodgeDimens.verticalGap),
                ) {
                    LodgeTintedIcon(
                        icon = Icons.Outlined.Settings,
                        contentDescription = stringResource(R.string.not_configured_title),
                        tone = LodgeBadgeTone.DANGER,
                    )
                    Text(
                        text = stringResource(R.string.not_configured_title),
                        style = MaterialTheme.typography.headlineLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                    )
                    Text(
                        text = stringResource(R.string.not_configured_body),
                        style = MaterialTheme.typography.bodyLarge,
                        color = LodgeTheme.colors.muted,
                        textAlign = TextAlign.Center,
                    )
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(LodgeDimens.inputRadius),
                        border = BorderStroke(1.dp, LodgeTheme.colors.border),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = stringResource(R.string.not_configured_detail, projectId),
                            style = LodgeAccessCodeStyle.copy(fontSize = MaterialTheme.typography.bodyMedium.fontSize),
                            color = LodgeTheme.colors.muted,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}
