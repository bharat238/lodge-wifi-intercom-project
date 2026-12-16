package com.lodgelink.guest.ui.screens

import android.util.Size
import androidx.activity.compose.BackHandler
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.lodgelink.guest.R
import com.lodgelink.guest.ui.components.BannerTone
import com.lodgelink.guest.ui.components.LodgeMessageBanner
import com.lodgelink.guest.ui.components.LodgeSecondaryButton
import com.lodgelink.guest.ui.components.LucideIcon
import com.lodgelink.guest.ui.theme.LodgeColors
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@Composable
fun QrScannerScreen(
    onQrDecoded: (String) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier
) {
    BackHandler { onClose() }

    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val cameraExecutor = remember { Executors.newSingleThreadExecutor() }
    val hasScanned = remember { AtomicBoolean(false) }

    var cameraError by remember { mutableStateOf<String?>(null) }
    var boundCamera by remember { mutableStateOf<Camera?>(null) }
    var torchEnabled by remember { mutableStateOf(false) }
    val hasFlashUnit = boundCamera?.cameraInfo?.hasFlashUnit() == true

    DisposableEffect(Unit) {
        onDispose {
            runCatching { boundCamera?.cameraControl?.enableTorch(false) }
            cameraExecutor.shutdown()
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(LodgeColors.Background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                IconButton(
                    onClick = onClose,
                    modifier = Modifier
                        .size(48.dp)
                        .testTag("qr_back_button")
                ) {
                    LucideIcon(
                        resId = R.drawable.ic_lucide_arrow_left,
                        contentDescription = stringResource(R.string.cd_back),
                        tint = LodgeColors.Ink
                    )
                }
                Text(
                    text = "Scan QR",
                    style = MaterialTheme.typography.titleLarge,
                    color = LodgeColors.Ink
                )
            }

            if (hasFlashUnit && cameraError == null) {
                IconButton(
                    onClick = {
                        val next = !torchEnabled
                        torchEnabled = next
                        runCatching { boundCamera?.cameraControl?.enableTorch(next) }
                    },
                    colors = IconButtonDefaults.iconButtonColors(
                        containerColor = if (torchEnabled) LodgeColors.PrimaryContainer else LodgeColors.Surface,
                        contentColor = if (torchEnabled) LodgeColors.Accent else LodgeColors.Ink
                    ),
                    modifier = Modifier
                        .size(48.dp)
                        .border(
                            1.dp,
                            if (torchEnabled) LodgeColors.Accent else LodgeColors.Border,
                            CircleShape
                        )
                        .testTag("qr_torch_button")
                ) {
                    LucideIcon(
                        resId = R.drawable.ic_lucide_flashlight,
                        contentDescription = stringResource(R.string.cd_torch),
                        tint = if (torchEnabled) LodgeColors.Accent else LodgeColors.Ink
                    )
                }
            }
        }

        Text(
            text = "Point the camera at the QR code on your welcome card.",
            style = MaterialTheme.typography.bodyLarge,
            color = LodgeColors.Muted
        )

        if (cameraError != null) {
            LodgeMessageBanner(
                message = cameraError!!,
                tone = BannerTone.DANGER,
                iconResId = R.drawable.ic_lucide_alert_circle,
                actionLabel = "Back",
                onAction = onClose
            )
        } else {
            val bracketColor = Color(0xFFF4F2EE)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .clip(RoundedCornerShape(18.dp))
                    .border(1.dp, LodgeColors.Border, RoundedCornerShape(18.dp)),
                contentAlignment = Alignment.Center
            ) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { viewContext ->
                        val previewView = PreviewView(viewContext)
                        val cameraProviderFuture = ProcessCameraProvider.getInstance(viewContext)
                        cameraProviderFuture.addListener({
                            runCatching {
                                val cameraProvider = cameraProviderFuture.get()
                                val preview = Preview.Builder().build().apply {
                                    setSurfaceProvider(previewView.surfaceProvider)
                                }
                                val resolutionSelector = ResolutionSelector.Builder()
                                    .setResolutionStrategy(
                                        ResolutionStrategy(
                                            Size(1280, 720),
                                            ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER
                                        )
                                    )
                                    .build()
                                val analysis = ImageAnalysis.Builder()
                                    .setResolutionSelector(resolutionSelector)
                                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                    .build()
                                    .apply {
                                        setAnalyzer(cameraExecutor) { imageProxy ->
                                            analyzeQrFrame(imageProxy) { decoded ->
                                                if (hasScanned.compareAndSet(false, true)) {
                                                    ContextCompat.getMainExecutor(context).execute {
                                                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                        onQrDecoded(decoded)
                                                    }
                                                }
                                            }
                                        }
                                    }

                                cameraProvider.unbindAll()
                                boundCamera = cameraProvider.bindToLifecycle(
                                    lifecycleOwner,
                                    CameraSelector.DEFAULT_BACK_CAMERA,
                                    preview,
                                    analysis
                                )
                            }.onFailure {
                                cameraError = "Camera is unavailable on this device. Enter your code manually."
                            }
                        }, ContextCompat.getMainExecutor(viewContext))
                        previewView
                    }
                )

                // Minimal corner-bracket reticle guide
                Canvas(modifier = Modifier.size(220.dp)) {
                    val arm = 30.dp.toPx()
                    val stroke = 2.5.dp.toPx()
                    drawLine(bracketColor, Offset(0f, 0f), Offset(arm, 0f), stroke, StrokeCap.Round)
                    drawLine(bracketColor, Offset(0f, 0f), Offset(0f, arm), stroke, StrokeCap.Round)

                    drawLine(bracketColor, Offset(size.width, 0f), Offset(size.width - arm, 0f), stroke, StrokeCap.Round)
                    drawLine(bracketColor, Offset(size.width, 0f), Offset(size.width, arm), stroke, StrokeCap.Round)

                    drawLine(bracketColor, Offset(0f, size.height), Offset(arm, size.height), stroke, StrokeCap.Round)
                    drawLine(bracketColor, Offset(0f, size.height), Offset(0f, size.height - arm), stroke, StrokeCap.Round)

                    drawLine(bracketColor, Offset(size.width, size.height), Offset(size.width - arm, size.height), stroke, StrokeCap.Round)
                    drawLine(bracketColor, Offset(size.width, size.height), Offset(size.width, size.height - arm), stroke, StrokeCap.Round)
                }
            }
        }

        Spacer(modifier = Modifier.height(4.dp))

        LodgeSecondaryButton(
            text = "Enter code manually",
            onClick = onClose,
            modifier = Modifier.heightIn(min = 50.dp),
            testTag = "qr_manual_button"
        )
    }
}

