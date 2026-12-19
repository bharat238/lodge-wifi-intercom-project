package com.lodgelink.guest.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.lodgelink.guest.BuildConfig
import com.lodgelink.guest.R
import com.lodgelink.guest.ui.theme.LodgeColors
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun LucideIcon(
    @DrawableRes resId: Int,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
    tint: Color = LodgeColors.Ink
) {
    Icon(
        painter = painterResource(id = resId),
        contentDescription = contentDescription,
        modifier = modifier.size(size),
        tint = tint
    )
}

@Composable
fun LodgeScreenLayout(
    modifier: Modifier = Modifier,
    maxContentWidth: Dp = 560.dp,
    bottomOverlay: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.(availableWidth: Dp) -> Unit
) {
    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .background(LodgeColors.Background)
    ) {
        val screenWidth = maxWidth
        val minHeight = maxHeight
        val horizontalPadding = when {
            screenWidth >= 600.dp -> 32.dp
            else -> 20.dp
        }
        val verticalPadding = if (minHeight < 640.dp) 16.dp else 20.dp

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = maxContentWidth)
                    .fillMaxWidth()
                    .heightIn(min = minHeight)
                    .padding(horizontal = horizontalPadding, vertical = verticalPadding)
            ) {
                content(screenWidth)
            }
        }

        if (bottomOverlay != null) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .widthIn(max = maxContentWidth)
                    .fillMaxWidth()
                    .padding(horizontal = horizontalPadding, vertical = 14.dp)
            ) {
                bottomOverlay()
            }
        }
    }
}

@Composable
fun LodgeBrandHeader(
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    trailing: (@Composable () -> Unit)? = null
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .background(LodgeColors.BrandBadge, RoundedCornerShape(12.dp))
                    .border(1.dp, LodgeColors.Border, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    painter = painterResource(id = R.drawable.ic_lodgelink_brand),
                    contentDescription = null,
                    modifier = Modifier.size(26.dp)
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "LodgeLink",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = LodgeColors.Ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (subtitle != null) {
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodyMedium,
                        color = LodgeColors.Muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
        if (trailing != null) {
            Spacer(modifier = Modifier.width(8.dp))
            trailing()
        }
    }
}

@Composable
fun LodgeTintedIconBox(
    @DrawableRes iconResId: Int,
    tone: BannerTone,
    modifier: Modifier = Modifier,
    boxSize: Dp = 56.dp,
    iconSize: Dp = 24.dp
) {
    val (bg, fg, border) = when (tone) {
        BannerTone.INFO -> Triple(LodgeColors.SurfaceVariant, LodgeColors.Ink, LodgeColors.Border)
        BannerTone.SUCCESS -> Triple(LodgeColors.SuccessContainer, LodgeColors.Success, LodgeColors.Success.copy(alpha = 0.25f))
        BannerTone.WARNING -> Triple(LodgeColors.WarningContainer, LodgeColors.Warning, LodgeColors.Warning.copy(alpha = 0.25f))
        BannerTone.DANGER -> Triple(LodgeColors.DangerContainer, LodgeColors.Danger, LodgeColors.Danger.copy(alpha = 0.25f))
    }
    Box(
        modifier = modifier
            .size(boxSize)
            .background(bg, CircleShape)
            .border(1.dp, border, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        LucideIcon(
            resId = iconResId,
            contentDescription = null,
            size = iconSize,
            tint = fg
        )
    }
}

@Composable
fun LodgeCard(
    modifier: Modifier = Modifier,
    borderColor: Color = LodgeColors.Border,
    containerColor: Color = LodgeColors.Surface,
    contentPadding: Dp = 20.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = containerColor,
        shadowElevation = 0.dp,
        border = BorderStroke(1.dp, borderColor)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(contentPadding),
            content = content
        )
    }
}

@Composable
fun LodgePrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isLoading: Boolean = false,
    containerColor: Color = LodgeColors.Primary,
    contentColor: Color = LodgeColors.OnPrimary,
    @DrawableRes iconResId: Int? = null,
    testTag: String = "primary_button"
) {
    Button(
        onClick = onClick,
        enabled = enabled && !isLoading,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 54.dp)
            .testTag(testTag),
        shape = CircleShape,
        elevation = ButtonDefaults.buttonElevation(
            defaultElevation = 0.dp,
            pressedElevation = 0.dp,
            disabledElevation = 0.dp
        ),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = containerColor,
            contentColor = contentColor,
            disabledContainerColor = LodgeColors.SurfaceVariant,
            disabledContentColor = LodgeColors.Muted
        )
    ) {
        if (isLoading) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                color = contentColor,
                strokeWidth = 2.dp
            )
            Spacer(modifier = Modifier.width(12.dp))
        } else if (iconResId != null) {
            LucideIcon(
                resId = iconResId,
                contentDescription = null,
                size = 18.dp,
                tint = if (enabled) contentColor else LodgeColors.Muted
            )
            Spacer(modifier = Modifier.width(10.dp))
        }
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge
        )
    }
}

