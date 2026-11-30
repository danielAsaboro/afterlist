package app.afterlist

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Short model state for the header pill; Settings shows the full sentence. */
fun shortModelState(vm: AppViewModel) = when {
    vm.deviceReady -> "On-device ready"
    vm.canDownload -> "Model not downloaded"
    vm.modelState.startsWith("Downloading") -> "Downloading model…"
    vm.modelState.startsWith("Checking") -> "Checking model…"
    else -> "No on-device model"
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HomeScreen(vm: AppViewModel, onAddPhotos: () -> Unit, onAddLine: () -> Unit, open: (Page) -> Unit, toTab: (Tab) -> Unit) {
    val ctx = LocalContext.current
    val pr = vm.policyResult()
    val pending = vm.items.count { it.decision == "pending" }
    val kept = vm.items.count { it.decision == "keep" }
    val rooms = ROOMS.filter { r -> vm.items.any { it.room == r } || vm.photos.any { it.room == r } }
    val lastRead = vm.photos.lastOrNull { it.status == "done" }
    // Matched on this phone, against the list only.
    val hits = remember(vm.query, vm.items) { if (vm.query.isBlank()) emptyList() else searchItems(vm.query, vm.items) }
    var shopping by remember { mutableStateOf<String?>(null) }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 28.dp)) {
        item {
            Box {
                Box(Modifier.matchParentSize().padding(bottom = 70.dp).clip(RoundedCornerShape(bottomStart = 36.dp, bottomEnd = 36.dp)).warmGradient())
                Column(Modifier.statusBarsPadding().padding(horizontal = 20.dp).padding(top = 12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Afterlist", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Row(
                            Modifier.clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.24f)).border(1.dp, Color.White.copy(alpha = 0.3f), RoundedCornerShape(50))
                                .clickable { toTab(Tab.Settings) }.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(Modifier.size(8.dp).clip(CircleShape).background(if (vm.deviceReady) Color(0xFF7DD3A3) else Color.White.copy(alpha = 0.7f)))
                            Spacer(Modifier.width(6.dp))
                            Text(shortModelState(vm), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                    Spacer(Modifier.height(28.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Your list unlocks", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                        InfoButton(HelpKey.UNLOCKS, Color.White)
                    }
                    Text(usd(pr.unlocks), color = Color.White, fontSize = 46.sp, fontWeight = FontWeight.Bold, letterSpacing = (-1).sp)
                    if (vm.californiaTotalLoss) Text("+ ${usd(pr.advance)} paid without a list", color = Color.White, fontSize = 14.sp)
                    Spacer(Modifier.height(24.dp))
                    when {
                        pending > 0 -> GlassBanner(null, pending.toString(), "${plural(pending, "item")} to review") { open(Page.Items(null)) }
                        vm.items.isEmpty() && vm.photos.isEmpty() -> GlassBanner(Ic.Camera, null, "Add photos of your home", onAddPhotos)
                        else -> GlassBanner(Ic.Check, null, "Every item reviewed") { open(Page.Items(null)) }
                    }
                    Spacer(Modifier.height(16.dp))
                    Soft(Modifier.fillMaxWidth(), radius = 28.dp) {
                        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(plural(kept, "item") + " listed", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.3).sp)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Ic.Tag, null, tint = pal.ink2, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(when { pr.unpriced > 0 -> "${pr.unpriced} without a price"; kept > 0 -> "All priced"; else -> "Nothing kept yet" }, fontSize = 14.sp, color = pal.ink2)
                            }
                        }
                        Row(Modifier.fillMaxWidth().background(pal.soft).padding(start = 20.dp, end = 10.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 30.dp)) {
                                    // fill = false: the label wraps before it squeezes the ⓘ's 48dp target.
                                    Text("${Terms.LISTED} · ${Terms.CONTENTS_LIMIT} ${usd(vm.limit)}", fontSize = 12.sp, color = pal.ink2, modifier = Modifier.weight(1f, fill = false))
                                    InfoButton(HelpKey.LIMIT)
                                }
                                Text(usd(pr.listed), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                            }
                            DarkPill("Export list", icon = Ic.Export) { exportList(ctx, vm) }
                        }
                    }
                }
            }
        }
        item(key = "search") {
            Column(Modifier.padding(horizontal = 20.dp).padding(top = 20.dp).semantics { isTraversalGroup = true }, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SearchField(vm)
                MatchCount(vm.query, hits.size, Modifier.padding(start = 8.dp))
                hits.take(5).forEach { HitRow(vm, it.item, open) }
                if (hits.size > 5) SectionLabel("", action = "See all ${hits.size} matches") { open(Page.Items(null)) }
                ShopsButton(vm.query) { shopping = it }
            }
        }
        item {
            SectionLabel("Add to your list", Modifier.padding(start = 20.dp, end = 20.dp, top = 28.dp, bottom = 14.dp))
            FlowRow(Modifier.padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                ActionChip(Ic.Camera, "Photos & videos", onAddPhotos)
                ActionChip(Ic.Pen, "From memory", onAddLine)
                ActionChip(Ic.List, "All items") { open(Page.Items(null)) }
                ActionChip(Ic.Share, "Share list") { shareList(ctx, vm) }
            }
            if (vm.busy) LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), color = pal.ink, trackColor = pal.rule)
            Notice(vm.notice, Modifier.padding(start = 20.dp, end = 20.dp, top = 10.dp))
        }
        if (rooms.isNotEmpty()) item {
            SectionLabel("Rooms", Modifier.padding(start = 20.dp, end = 12.dp, top = 28.dp, bottom = 14.dp), action = "See all") { open(Page.Items(null)) }
            LazyRow(contentPadding = PaddingValues(horizontal = 20.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                items(rooms, key = { it }) { r -> RoomCard(vm, r) { open(Page.Items(r)) } }
            }
        }
        if (lastRead != null) item {
            SectionLabel("Last read", Modifier.padding(start = 20.dp, end = 20.dp, top = 28.dp, bottom = 14.dp))
            Soft(Modifier.padding(horizontal = 20.dp).fillMaxWidth(), onClick = { open(Page.PhotoView(lastRead.id)) }) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    val bmp = rememberPhoto(vm, lastRead.id)
                    Box(Modifier.size(72.dp).clip(RoundedCornerShape(18.dp)).background(pal.soft)) {
                        bmp?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
                    }
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(lastRead.found.joinToString(", ") { it.kind }.ifBlank { lastRead.name }.let(::cap), fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Tag(cap(lastRead.room)); lastRead.source?.let { SourceTag(it, lastRead.ms) } }
                    }
                }
            }
        }
    }
    shopping?.let { ShopsSheet(vm, it) { shopping = null } }
}

