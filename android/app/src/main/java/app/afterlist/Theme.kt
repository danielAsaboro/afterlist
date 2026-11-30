package app.afterlist

import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Warm neutrals with one accent (the warm gradient). Device green and cloud blue still mean only where something ran. */
data class Palette(
    val dark: Boolean, val page: Color, val card: Color, val soft: Color, val ink: Color, val ink2: Color, val rule: Color,
    val accent: Color, val tagBg: Color, val tagInk: Color, val error: Color,
)

val LightPalette = Palette(false, Color(0xFFF0EEEB), Color(0xFFFFFFFF), Color(0xFFF6F4F1), Color(0xFF1B1B1A), Color(0xFF6B675F), Color(0xFFE3DFD8), Color(0xFFEE5A24), Color(0xFFFCE1D2), Color(0xFFA8431C), Color(0xFFA3261A))
val DarkPalette = Palette(true, Color(0xFF121211), Color(0xFF1D1C1A), Color(0xFF262522), Color(0xFFF2F0EA), Color(0xFFA8A398), Color(0xFF34322E), Color(0xFFF4703D), Color(0xFF43271B), Color(0xFFF7B293), Color(0xFFF2A097))
val LocalPalette = staticCompositionLocalOf { LightPalette }
val pal: Palette @Composable @ReadOnlyComposable get() = LocalPalette.current

val DeviceGreen = Color(0xFF146C43)
val CloudBlue = Color(0xFF0B57D0)

@Composable
fun AfterlistTheme(content: @Composable () -> Unit) {
    val p = if (isSystemInDarkTheme()) DarkPalette else LightPalette
    val base = if (p.dark) darkColorScheme() else lightColorScheme()
    val scheme = base.copy(
        primary = p.ink, onPrimary = p.page, background = p.page, onBackground = p.ink, surface = p.page, onSurface = p.ink, onSurfaceVariant = p.ink2,
        surfaceVariant = p.soft, surfaceContainerLowest = p.card, surfaceContainerLow = p.card, surfaceContainer = p.card, surfaceContainerHigh = p.card, surfaceContainerHighest = p.soft,
        outline = p.ink2, outlineVariant = p.rule, secondaryContainer = p.soft, onSecondaryContainer = p.ink, error = p.error,
    )
    CompositionLocalProvider(LocalPalette provides p) {
        MaterialTheme(colorScheme = scheme, shapes = Shapes(extraSmall = RoundedCornerShape(8.dp), small = RoundedCornerShape(12.dp), medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(24.dp), extraLarge = RoundedCornerShape(28.dp))) {
            Surface(Modifier.fillMaxSize(), color = p.page, content = content)
        }
    }
}

/** The one accent: a warm orange sweep over a muted mauve. */
fun Modifier.warmGradient() = drawBehind {
    // Darkened enough for white text at 4.5:1 where text sits; same stops as --warm on the web.
    drawRect(Brush.linearGradient(0f to Color(0xFF7A6E7A), 0.55f to Color(0xFFC0553A), 1f to Color(0xFFE8501A), start = Offset(0f, size.height), end = Offset(size.width, 0f)))
    drawRect(Brush.radialGradient(listOf(Color(0xFFFF7A3D).copy(alpha = 0.7f), Color.Transparent), center = Offset(size.width * 0.92f, size.height * 0.08f), radius = size.maxDimension * 0.55f))
    drawRect(Brush.radialGradient(listOf(Color(0xFF6C6878).copy(alpha = 0.55f), Color.Transparent), center = Offset(0f, size.height * 0.8f), radius = size.maxDimension * 0.6f))
}

fun cap(s: String) = s.replaceFirstChar(Char::uppercase)

/** A white card on a soft shadow (an outline in dark mode, where shadows don't show). */
@Composable
fun Soft(modifier: Modifier = Modifier, radius: Dp = 24.dp, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(radius)
    val p = pal
    Column(
        modifier.shadow(if (p.dark) 0.dp else 14.dp, shape, ambientColor = Color.Black.copy(alpha = 0.08f), spotColor = Color.Black.copy(alpha = 0.10f))
            .clip(shape).background(p.card)
            .then(if (p.dark) Modifier.border(1.dp, p.rule, shape) else Modifier)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        content = content,
    )
}