@Composable
fun LodgeSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    @DrawableRes iconResId: Int? = null,
    contentColor: Color = LodgeColors.Ink,
    borderColor: Color = LodgeColors.Border,
    containerColor: Color = LodgeColors.PrimaryContainer.copy(alpha = 0.45f),
    testTag: String = "secondary_button"
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 50.dp)
            .testTag(testTag),
        shape = CircleShape,
        border = BorderStroke(1.dp, if (enabled) borderColor else LodgeColors.Border),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (enabled) containerColor else LodgeColors.Surface,
            contentColor = contentColor,
            disabledContentColor = LodgeColors.Muted
        )
    ) {
        if (iconResId != null) {
            LucideIcon(
                resId = iconResId,
                contentDescription = null,
                size = 18.dp,
                tint = if (enabled) contentColor else LodgeColors.Muted
            )
            Spacer(modifier = Modifier.width(8.dp))
        }
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge
        )
    }
}

@Composable
fun LodgeTextAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    color: Color = LodgeColors.Muted,
    @DrawableRes iconResId: Int? = null,
    testTag: String = "text_action"
) {
    TextButton(
        onClick = onClick,
        modifier = modifier
            .heightIn(min = 48.dp)
            .testTag(testTag),
        shape = CircleShape,
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
    ) {
        if (iconResId != null) {
            LucideIcon(resId = iconResId, contentDescription = null, size = 16.dp, tint = color)
            Spacer(modifier = Modifier.width(6.dp))
        }
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = color
        )
    }
}

@Composable
fun LodgeDevFooter(
    onOpenDev: (() -> Unit)?,
    modifier: Modifier = Modifier
) {
    if (!BuildConfig.DEBUG || onOpenDev == null) return
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center
    ) {
        TextButton(
            onClick = onOpenDev,
            modifier = Modifier
                .heightIn(min = 48.dp)
                .testTag("dev_menu_button"),
            shape = CircleShape,
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)
        ) {
            Text(
                text = "Dev tools",
                style = MaterialTheme.typography.bodyMedium,
                color = LodgeColors.Muted
            )
        }
    }
}

enum class BannerTone {
    INFO,
    SUCCESS,
    WARNING,
    DANGER
}

@Composable
fun LodgeStatusBadge(
    label: String,
    tone: BannerTone,
    @DrawableRes iconResId: Int? = null,
    modifier: Modifier = Modifier
) {
    val (bg, fg, border) = when (tone) {
        BannerTone.INFO -> Triple(LodgeColors.SurfaceVariant, LodgeColors.Ink, LodgeColors.Border)
        BannerTone.SUCCESS -> Triple(LodgeColors.SuccessContainer, LodgeColors.Success, LodgeColors.Success.copy(alpha = 0.25f))
        BannerTone.WARNING -> Triple(LodgeColors.WarningContainer, LodgeColors.Warning, LodgeColors.Warning.copy(alpha = 0.25f))
        BannerTone.DANGER -> Triple(LodgeColors.DangerContainer, LodgeColors.Danger, LodgeColors.Danger.copy(alpha = 0.25f))
    }
    Row(
        modifier = modifier
            .background(bg, CircleShape)
            .border(1.dp, border, CircleShape)
            .padding(horizontal = 10.dp, vertical = 5.dp)
            .semantics(mergeDescendants = true) {
                contentDescription = label
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .background(fg, CircleShape)
        )
        if (iconResId != null) {
            LucideIcon(resId = iconResId, contentDescription = null, tint = fg, size = 13.dp)
        }
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Medium,
            color = fg
        )
    }
}