/** Frosted strip on the warm header: a round badge, a line, a chevron. */
@Composable
private fun GlassBanner(icon: ImageVector?, count: String?, text: String, onClick: () -> Unit) {
    val shape = RoundedCornerShape(50)
    Row(
        Modifier.fillMaxWidth().clip(shape).background(Color.White.copy(alpha = 0.82f)).border(1.dp, Color.White.copy(alpha = 0.6f), shape).clickable(onClick = onClick).padding(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(44.dp).clip(CircleShape).background(Brush.linearGradient(listOf(Color(0xFFF59A62), Color(0xFFE2541F)))), contentAlignment = Alignment.Center) {
            if (count != null) Text(count, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            else if (icon != null) Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp))
        }
        Spacer(Modifier.width(14.dp))
        Text(text, color = Color(0xFF1B1B1A), fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
        Icon(Ic.Chevron, null, tint = Color(0xFF55534E), modifier = Modifier.padding(end = 10.dp).size(20.dp))
    }
}

/** A tall room card: its best photo, how many items, the room's name. */
@Composable
private fun RoomCard(vm: AppViewModel, room: String, onClick: () -> Unit) {
    val n = vm.items.count { it.room == room && it.decision != "reject" }
    val photos = vm.photos.filter { it.room == room }
    val cover = rememberPhoto(vm, (photos.firstOrNull { it.status == "done" } ?: photos.firstOrNull())?.id)
    val shape = RoundedCornerShape(28.dp)
    Box(Modifier.size(188.dp, 240.dp).shadow(if (pal.dark) 0.dp else 12.dp, shape, ambientColor = Color.Black.copy(alpha = 0.1f), spotColor = Color.Black.copy(alpha = 0.15f)).clip(shape).clickable(onClick = onClick)) {
        if (cover != null) Image(cover.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Box(Modifier.fillMaxSize().warmGradient())
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.45f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.6f))))
        Text(plural(n, "item"), color = Color(0xFF1B1B1A), fontSize = 13.sp, fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(14.dp).background(Color.White.copy(alpha = 0.85f), RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 5.dp))
        Column(Modifier.align(Alignment.BottomStart).padding(16.dp)) {
            Text(cap(room), color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            Text(plural(photos.size, "photo"), color = Color.White.copy(alpha = 0.8f), fontSize = 13.sp)
        }
    }
}
