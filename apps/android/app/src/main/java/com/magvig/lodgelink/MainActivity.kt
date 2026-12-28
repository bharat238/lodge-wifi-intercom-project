package com.magvig.lodgelink

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.R
import com.magvig.lodgelink.call.CallUiPhase
import com.magvig.lodgelink.service.NotificationHelper
import com.magvig.lodgelink.ui.screens.ActivateScreen
import com.magvig.lodgelink.ui.screens.HomeScreen
import com.magvig.lodgelink.ui.screens.InCallScreen
import com.magvig.lodgelink.ui.screens.IncomingCallScreen
import com.magvig.lodgelink.ui.screens.NotConfiguredScreen
import com.magvig.lodgelink.ui.screens.ThankYouScreen
import com.magvig.lodgelink.ui.screens.WaitingScreen
import com.magvig.lodgelink.ui.components.LodgePrimaryButton
import com.magvig.lodgelink.ui.theme.LodgeDimens
import com.magvig.lodgelink.ui.theme.LodgeLinkTheme
import com.magvig.lodgelink.ui.viewmodel.RootRoute
import com.magvig.lodgelink.ui.viewmodel.StayViewModel

class MainActivity : ComponentActivity() {

    private val viewModel: StayViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleIncomingCallIntent(intent)

        setContent {
            LodgeLinkTheme {
                LodgeLinkRoot(
                    viewModel = viewModel,
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingCallIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        viewModel.onForeground()
    }

    private fun handleIncomingCallIntent(intent: Intent?) {
        val callId = intent?.getStringExtra(NotificationHelper.EXTRA_CALL_ID)
        val autoAnswer = intent?.getBooleanExtra(NotificationHelper.EXTRA_AUTO_ANSWER, false) == true
        if (!callId.isNullOrBlank()) {
            viewModel.handleNotificationCallIntent(callId, autoAnswer)
        }
    }

}

@Composable
private fun LodgeLinkRoot(
    viewModel: StayViewModel,
) {
    val context = LocalContext.current
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    var showMicRationale by remember { mutableStateOf(false) }
    var pendingAnswerAfterMic by remember { mutableStateOf(false) }
    var showNotifRationale by remember { mutableStateOf(false) }
    var showLocationRationale by remember { mutableStateOf(false) }
    var pendingAddWifiAfterLocation by remember { mutableStateOf(false) }
    var hasLocationPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION,
            ) == PackageManager.PERMISSION_GRANTED,
        )
    }

    val micLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            if (pendingAnswerAfterMic) {
                pendingAnswerAfterMic = false
                viewModel.answerIncomingCall()
            } else {
                viewModel.callReception()
            }
        } else {
            pendingAnswerAfterMic = false
        }
    }

    val notifLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { /* Gracefully continue whether granted or denied */ }

    val locationLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        hasLocationPermission = granted
        if (granted) viewModel.onLocationPermissionGranted()
        if (pendingAddWifiAfterLocation) {
            pendingAddWifiAfterLocation = false
            viewModel.approveAndAddWifiSuggestions()
        }
    }

    LaunchedEffect(state.shouldPromptNotifications) {
        if (state.shouldPromptNotifications) {
            viewModel.consumeNotificationPrompt()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val granted = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS,
                ) == PackageManager.PERMISSION_GRANTED
                if (!granted) {
                    showNotifRationale = true
                }
            }
        }
    }

    fun requestMicOrRun(isAnswering: Boolean) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            if (isAnswering) viewModel.answerIncomingCall() else viewModel.callReception()
        } else {
            pendingAnswerAfterMic = isAnswering
            showMicRationale = true
        }
    }

    fun requestLocationThenAddWifiSuggestions() {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED
        hasLocationPermission = granted
        if (granted) {
            viewModel.onLocationPermissionGranted()
            viewModel.approveAndAddWifiSuggestions()
        } else {
            pendingAddWifiAfterLocation = true
            showLocationRationale = true
        }
    }

    val callPhase = state.callState.phase

    Scaffold(
        contentWindowInsets = WindowInsets.safeDrawing,
        containerColor = MaterialTheme.colorScheme.background,
        modifier = Modifier.fillMaxSize(),
    ) { innerPadding ->
        val contentModifier = Modifier
            .fillMaxSize()
            .padding(innerPadding)

        // Active call screens take priority over Home while the stay is active.
        if (state.route == RootRoute.HOME && callPhase == CallUiPhase.INCOMING_RINGING) {
            IncomingCallScreen(
                hotelName = state.callState.hotelName.ifBlank { state.hotelName },
                onAnswer = { requestMicOrRun(isAnswering = true) },
                onDecline = { viewModel.declineIncomingCall() },
                modifier = contentModifier,
            )
        } else if (state.route == RootRoute.HOME &&
            (callPhase == CallUiPhase.OUTGOING_RINGING ||
                callPhase == CallUiPhase.CONNECTING ||
                callPhase == CallUiPhase.CONNECTED ||
                callPhase == CallUiPhase.ENDED)
        ) {
            InCallScreen(
                callState = state.callState,
                durationSec = state.callDurationSec,
                onToggleMute = { viewModel.toggleMute() },
                onToggleSpeaker = { viewModel.toggleSpeaker() },
                onEndCall = { viewModel.hangUpCall() },
                modifier = contentModifier,
            )
        } else {
            when (state.route) {
                RootRoute.NOT_CONFIGURED -> NotConfiguredScreen(
                    projectId = state.placeholderProjectId,
                    modifier = contentModifier,
                )
                RootRoute.LOADING -> Box(
                    modifier = contentModifier,
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator()
                }
                RootRoute.ACTIVATE -> ActivateScreen(
                    state = state,
                    onPhoneChange = viewModel::onPhoneChanged,
                    onCodeChange = viewModel::onCodeChanged,
                    onActivateClick = viewModel::activate,
                    modifier = contentModifier,
                )
                RootRoute.WAITING -> WaitingScreen(
                    state = state,
                    modifier = contentModifier,
                )
                RootRoute.HOME -> HomeScreen(
                    state = state,
                    hasLocationPermission = hasLocationPermission,
                    onApproveWifi = { requestLocationThenAddWifiSuggestions() },
                    onDismissWifiPrePermission = viewModel::dismissWifiPrePermission,
                    onRetryWifi = { requestLocationThenAddWifiSuggestions() },
                    onConnectWifiNow = viewModel::connectFirstWifiNow,
                    onRequestLocationPermission = {
                        pendingAddWifiAfterLocation = false
                        showLocationRationale = true
                    },
                    onSendRequest = viewModel::sendRequest,
                    onCallReception = { requestMicOrRun(isAnswering = false) },
                    modifier = contentModifier,
                )
                RootRoute.THANK_YOU -> ThankYouScreen(
                    hotelName = state.hotelName,
                    modifier = contentModifier,
                )
            }
        }
    }

    if (showMicRationale) {
        AlertDialog(
            onDismissRequest = {
                showMicRationale = false
                pendingAnswerAfterMic = false
            },
            containerColor = MaterialTheme.colorScheme.surface,
            titleContentColor = MaterialTheme.colorScheme.onSurface,
            textContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
            shape = RoundedCornerShape(LodgeDimens.cardRadius),
            tonalElevation = 0.dp,
            title = { Text(stringResource(R.string.mic_rationale_title)) },
            text = { Text(stringResource(R.string.mic_rationale_body)) },
            confirmButton = {
                LodgePrimaryButton(
                    text = stringResource(R.string.allow),
                    onClick = {
                        showMicRationale = false
                        micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    },
                )
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        showMicRationale = false
                        pendingAnswerAfterMic = false
                    },
                ) {
                    Text(
                        text = stringResource(R.string.not_now),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }

    if (showNotifRationale && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        AlertDialog(
            onDismissRequest = { showNotifRationale = false },
            containerColor = MaterialTheme.colorScheme.surface,
            titleContentColor = MaterialTheme.colorScheme.onSurface,
            textContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
            shape = RoundedCornerShape(LodgeDimens.cardRadius),
            tonalElevation = 0.dp,
            title = { Text(stringResource(R.string.notif_rationale_title)) },
            text = { Text(stringResource(R.string.notif_rationale_body)) },
            confirmButton = {
                LodgePrimaryButton(
                    text = stringResource(R.string.allow),
                    onClick = {
                        showNotifRationale = false
                        notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    },
                )
            },
            dismissButton = {
                TextButton(onClick = { showNotifRationale = false }) {
                    Text(
                        text = stringResource(R.string.not_now),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }

    if (showLocationRationale) {
        AlertDialog(
            onDismissRequest = {
                showLocationRationale = false
                if (pendingAddWifiAfterLocation) {
                    pendingAddWifiAfterLocation = false
                    viewModel.approveAndAddWifiSuggestions()
                }
            },
            containerColor = MaterialTheme.colorScheme.surface,
            titleContentColor = MaterialTheme.colorScheme.onSurface,
            textContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
            shape = RoundedCornerShape(LodgeDimens.cardRadius),
            tonalElevation = 0.dp,
            title = { Text(stringResource(R.string.wifi_location_rationale_title)) },
            text = { Text(stringResource(R.string.wifi_location_rationale_body)) },
            confirmButton = {
                LodgePrimaryButton(
                    text = stringResource(R.string.allow),
                    onClick = {
                        showLocationRationale = false
                        locationLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION)
                    },
                )
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        showLocationRationale = false
                        if (pendingAddWifiAfterLocation) {
                            pendingAddWifiAfterLocation = false
                            viewModel.approveAndAddWifiSuggestions()
                        }
                    },
                ) {
                    Text(
                        text = stringResource(R.string.not_now),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
    }
}