@Composable
fun LodgeMessageBanner(
    message: String,
    tone: BannerTone,
    @DrawableRes iconResId: Int,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    secondaryActionLabel: String? = null,
    onSecondaryAction: (() -> Unit)? = null
) {
    val (bg, fg, border) = when (tone) {
        BannerTone.INFO -> Triple(LodgeColors.Surface, LodgeColors.Ink, LodgeColors.Border)
        BannerTone.SUCCESS -> Triple(LodgeColors.SuccessContainer, LodgeColors.Success, LodgeColors.Success.copy(alpha = 0.25f))
        BannerTone.WARNING -> Triple(LodgeColors.WarningContainer, LodgeColors.Warning, LodgeColors.Warning.copy(alpha = 0.25f))
        BannerTone.DANGER -> Triple(LodgeColors.DangerContainer, LodgeColors.Danger, LodgeColors.Danger.copy(alpha = 0.25f))
    }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(bg, RoundedCornerShape(16.dp))
            .border(1.dp, border, RoundedCornerShape(16.dp))
            .padding(16.dp)
            .semantics {
                liveRegion = LiveRegionMode.Polite
            }
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                LucideIcon(resId = iconResId, contentDescription = null, size = 18.dp, tint = fg)
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyLarge,
                    color = LodgeColors.Ink
                )
            }
            if (actionLabel != null && onAction != null) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    OutlinedButton(
                        onClick = onAction,
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .testTag("banner_primary_action"),
                        shape = CircleShape,
                        border = BorderStroke(1.dp, fg.copy(alpha = 0.45f)),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = LodgeColors.Surface,
                            contentColor = fg
                        )
                    ) {
                        Text(text = actionLabel, style = MaterialTheme.typography.labelMedium)
                    }
                    if (secondaryActionLabel != null && onSecondaryAction != null) {
                        TextButton(
                            onClick = onSecondaryAction,
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .testTag("banner_secondary_action"),
                            shape = CircleShape
                        ) {
                            Text(
                                text = secondaryActionLabel,
                                style = MaterialTheme.typography.labelMedium,
                                color = LodgeColors.Muted
                            )
                        }
                    }
                }
            }
        }
    }
}

class FourCharGroupVisualTransformation : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        val raw = text.text
        val formatted = buildString {
            raw.forEachIndexed { index, ch ->
                if (index > 0 && index % 4 == 0) append(' ')
                append(ch)
            }
        }

        val offsetMapping = object : OffsetMapping {
            override fun originalToTransformed(offset: Int): Int {
                val clamped = offset.coerceIn(0, raw.length)
                if (clamped == 0) return 0
                val spacesBefore = (clamped - 1) / 4
                return clamped + spacesBefore
            }

            override fun transformedToOriginal(offset: Int): Int {
                val clamped = offset.coerceIn(0, formatted.length)
                var originalCount = 0
                for (i in 0 until clamped) {
                    if (formatted[i] != ' ') {
                        originalCount++
                    }
                }
                return originalCount.coerceIn(0, raw.length)
            }
        }

        return TransformedText(AnnotatedString(formatted), offsetMapping)
    }
}

object StayDateTimeFormatter {
    private val IST_ZONE: ZoneId = ZoneId.of("Asia/Kolkata")
    private val timeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.getDefault())
    private val dateTimeFormatter = DateTimeFormatter.ofPattern("d MMM, HH:mm", Locale.getDefault())

    fun formatCheckIn(epochMillis: Long): String {
        val zdt = Instant.ofEpochMilli(epochMillis).atZone(IST_ZONE)
        val today = LocalDate.now(IST_ZONE)
        return if (zdt.toLocalDate() == today) {
            "Today, ${zdt.format(timeFormatter)}"
        } else {
            zdt.format(dateTimeFormatter)
        }
    }

    fun formatValidTill(epochMillis: Long): String {
        val zdt = Instant.ofEpochMilli(epochMillis).atZone(IST_ZONE)
        return zdt.format(dateTimeFormatter)
    }

    fun formatRemainingTime(remainingMillis: Long): String {
        if (remainingMillis <= 0L) return "0m left"
        val totalMinutes = remainingMillis / 60_000L
        if (totalMinutes < 1L) return "< 1m left"
        val days = totalMinutes / (24L * 60L)
        val hours = (totalMinutes % (24L * 60L)) / 60L
        val minutes = totalMinutes % 60L
        return when {
            days > 0L -> "${days}d ${hours}h left"
            hours > 0L -> "${hours}h ${minutes}m left"
            else -> "${minutes}m left"
        }
    }

    fun computeStayProgress(
        checkInMillis: Long,
        validTillMillis: Long,
        nowMillis: Long
    ): Float {
        val total = (validTillMillis - checkInMillis).coerceAtLeast(1L)
        val elapsed = (nowMillis - checkInMillis).coerceIn(0L, total)
        return (elapsed.toFloat() / total.toFloat()).coerceIn(0f, 1f)
    }

    fun formatCallDuration(totalSeconds: Int): String {
        val mins = totalSeconds / 60
        val secs = totalSeconds % 60
        return String.format(Locale.US, "%02d:%02d", mins, secs)
    }
}