private val qrReader: MultiFormatReader by lazy {
    MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                DecodeHintType.TRY_HARDER to true
            )
        )
    }
}

private fun analyzeQrFrame(
    imageProxy: ImageProxy,
    onResult: (String) -> Unit
) {
    try {
        val plane = imageProxy.planes.firstOrNull() ?: return
        val buffer = plane.buffer
        val data = ByteArray(buffer.remaining())
        buffer.get(data)

        val width = imageProxy.width
        val height = imageProxy.height
        val rowStride = plane.rowStride

        val yData = if (rowStride == width) {
            data
        } else {
            ByteArray(width * height).also { packed ->
                for (row in 0 until height) {
                    val srcOffset = row * rowStride
                    if (srcOffset + width <= data.size) {
                        System.arraycopy(data, srcOffset, packed, row * width, width)
                    }
                }
            }
        }

        val source = PlanarYUVLuminanceSource(
            yData,
            width,
            height,
            0,
            0,
            width,
            height,
            false
        )
        val bitmap = BinaryBitmap(HybridBinarizer(source))
        val result = qrReader.decodeWithState(bitmap)
        if (!result.text.isNullOrBlank()) {
            onResult(result.text)
        }
    } catch (_: Exception) {
        // Frame had no QR code; continue scanning
    } finally {
        qrReader.reset()
        imageProxy.close()
    }
}
