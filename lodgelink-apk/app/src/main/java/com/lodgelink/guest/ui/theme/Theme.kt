package com.lodgelink.guest.ui.theme

import android.graphics.Color as AndroidColor
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.lodgelink.guest.model.ThemeMode

val LodgeShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = RoundedCornerShape(24.dp)
)

private val LodgeLightColorScheme = lightColorScheme(
    primary = LightLodgePalette.primary,
    onPrimary = LightLodgePalette.onPrimary,
    primaryContainer = LightLodgePalette.primaryContainer,
    onPrimaryContainer = LightLodgePalette.ink,
    secondary = LightLodgePalette.accent,
    onSecondary = LightLodgePalette.onPrimary,
    background = LightLodgePalette.background,
    onBackground = LightLodgePalette.ink,
    surface = LightLodgePalette.surface,
    onSurface = LightLodgePalette.ink,
    surfaceVariant = LightLodgePalette.surfaceVariant,
    onSurfaceVariant = LightLodgePalette.muted,
    outline = LightLodgePalette.border,
    outlineVariant = LightLodgePalette.border,
    error = LightLodgePalette.danger,
    onError = LightLodgePalette.onDanger,
    errorContainer = LightLodgePalette.dangerContainer,
    onErrorContainer = LightLodgePalette.danger
)

private val LodgeDarkColorScheme = darkColorScheme(
    primary = DarkLodgePalette.primary,
    onPrimary = DarkLodgePalette.onPrimary,
    primaryContainer = DarkLodgePalette.primaryContainer,
    onPrimaryContainer = DarkLodgePalette.ink,
    secondary = DarkLodgePalette.accent,
    onSecondary = DarkLodgePalette.onPrimary,
    background = DarkLodgePalette.background,
    onBackground = DarkLodgePalette.ink,
    surface = DarkLodgePalette.surface,
    onSurface = DarkLodgePalette.ink,
    surfaceVariant = DarkLodgePalette.surfaceVariant,
    onSurfaceVariant = DarkLodgePalette.muted,
    outline = DarkLodgePalette.border,
    outlineVariant = DarkLodgePalette.border,
    error = DarkLodgePalette.danger,
    onError = DarkLodgePalette.onDanger,
    errorContainer = DarkLodgePalette.dangerContainer,
    onErrorContainer = DarkLodgePalette.danger
)

@Composable
fun LodgeLinkTheme(
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    content: @Composable () -> Unit
) {
    val darkTheme = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }

    val activity = LocalContext.current as? ComponentActivity
    DisposableEffect(activity, darkTheme) {
        activity?.enableEdgeToEdge(
            statusBarStyle = if (darkTheme) {
                SystemBarStyle.dark(AndroidColor.TRANSPARENT)
            } else {
                SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
            },
            navigationBarStyle = if (darkTheme) {
                SystemBarStyle.dark(AndroidColor.TRANSPARENT)
            } else {
                SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
            }
        )
        onDispose {}
    }

    val palette = if (darkTheme) DarkLodgePalette else LightLodgePalette
    val colorScheme = if (darkTheme) LodgeDarkColorScheme else LodgeLightColorScheme

    CompositionLocalProvider(LocalLodgeColors provides palette) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = LodgeTypography,
            shapes = LodgeShapes,
            content = content
        )
    }
}
