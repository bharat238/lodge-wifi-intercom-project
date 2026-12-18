package com.lodgelink.guest.ui.dev

import androidx.compose.runtime.Composable
import com.lodgelink.guest.model.ThemeMode
import com.lodgelink.guest.ui.LodgeViewModel

/**
 * Release no-op counterpart of the developer menu. The real sheet lives in src/debug.
 */
@Suppress("UNUSED_PARAMETER")
@Composable
fun DevMenuSheet(
    viewModel: LodgeViewModel,
    isOffline: Boolean,
    currentThemeMode: ThemeMode,
    useMockSandbox: Boolean,
    currentBaseUrl: String,
    onDismiss: () -> Unit
) {
    // No-op in release builds.
}
