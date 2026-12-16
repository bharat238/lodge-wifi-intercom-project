package com.lodgelink.guest.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

@Immutable
data class LodgeColorPalette(
    val background: Color,
    val surface: Color,
    val surfaceVariant: Color,
    val border: Color,
    val ink: Color,
    val muted: Color,
    val primary: Color,
    val onPrimary: Color,
    val primaryContainer: Color,
    val accent: Color,
    val success: Color,
    val successContainer: Color,
    val warning: Color,
    val warningContainer: Color,
    val danger: Color,
    val onDanger: Color,
    val dangerContainer: Color,
    val brandBadge: Color,
    val isDark: Boolean
)

val LightLodgePalette = LodgeColorPalette(
    background = Color(0xFFF9F8F6),
    surface = Color(0xFFFFFFFF),
    surfaceVariant = Color(0xFFF1EFEA),
    border = Color(0xFFE5E1D8),
    ink = Color(0xFF141413),
    muted = Color(0xFF6E6A63),
    primary = Color(0xFF141413),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFEAE7E0),
    accent = Color(0xFF8C7355),
    success = Color(0xFF2E6F40),
    successContainer = Color(0xFFEBF5EE),
    warning = Color(0xFFA16207),
    warningContainer = Color(0xFFFEF9C3),
    danger = Color(0xFFB91C1C),
    onDanger = Color(0xFFFFFFFF),
    dangerContainer = Color(0xFFFEE2E2),
    brandBadge = Color(0xFF0E0F11),
    isDark = false
)

val DarkLodgePalette = LodgeColorPalette(
    background = Color(0xFF0E0F11),
    surface = Color(0xFF17191C),
    surfaceVariant = Color(0xFF202328),
    border = Color(0xFF2A2D34),
    ink = Color(0xFFF4F2EE),
    muted = Color(0xFF8E929B),
    primary = Color(0xFFF4F2EE),
    onPrimary = Color(0xFF0E0F11),
    primaryContainer = Color(0xFF24272D),
    accent = Color(0xFFC8A97E),
    success = Color(0xFF7CA982),
    successContainer = Color(0xFF162219),
    warning = Color(0xFFD4A373),
    warningContainer = Color(0xFF261E14),
    danger = Color(0xFFD47575),
    onDanger = Color(0xFF0E0F11),
    dangerContainer = Color(0xFF281617),
    brandBadge = Color(0xFF0E0F11),
    isDark = true
)

val LocalLodgeColors = staticCompositionLocalOf { LightLodgePalette }

object LodgeColors {
    val current: LodgeColorPalette
        @Composable
        @ReadOnlyComposable
        get() = LocalLodgeColors.current

    val Background: Color
        @Composable @ReadOnlyComposable get() = current.background

    val Surface: Color
        @Composable @ReadOnlyComposable get() = current.surface

    val SurfaceVariant: Color
        @Composable @ReadOnlyComposable get() = current.surfaceVariant

    val Border: Color
        @Composable @ReadOnlyComposable get() = current.border

    val Ink: Color
        @Composable @ReadOnlyComposable get() = current.ink

    val Muted: Color
        @Composable @ReadOnlyComposable get() = current.muted

    val Primary: Color
        @Composable @ReadOnlyComposable get() = current.primary

    val OnPrimary: Color
        @Composable @ReadOnlyComposable get() = current.onPrimary

    val PrimaryContainer: Color
        @Composable @ReadOnlyComposable get() = current.primaryContainer

    val Accent: Color
        @Composable @ReadOnlyComposable get() = current.accent

    val Success: Color
        @Composable @ReadOnlyComposable get() = current.success

    val SuccessContainer: Color
        @Composable @ReadOnlyComposable get() = current.successContainer

    val Warning: Color
        @Composable @ReadOnlyComposable get() = current.warning

    val WarningContainer: Color
        @Composable @ReadOnlyComposable get() = current.warningContainer

    val Danger: Color
        @Composable @ReadOnlyComposable get() = current.danger

    val OnDanger: Color
        @Composable @ReadOnlyComposable get() = current.onDanger

    val DangerContainer: Color
        @Composable @ReadOnlyComposable get() = current.dangerContainer

    val BrandBadge: Color
        @Composable @ReadOnlyComposable get() = current.brandBadge
}
