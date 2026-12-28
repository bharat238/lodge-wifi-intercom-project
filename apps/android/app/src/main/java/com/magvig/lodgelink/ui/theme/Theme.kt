package com.magvig.lodgelink.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat

@Immutable
data class LodgeColors(
    val border: Color,
    val muted: Color,
    val accent: Color,
    val success: Color,
    val successContainer: Color,
    val warning: Color,
    val warningContainer: Color,
    val danger: Color,
    val dangerContainer: Color,
    val onDanger: Color,
    val brandBadge: Color,
)

private val LightLodgeColors = LodgeColors(
    border = LightBorder,
    muted = LightMuted,
    accent = LightAccent,
    success = LightSuccess,
    successContainer = LightSuccessContainer,
    warning = LightWarning,
    warningContainer = LightWarningContainer,
    danger = LightDanger,
    dangerContainer = LightDangerContainer,
    onDanger = LightOnDanger,
    brandBadge = BrandBadgeColor,
)

private val DarkLodgeColors = LodgeColors(
    border = DarkBorder,
    muted = DarkMuted,
    accent = DarkAccent,
    success = DarkSuccess,
    successContainer = DarkSuccessContainer,
    warning = DarkWarning,
    warningContainer = DarkWarningContainer,
    danger = DarkDanger,
    dangerContainer = DarkDangerContainer,
    onDanger = DarkOnDanger,
    brandBadge = BrandBadgeColor,
)

private val LocalLodgeColors = staticCompositionLocalOf { LightLodgeColors }

object LodgeTheme {
    val colors: LodgeColors
        @Composable
        @ReadOnlyComposable
        get() = LocalLodgeColors.current
}

object LodgeDimens {
    val contentMaxWidth = 560.dp
    val sidePaddingCompact = 20.dp
    val sidePaddingWide = 32.dp
    val cardPadding = 20.dp
    val verticalGap = 16.dp
    val sectionGap = 24.dp
    val cardRadius = 18.dp
    val inputRadius = 12.dp
    val tileRadius = 16.dp
    val primaryButtonMinHeight = 54.dp
    val secondaryButtonMinHeight = 50.dp
    val tileMinHeight = 68.dp
    val tintedIconSize = 56.dp
    val brandBadgeSize = 40.dp
    val brandBadgeRadius = 12.dp
}

private val LodgeLightColorScheme = lightColorScheme(
    primary = LightPrimary,
    onPrimary = LightOnPrimary,
    primaryContainer = LightPrimaryContainer,
    onPrimaryContainer = LightInk,
    secondary = LightAccent,
    onSecondary = LightOnPrimary,
    secondaryContainer = LightSuccessContainer,
    onSecondaryContainer = LightSuccess,
    tertiary = LightWarning,
    onTertiary = LightOnPrimary,
    tertiaryContainer = LightWarningContainer,
    onTertiaryContainer = LightWarning,
    background = LightBackground,
    onBackground = LightInk,
    surface = LightSurface,
    onSurface = LightInk,
    surfaceVariant = LightSurfaceVariant,
    onSurfaceVariant = LightMuted,
    outline = LightBorder,
    outlineVariant = LightBorder,
    error = LightDanger,
    onError = LightOnDanger,
    errorContainer = LightDangerContainer,
    onErrorContainer = LightDanger,
)

private val LodgeDarkColorScheme = darkColorScheme(
    primary = DarkPrimary,
    onPrimary = DarkOnPrimary,
    primaryContainer = DarkPrimaryContainer,
    onPrimaryContainer = DarkInk,
    secondary = DarkAccent,
    onSecondary = DarkOnPrimary,
    secondaryContainer = DarkSuccessContainer,
    onSecondaryContainer = DarkSuccess,
    tertiary = DarkWarning,
    onTertiary = DarkOnPrimary,
    tertiaryContainer = DarkWarningContainer,
    onTertiaryContainer = DarkWarning,
    background = DarkBackground,
    onBackground = DarkInk,
    surface = DarkSurface,
    onSurface = DarkInk,
    surfaceVariant = DarkSurfaceVariant,
    onSurfaceVariant = DarkMuted,
    outline = DarkBorder,
    outlineVariant = DarkBorder,
    error = DarkDanger,
    onError = DarkOnDanger,
    errorContainer = DarkDangerContainer,
    onErrorContainer = DarkDanger,
)

private val LodgeShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = CircleShape,
)

@Composable
fun LodgeLinkTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colorScheme = if (darkTheme) LodgeDarkColorScheme else LodgeLightColorScheme
    val lodgeColors = if (darkTheme) DarkLodgeColors else LightLodgeColors

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            val controller = WindowCompat.getInsetsController(window, view)
            controller.isAppearanceLightStatusBars = !darkTheme
            controller.isAppearanceLightNavigationBars = !darkTheme
        }
    }

    CompositionLocalProvider(LocalLodgeColors provides lodgeColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = LodgeTypography,
            shapes = LodgeShapes,
            content = content,
        )
    }
}
