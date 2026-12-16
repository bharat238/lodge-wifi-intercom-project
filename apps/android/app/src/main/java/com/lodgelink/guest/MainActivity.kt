package com.lodgelink.guest

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.lodgelink.guest.data.LodgeDefaults
import com.lodgelink.guest.model.AppScreen
import com.lodgelink.guest.model.HomeUiState
import com.lodgelink.guest.ui.LodgeViewModel
import com.lodgelink.guest.ui.dev.DevMenuSheet
import com.lodgelink.guest.ui.screens.ActivationScreen
import com.lodgelink.guest.ui.screens.CallingScreen
import com.lodgelink.guest.ui.screens.HomeScreen
import com.lodgelink.guest.ui.screens.InCallScreen
import com.lodgelink.guest.ui.screens.QrScannerScreen
import com.lodgelink.guest.ui.screens.StayEndedScreen
import com.lodgelink.guest.ui.screens.StayNotStartedScreen
import com.lodgelink.guest.ui.theme.LodgeColors
import com.lodgelink.guest.ui.theme.LodgeLinkTheme

class MainActivity : ComponentActivity() {

    private val viewModel: LodgeViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        if (savedInstanceState == null) {
            viewModel.onDeepLinkIntent(intent?.data)
        }

        setContent {
            val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
            LodgeLinkTheme(themeMode = themeMode) {
                LodgeLinkRoot(viewModel = viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        viewModel.onDeepLinkIntent(intent.data)
    }
}

@Composable
private fun LodgeLinkRoot(viewModel: LodgeViewModel) {
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                viewModel.onAppResumed()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    val screen by viewModel.screen.collectAsStateWithLifecycle()
    val codeInput by viewModel.codeInput.collectAsStateWithLifecycle()
    val activationUiState by viewModel.activationUiState.collectAsStateWithLifecycle()
    val cameraDeniedMessage by viewModel.cameraPermissionDeniedMessage.collectAsStateWithLifecycle()
    val showQrScanner by viewModel.showQrScanner.collectAsStateWithLifecycle()
    val homeUiState by viewModel.homeUiState.collectAsStateWithLifecycle()
    val callUiState by viewModel.callUiState.collectAsStateWithLifecycle()
    val homeCallError by viewModel.homeCallError.collectAsStateWithLifecycle()
    val isOffline by viewModel.isOffline.collectAsStateWithLifecycle()
    val isCallMinimized by viewModel.isCallMinimized.collectAsStateWithLifecycle()
    val callbackRequested by viewModel.callbackRequested.collectAsStateWithLifecycle()
    val checkoutWarningDismissed by viewModel.checkoutWarningDismissed.collectAsStateWithLifecycle()
    val lodgeInfo by viewModel.lodgeInfo.collectAsStateWithLifecycle()
    val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
    val currentTimeMillis by viewModel.currentTimeMillis.collectAsStateWithLifecycle()
    val notYetCheckedInCheckInAt by viewModel.notYetCheckedInCheckInAt.collectAsStateWithLifecycle()
    val useMockSandbox by viewModel.debugUseMockSandbox.collectAsStateWithLifecycle()
    val debugBaseUrl by viewModel.debugBaseUrl.collectAsStateWithLifecycle()

    var showDevSheet by remember { mutableStateOf(false) }
    val openDevAction: (() -> Unit)? = if (BuildConfig.DEBUG) {
        { showDevSheet = true }
    } else {
        null
    }

    val activeWifiSsid = (homeUiState as? HomeUiState.Ready)?.session?.wifiSsid
        ?: LodgeDefaults.DEFAULT_WIFI_SSID

    Box(modifier = Modifier.fillMaxSize()) {
        if (showQrScanner && screen == AppScreen.Activation) {
            QrScannerScreen(
                onQrDecoded = viewModel::onQrCodeScanned,
                onClose = viewModel::dismissQrScanner
            )
        } else {
            Scaffold(
                containerColor = LodgeColors.Background,
                contentWindowInsets = WindowInsets.safeDrawing
            ) { innerPadding ->
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                        .consumeWindowInsets(innerPadding)
                ) {
                    AnimatedContent(
                        targetState = screen,
                        transitionSpec = {
                            fadeIn(animationSpec = tween(220)) togetherWith fadeOut(animationSpec = tween(180))
                        },
                        label = "screen_transition"
                    ) { targetScreen ->
                        when (targetScreen) {
                            AppScreen.Activation -> {
                                ActivationScreen(
                                    codeInput = codeInput,
                                    uiState = activationUiState,
                                    cameraPermissionDeniedMessage = cameraDeniedMessage,
                                    onCodeChanged = viewModel::onCodeChanged,
                                    onContinue = { viewModel.submitActivationCode() },
                                    onClearError = viewModel::clearActivationError,
                                    onScanQrClicked = viewModel::onScanQrClicked,
                                    onCameraPermissionResult = viewModel::onCameraPermissionResult,
                                    onOpenDev = openDevAction
                                )
                            }

                            AppScreen.Home -> {
                                HomeScreen(
                                    uiState = homeUiState,
                                    lodgeInfo = lodgeInfo,
                                    currentTimeMillis = currentTimeMillis,
                                    checkoutWarningDismissed = checkoutWarningDismissed,
                                    callbackRequested = callbackRequested,
                                    homeCallError = homeCallError,
                                    callUiState = callUiState,
                                    isCallMinimized = isCallMinimized,
                                    onCallReception = viewModel::startReceptionCall,
                                    onMicrophonePermissionResult = viewModel::onMicrophonePermissionResult,
                                    onQuickRequest = viewModel::submitQuickRequest,
                                    onDismissCheckoutWarning = viewModel::dismissCheckoutWarning,
                                    onDismissCallbackBanner = viewModel::dismissCallbackBanner,
                                    onRetryRefresh = viewModel::refreshStayStatus,
                                    onGoToActivation = { viewModel.devGoToActivation(resetAll = false) },
                                    onDismissStayExtended = viewModel::dismissStayExtendedNotice,
                                    onDismissCallEnded = viewModel::dismissCallEndedNotice,
                                    onDismissCallError = viewModel::dismissHomeCallError,
                                    onSignOutConfirmed = viewModel::signOut,
                                    onRestoreCall = viewModel::restoreMinimizedCall,
                                    onToggleMute = viewModel::toggleMute,
                                    onEndCall = viewModel::endActiveCall,
                                    onOpenDev = openDevAction
                                )
                            }

                            AppScreen.Calling -> {
                                CallingScreen(
                                    callUiState = callUiState,
                                    wifiSsid = activeWifiSsid,
                                    onMinimizeCall = viewModel::minimizeCall,
                                    onCancelCall = viewModel::cancelOutgoingCall,
                                    onRetryCall = viewModel::startReceptionCall,
                                    onRequestCallback = viewModel::requestCallbackFromCallError,
                                    onMicPermissionResult = viewModel::onMicrophonePermissionResult,
                                    onBackHome = viewModel::returnHomeFromCallError,
                                    onOpenDev = openDevAction
                                )
                            }

                            AppScreen.InCall -> {
                                InCallScreen(
                                    callUiState = callUiState,
                                    onMinimizeCall = viewModel::minimizeCall,
                                    onToggleMute = viewModel::toggleMute,
                                    onToggleSpeaker = viewModel::toggleSpeaker,
                                    onEndCall = viewModel::endActiveCall,
                                    onOpenDev = openDevAction
                                )
                            }

                            AppScreen.StayEnded -> {
                                StayEndedScreen(
                                    onActivateNewStay = viewModel::activateNewStayFromEnded,
                                    onOpenDev = openDevAction
                                )
                            }

                            AppScreen.NotYetCheckedIn -> {
                                StayNotStartedScreen(
                                    checkInAtMillis = notYetCheckedInCheckInAt,
                                    onTryAgain = viewModel::retryStayStartCheck,
                                    onEnterDifferentCode = viewModel::goToActivationFromNotYet,
                                    onOpenDev = openDevAction
                                )
                            }
                        }
                    }
                }
            }
        }

        if (BuildConfig.DEBUG && showDevSheet) {
            DevMenuSheet(
                viewModel = viewModel,
                isOffline = isOffline,
                currentThemeMode = themeMode,
                useMockSandbox = useMockSandbox,
                currentBaseUrl = debugBaseUrl,
                onDismiss = { showDevSheet = false }
            )
        }
    }
}
