package app.afterlist

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties

/**
 * A small ⓘ that opens one or two plain sentences (the words come from Help.kt). The glyph is 18dp, the tap target 48dp.
 * The popup is focusable, so Back or a tap outside closes it, and TalkBack moves into it and reads the text.
 * [tint] is the colour of the text it sits beside (neutral ink, or white on the warm header), never a provenance colour.
 */
@Composable
fun InfoButton(key: HelpKey, tint: Color = pal.ink2) {
    var open by remember { mutableStateOf(false) }
    val h = HelpText.of(key, Ai.config.noListShare, Ai.config.noListCap)
    Box(
        Modifier.size(48.dp).clip(CircleShape)
            .clickable(role = Role.Button, onClickLabel = "Explain") { open = !open }
            .semantics { contentDescription = "About ${h.topic}"; stateDescription = if (open) "Open" else "" },
        contentAlignment = Alignment.Center,
    ) {
        Icon(Ic.Info, null, tint = tint, modifier = Modifier.size(18.dp))
        if (open) {
            val gutter = with(LocalDensity.current) { 16.dp.roundToPx() }
            Popup(popupPositionProvider = Below(gutter), onDismissRequest = { open = false }, properties = PopupProperties(focusable = true)) {
                Surface(
                    shape = RoundedCornerShape(14.dp), color = pal.card, contentColor = pal.ink, shadowElevation = 8.dp,
                    modifier = Modifier.widthIn(max = 320.dp).border(1.dp, pal.rule, RoundedCornerShape(14.dp))
                        .semantics { paneTitle = "About ${h.topic}"; liveRegion = LiveRegionMode.Polite },
                ) {
                    Text(h.text, fontSize = 15.sp, lineHeight = 21.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
                }
            }
        }
    }
}

/** Under the ⓘ, centred on it and kept 16dp inside the screen; above it when there is no room below. */
private class Below(private val gutter: Int) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
        val x = (anchorBounds.center.x - popupContentSize.width / 2).coerceIn(gutter, (windowSize.width - gutter - popupContentSize.width).coerceAtLeast(gutter))
        val below = anchorBounds.bottom
        val y = if (below + popupContentSize.height > windowSize.height - gutter) (anchorBounds.top - popupContentSize.height).coerceAtLeast(gutter) else below
        return IntOffset(x, y)
    }
}
