package app.afterlist

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun PhotosScreen(vm: AppViewModel, onAddPhotos: () -> Unit, open: (Page) -> Unit) {
    val done = vm.photos.count { it.status == "done" && it.source != Source.IN_CLOUD }
    val inCloud = vm.photos.count { it.status == "done" && it.source == Source.IN_CLOUD }
    val unasked = if (vm.cloudOffer) vm.unasked() else emptyList()
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                PageTitle("Photos", if (vm.photos.isEmpty()) null else "${plural(vm.photos.size, "photo")} · $done read on this phone" + if (inCloud > 0) " · $inCloud in the cloud" else "") {
                    RoundIconButton(Ic.Plus, "Add photos and videos", onAddPhotos)
                }
            }
            if (vm.busy) LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 12.dp), color = pal.ink, trackColor = pal.rule)
            Notice(vm.notice, Modifier.padding(top = 8.dp))
        }
        // With no on-device model, unread photos can be offered to the cloud again; it asks first.
        if (unasked.isNotEmpty()) item {
            Soft(Modifier.fillMaxWidth(), onClick = { vm.askCloud(unasked) }) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Ic.Cloud, null, tint = pal.ink2, modifier = Modifier.size(22.dp))
                    Spacer(Modifier.width(14.dp))
                    Text("Scan ${plural(unasked.size, "unread photo")} in the cloud…", fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                    Icon(Ic.Chevron, null, tint = pal.ink2, modifier = Modifier.size(18.dp))
                }
            }
        }
        if (vm.photos.isEmpty()) item {
            EmptyState(Ic.Photos, "No photos yet", "Add photos or videos of each room; they're read on this phone.") {
                DarkPill("Add photos and videos", Modifier.fillMaxWidth(), Ic.Camera, onClick = onAddPhotos)
            }
        }
        for (room in ROOMS) {
            val ps = vm.photos.filter { it.room == room }
            if (ps.isEmpty()) continue
            item(key = "h-$room") { GroupLabel(cap(room), plural(ps.size, "photo")) }
            items(ps, key = { it.id }) { p -> PhotoRow(vm, p) { open(Page.PhotoView(p.id)) } }
        }
    }
}

@Composable
private fun PhotoRow(vm: AppViewModel, p: Photo, onClick: () -> Unit) {
    val bmp = rememberPhoto(vm, p.id)
    Soft(Modifier.fillMaxWidth(), radius = 26.dp, onClick = onClick) {
        Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(100.dp).clip(RoundedCornerShape(20.dp)).background(pal.soft)
                .then(if (p.status == "scanning") Modifier.border(3.dp, DeviceGreen, RoundedCornerShape(20.dp)) else Modifier)) {
                bmp?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Tag(cap(p.room))
                Text(p.found.joinToString(", ") { it.kind }.ifBlank { p.name }.let(::cap), fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                PhotoStatus(vm, p)
            }
            Icon(Ic.Chevron, null, tint = pal.ink2, modifier = Modifier.padding(end = 8.dp).size(20.dp))
        }
    }
}

@Composable
fun PhotoStatus(vm: AppViewModel, p: Photo) = when (p.status) {
    // No tag when the response did not say where it ran: never assume on-device.
    "done" -> p.source?.let { SourceTag(it, p.ms) } ?: Text("Read", fontSize = 13.sp, fontWeight = FontWeight.Bold)
    "scanning" -> Text("Reading…", fontSize = 13.sp, fontWeight = FontWeight.Bold)
    "failed" -> Text("Not read: ${p.error}", fontSize = 13.sp, color = MaterialTheme.colorScheme.error, maxLines = 2, overflow = TextOverflow.Ellipsis)
    else -> Text(if (vm.deviceReady || vm.hasCloudYes(p.id)) "Waiting" else if (vm.cloudOffer) "Not read: no on-device model" else "Not read yet", fontSize = 13.sp, color = pal.ink2)
}

/** What the last add did ("Already added: kitchen-1.jpg."), announced politely to TalkBack. */
@Composable
fun Notice(text: String, modifier: Modifier = Modifier) {
    if (text.isNotEmpty()) Text(text, fontSize = 14.sp, color = pal.ink2, modifier = modifier.semantics { liveRegion = LiveRegionMode.Polite })
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PhotoScreen(vm: AppViewModel, id: String, back: () -> Unit, open: (Page) -> Unit) {
    val p = vm.photos.firstOrNull { it.id == id }
    if (p == null) { LaunchedEffect(Unit) { back() }; return }
    val bmp = rememberPhoto(vm, p.id)
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
        Header(p.found.joinToString(", ") { it.kind }.ifBlank { p.name }.let(::cap), back, if (p.found.isEmpty()) null else p.name)
        Soft(Modifier.fillMaxWidth(), radius = 32.dp) {
            Box(Modifier.padding(10.dp).fillMaxWidth().aspectRatio(bmp?.let { it.width.toFloat() / it.height } ?: 1.33f).clip(RoundedCornerShape(24.dp)).background(pal.soft)) {
                bmp?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
            }
            Column(Modifier.padding(start = 20.dp, end = 20.dp, bottom = 20.dp, top = 6.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Tag(cap(p.room)); PhotoStatus(vm, p) }
                if (p.found.isNotEmpty()) GroupLabel("Found in this photo", plural(p.found.sumOf { it.count }, "item"))
                if (p.found.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    p.found.forEach { f ->
                        Text(cap(if (f.count > 1) "${f.kind} ×${f.count}" else f.kind), fontSize = 13.sp, color = pal.ink,
                            modifier = Modifier.border(1.dp, pal.rule, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 6.dp))
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f)) {
                        SoftPill("Room: ${cap(p.room)}", Modifier.fillMaxWidth(), Ic.Chevron, iconTurn = 90f) { menu = true }
                        DropdownMenu(menu, { menu = false }) { ROOMS.forEach { r -> DropdownMenuItem({ Text(cap(r)) }, { vm.setRoom(p.id, r); menu = false }) } }
                    }
                    RoundIconButton(Ic.List, "Items in this room") { open(Page.Items(p.room)) }
                }
                if (p.status != "scanning") TextButton({ vm.removePhoto(p.id) }) { Text("Remove photo", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.SemiBold) }
            }
        }
    }
}