/** The primary action: a dark pill (light in dark mode). */
@Composable
fun DarkPill(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, enabled: Boolean = true, onClick: () -> Unit) {
    val shape = RoundedCornerShape(50)
    val p = pal
    val bg = if (p.dark) Brush.verticalGradient(listOf(Color(0xFFF4F2EE), Color(0xFFD9D5CD))) else Brush.verticalGradient(listOf(Color(0xFF4A4946), Color(0xFF1B1B1A)))
    val fg = if (p.dark) Color(0xFF161615) else Color.White
    Row(
        modifier.height(50.dp).alpha(if (enabled) 1f else 0.4f)
            .shadow(if (enabled && !p.dark) 10.dp else 0.dp, shape, spotColor = Color.Black.copy(alpha = 0.3f))
            .clip(shape).background(bg).clickable(enabled, onClick = onClick).padding(horizontal = 22.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center,
    ) {
        icon?.let { Icon(it, null, tint = fg, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)) }
        Text(text, color = fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

/** A white pill with an icon, for the shortcuts on Home. */
@Composable
fun ActionChip(icon: ImageVector, text: String, onClick: () -> Unit) {
    val shape = RoundedCornerShape(50)
    val p = pal
    Row(
        Modifier.shadow(if (p.dark) 0.dp else 8.dp, shape, ambientColor = Color.Black.copy(alpha = 0.06f), spotColor = Color.Black.copy(alpha = 0.08f))
            .clip(shape).background(p.card).then(if (p.dark) Modifier.border(1.dp, p.rule, shape) else Modifier)
            .clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = p.ink2, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(text, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = p.ink)
    }
}

/** On/off pill, e.g. Keep and Not ours. */
@Composable
fun TogglePill(text: String, selected: Boolean, icon: ImageVector? = null, onClick: () -> Unit) {
    val shape = RoundedCornerShape(50)
    val p = pal
    Row(
        Modifier.heightIn(min = 48.dp).clip(shape).background(if (selected) p.ink else p.soft)
            .border(1.dp, if (selected) p.ink else p.rule, shape).clickable(onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (selected && icon != null) { Icon(icon, null, tint = p.page, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(6.dp)) }
        Text(text, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = if (selected) p.page else p.ink)
    }
}

/** A peach label, e.g. the room a photo belongs to. */
@Composable
fun Tag(text: String) {
    val p = pal
    Text(text, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = p.tagInk, maxLines = 1,
        modifier = Modifier.background(p.tagBg, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp))
}

@Composable
fun RoundIconButton(icon: ImageVector, contentDescription: String, onClick: () -> Unit) {
    val p = pal
    Box(
        Modifier.size(48.dp).shadow(if (p.dark) 0.dp else 10.dp, CircleShape, ambientColor = Color.Black.copy(alpha = 0.08f), spotColor = Color.Black.copy(alpha = 0.10f))
            .clip(CircleShape).background(p.card).then(if (p.dark) Modifier.border(1.dp, p.rule, CircleShape) else Modifier).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription, tint = p.ink, modifier = Modifier.size(22.dp)) }
}

@Composable
fun ScreenTitle(text: String) = Text(text, fontSize = 30.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.5).sp, color = pal.ink)

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier, action: String? = null, info: HelpKey? = null, onAction: () -> Unit = {}) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(text, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.3).sp, color = pal.ink, modifier = if (info == null) Modifier.weight(1f) else Modifier)
        if (info != null) { InfoButton(info, pal.ink); Spacer(Modifier.weight(1f)) }
        if (action != null) Text(action, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = pal.ink2, modifier = Modifier.clip(RoundedCornerShape(50)).clickable(onClick = onAction).padding(horizontal = 8.dp, vertical = 4.dp))
    }
}

/** A pushed screen's header: round back button, title with its summary line, optional actions. */
@Composable
fun Header(title: String, onBack: () -> Unit, summary: String? = null, trailing: @Composable RowScope.() -> Unit = {}) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        RoundIconButton(Ic.Back, "Back", onBack)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 24.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.3).sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
            if (summary != null) Text(summary, fontSize = 14.sp, color = pal.ink2)
        }
        trailing()
    }
}

/** A tab's title with its summary line (counts and totals), and an optional round action on the right. */
@Composable
fun PageTitle(title: String, summary: String? = null, trailing: @Composable RowScope.() -> Unit = {}) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            ScreenTitle(title)
            if (summary != null) Text(summary, fontSize = 14.sp, color = pal.ink2)
        }
        trailing()
    }
}

/** The small label over a group of cards, with its count or total on the right. */
@Composable
fun GroupLabel(title: String, aside: String? = null, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().padding(top = 8.dp).semantics(mergeDescendants = true) { heading() }, verticalAlignment = Alignment.CenterVertically) {
        Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = pal.ink2, modifier = Modifier.weight(1f))
        if (aside != null) Text(aside, fontSize = 13.sp, color = pal.ink2)
    }
}

/** What to do next when a page has nothing to show: icon, title, one line, then the actions (primary first). */
@Composable
fun EmptyState(icon: ImageVector, title: String, line: String, actions: @Composable ColumnScope.() -> Unit) {
    Soft(Modifier.fillMaxWidth(), radius = 28.dp) {
        Column(Modifier.padding(24.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(56.dp).clip(CircleShape).background(pal.soft), contentAlignment = Alignment.Center) { Icon(icon, null, tint = pal.ink2, modifier = Modifier.size(26.dp)) }
            Text(title, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
            Text(line, fontSize = 14.sp, color = pal.ink2, textAlign = TextAlign.Center)
            actions()
        }
    }
}

@Composable
fun Field(value: String, onChange: (String) -> Unit, label: String? = null, modifier: Modifier = Modifier.fillMaxWidth(), placeholder: String? = null, number: Boolean = false, prefix: String? = null) {
    val p = pal
    OutlinedTextField(
        value, onChange, modifier, singleLine = true, shape = RoundedCornerShape(16.dp),
        label = label?.let { { Text(it) } }, placeholder = placeholder?.let { { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) } }, prefix = prefix?.let { { Text(it) } },
        keyboardOptions = if (number) KeyboardOptions(keyboardType = KeyboardType.Number) else KeyboardOptions.Default,
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = p.ink, unfocusedBorderColor = p.rule, focusedContainerColor = p.card, unfocusedContainerColor = p.soft,
            focusedLabelColor = p.ink, unfocusedLabelColor = p.ink2, cursorColor = p.ink,
        ),
    )
}

/** Shown on a candidate whose shop page URL context actually read. */
@Composable
fun PageReadTag(r: Ai.Identified, c: Candidate) { if (pageRead(r.read, c.url)) Tag("Shop page read") }

/**
 * "How it matched" while the model is still searching: its thought summary as it streams in, open, plain text.
 * Not a live region: the status line already says "Searching shops…", and TalkBack shouldn't read every fragment.
 */
@Composable
fun HowMatchedLive(soFar: String) {
    if (soFar.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("How it matched", fontSize = 14.sp, fontWeight = FontWeight.Bold)
        Text(soFar, fontSize = 13.sp, color = pal.ink2)
    }
}

/** Gemini's own thought summary: how it searched and compared. Collapsed until asked; plain text, never markup. */
@Composable
fun HowMatched(r: Ai.Identified) {
    val thinking = r.thinking ?: return
    var open by remember(r) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp))
                .clickable(onClickLabel = if (open) "Hide" else "Show") { open = !open }.padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ic.Chevron, null, tint = pal.ink, modifier = Modifier.size(16.dp).graphicsLayer { rotationZ = if (open) 90f else 0f })
            Spacer(Modifier.width(8.dp))
            Text("How it matched", fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        if (open) Text(thinking, fontSize = 13.sp, color = pal.ink2)
    }
}

@Composable
fun SourceTag(source: Source, ms: Long? = null) {
    val c = if (source == Source.ON_DEVICE) DeviceGreen else CloudBlue
    Text(
        if (source == Source.ON_DEVICE) "On this device" + (ms?.let { " · %.1f s".format(it / 1000.0) } ?: "") else "Cloud",
        color = c, fontSize = 12.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.background(c.copy(alpha = 0.12f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp),
    )
}

/** One stored photo, decoded off the main thread. */
@Composable
fun rememberPhoto(vm: AppViewModel, id: String?): Bitmap? =
    produceState<Bitmap?>(null, id) { value = id?.let { withContext(Dispatchers.IO) { vm.bitmap(it) } } }.value

/** A secondary action: a soft pill with a hairline (the room picker, Close on sheets). Never the screen's primary action. */
@Composable
fun SoftPill(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, enabled: Boolean = true, iconTurn: Float = 0f, onClick: () -> Unit) {
    val shape = RoundedCornerShape(50)
    val p = pal
    Row(
        modifier.heightIn(min = 48.dp).alpha(if (enabled) 1f else 0.4f).clip(shape).background(p.soft).border(1.dp, p.rule, shape)
            .clickable(enabled, role = androidx.compose.ui.semantics.Role.Button, onClick = onClick).padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center,
    ) {
        Text(text, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
        icon?.let { Spacer(Modifier.width(8.dp)); Icon(it, null, tint = p.ink2, modifier = Modifier.size(18.dp).graphicsLayer { rotationZ = iconTurn }) }
    }
}

/** Every sheet's first line: a 22sp sentence-case title and a Close pill on the same line (design.md: Sheets). */
@Composable
fun SheetTitle(title: String, onClose: () -> Unit, closeText: String = "Close", closeEnabled: Boolean = true) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.3).sp, color = pal.ink, maxLines = 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).semantics { heading() })
        Spacer(Modifier.width(12.dp))
        SoftPill(closeText, enabled = closeEnabled, onClick = onClose)
    }
}

/**
 * The one sheet: a bottom sheet with the card colour and 32dp top corners, a title row, and scrolling content.
 * [dragToClose] is off where the content itself is dragged (the crop box), so a drag never closes the sheet.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppSheet(title: String, onClose: () -> Unit, closeText: String = "Close", closeEnabled: Boolean = true, dragToClose: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    ModalBottomSheet(
        onDismissRequest = { if (closeEnabled) onClose() },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { closeEnabled || it != SheetValue.Hidden }),
        sheetGesturesEnabled = dragToClose,
        containerColor = pal.card,
        shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            SheetTitle(title, onClose, closeText, closeEnabled)
            content()
        }
    }
}
