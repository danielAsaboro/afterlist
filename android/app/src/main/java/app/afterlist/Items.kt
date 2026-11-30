package app.afterlist

import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One room's items, or every item grouped by room when [room] is null. A search filters them, best match first. */
@Composable
fun ItemsScreen(vm: AppViewModel, room: String?, back: () -> Unit, onAddLine: () -> Unit) {
    var pricing by remember { mutableStateOf<Item?>(null) }
    var shopping by remember { mutableStateOf<String?>(null) }
    var suggesting by remember { mutableStateOf<List<PriceBatch>?>(null) }
    val inRoom = if (room == null) vm.items else vm.items.filter { it.room == room }
    val searching = vm.query.isNotBlank()
    // Matched on this phone, against the list only.
    val its = remember(vm.query, inRoom) { if (searching) searchItems(vm.query, inRoom).map { it.item } else inRoom }
    val pending = its.filter { it.decision == "pending" }
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val summary = if (inRoom.isEmpty()) null else listSummary(inRoom.size, inRoom.count { it.decision == "pending" }, inRoom.filter { it.decision == "keep" }.sumOf { it.lineTotal })
        item { Header(room?.let(::cap) ?: "All items", back, summary) { RoundIconButton(Ic.Pen, "Add from memory", onAddLine) } }
        // A room's own photos under its title: the proof behind its items.
        val roomPhotos = if (room == null) emptyList() else vm.photos.filter { it.room == room }
        if (roomPhotos.isNotEmpty()) item(key = "strip") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                GroupLabel("Photos", plural(roomPhotos.size, "photo"))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(roomPhotos, key = { it.id }) { ph ->
                        val bmp = rememberPhoto(vm, ph.id)
                        val m = Modifier.size(88.dp).clip(RoundedCornerShape(14.dp)).background(pal.soft)
                        bmp?.let { b -> Image(b.asImageBitmap(), "Photo: ${ph.found.joinToString(", ") { f -> f.kind }.ifBlank { ph.name }}", m, contentScale = ContentScale.Crop) } ?: Box(m)
                    }
                }
            }
        }
        if (inRoom.isNotEmpty()) item(key = "search") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SearchField(vm)
                MatchCount(vm.query, its.size, Modifier.padding(start = 8.dp))
            }
        }
        item {
            val unpriced = if (Ai.cloudConfigured) its.count(::needsPrice) else 0
            val readId = "list:${room ?: "all"}"
            val canRead = vm.canRead && its.any { it.decision == "keep" }
            if (pending.isNotEmpty() || unpriced > 0 || canRead) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (pending.isNotEmpty()) TogglePill("Keep all", false) { pending.forEach { i -> vm.update(i.key) { it.copy(decision = "keep") } } }
                if (unpriced > 0) TogglePill("Suggest prices ($unpriced)", false) { suggesting = priceBatches(its) }
                // The phone's own voice reads what is shown; nothing is sent.
                if (canRead) TogglePill(if (vm.speaking == readId) "Stop reading" else "Read aloud", vm.speaking == readId, Ic.Speaker) { vm.readList(readId, its) }
            }
        }
        if (inRoom.isEmpty()) item {
            EmptyState(Ic.List, room?.let { "Nothing in the $it yet" } ?: "Nothing listed yet", "Add photos of the room, or type what was in it.") {
                DarkPill("Add from memory", Modifier.fillMaxWidth(), Ic.Pen, onClick = onAddLine)
            }
        }
        if (searching) {
            // Search results keep their best-first order, with the room in each card.
            items(its, key = { it.key }) { ItemRow(it, vm, showRoom = room == null) { pricing = it } }
        } else for (r in room?.let { listOf(it) } ?: ROOMS) {
            val group = its.filter { it.room == r }
            if (group.isEmpty()) continue
            if (room == null) item(key = "h-$r") { GroupLabel(cap(r), listSummary(group.size, group.count { it.decision == "pending" }, group.filter { it.decision == "keep" }.sumOf { it.lineTotal })) }
            items(group, key = { it.key }) { ItemRow(it, vm) { pricing = it } }
        }
        if (searching) item(key = "shops") { ShopsButton(vm.query) { shopping = it } }
    }
    pricing?.let { PriceDialog(it, vm) { pricing = null } }
    shopping?.let { ShopsSheet(vm, it) { shopping = null } }
    suggesting?.let { PricesSheet(vm, it) { suggesting = null } }
}

/** One confirmation for the batch: every word that will leave, room by room, then one call per room. */
@Composable
fun PricesSheet(vm: AppViewModel, batches: List<PriceBatch>, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf(false) }
    val n = batches.sumOf { it.items.size }
    val size = batches.sumOf { batchWords(it).toByteArray().size }
    AppSheet("Suggest prices", onClose, closeText = if (done) "Done" else "Close", closeEnabled = !sending) {
                Text("Only these words leave your phone, to Google Search (Firebase AI Logic, Gemini). No photos.", fontSize = 14.sp)
                Column(Modifier.fillMaxWidth().background(pal.soft, RoundedCornerShape(16.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    batches.forEachIndexed { k, b ->
                        if (batches.getOrNull(k - 1)?.room != b.room) Text(cap(b.room), fontSize = 12.sp, color = pal.ink2, modifier = Modifier.padding(top = if (k == 0) 0.dp else 6.dp))
                        b.items.forEach { Text("“${priceWords(it)}”", fontWeight = FontWeight.Bold) }
                    }
                }
                Text("${plural(n, "item")} · ${plural(batches.size, "request")} (one per room) · ${bytes(size)}", fontSize = 13.sp, color = pal.ink2)
                if (!done) DarkPill(if (sending) "Asking the web…" else "Suggest prices", Modifier.fillMaxWidth(), enabled = !sending) {
                    sending = true; status = "Asking the web for prices…"
                    scope.launch {
                        val (found, failed, error) = vm.suggest(batches)
                        status = "${plural(found, "price")} suggested" + (if (failed > 0) ", $failed left blank" else "") + (error?.let { " ($it)" } ?: "") + if (found > 0) ". Accept, edit or skip each one on its card." else ". Try again from any card."
                        sending = false; done = true
                    }
                }
                if (status.isNotEmpty()) Text(status, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
}

/** Under a kept item with no price: the words and an ask, a wait, a suggestion to accept, edit or skip, or a retry. */
@Composable
fun SuggestStrip(it: Item, vm: AppViewModel) {
    if (it.decision != "keep" || it.unitPrice != null || !Ai.cloudConfigured) return
    val uri = LocalUriHandler.current
    val words = priceWords(it)
    Column(Modifier.fillMaxWidth().background(pal.soft, RoundedCornerShape(16.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val s = it.suggested
        when {
            it.key in vm.priceAsking -> Text("Asking the web for a price for “$words”…", fontSize = 13.sp, color = pal.ink2)
            s != null -> {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SourceTag(s.source)
                    Text("Suggestion", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = pal.ink2, modifier = Modifier.border(1.dp, pal.rule, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
                    InfoButton(HelpKey.SUGGESTION)
                    val name = listOf(s.make, s.model).filter(String::isNotBlank).joinToString(" ").ifBlank { it.name }
                    if (s.url.isNotEmpty()) Text(name, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline, modifier = Modifier.weight(1f).clickable { uri.openUri(s.url) })
                    else Text(name, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(usd(s.usd), fontWeight = FontWeight.Bold)
                }
                if (s.why.isNotEmpty()) Text(s.why, fontSize = 13.sp, color = pal.ink2)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TogglePill("Accept", true) { vm.acceptSuggestion(it.key) }
                    TogglePill("Edit", false) { vm.editSuggestion(it.key) }
                    TogglePill("Skip", false) { vm.skipSuggestion(it.key) }
                }
                SearchSuggestion(vm.suggestHtml[it.key])
            }
            else -> {
                it.suggestError?.let { e -> Text("No price yet: $e", fontSize = 13.sp, color = MaterialTheme.colorScheme.error) }
                Text("Only these words leave your phone: “$words”", fontSize = 13.sp)
                TogglePill(if (it.suggestError != null) "Try again" else "Suggest a price", false) { vm.suggestOne(it) }
            }
        }
    }
}

@Composable
fun ItemRow(it: Item, vm: AppViewModel, showRoom: Boolean = false, onPrice: () -> Unit) {
    val uri = LocalUriHandler.current
    var manual by remember(it.key, it.manualUsd) { mutableStateOf(it.manualUsd?.toLong()?.toString() ?: "") }
    Soft(Modifier.fillMaxWidth().alpha(if (it.decision == "reject") 0.55f else 1f)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ItemThumb(it, vm)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(if (it.count > 1) "${cap(it.name)} ×${it.count}" else cap(it.name), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text((if (showRoom) "${cap(it.room)} · " else "") + (if (it.origin == "spoken") "From memory" else plural(it.photoIds.size, "photo") + if (it.devices.size > 1) " · ${it.devices.size} devices" else ""), fontSize = 13.sp, color = pal.ink2)
                }
                if (it.unitPrice != null) Text(usd(it.lineTotal), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                TogglePill("Keep", it.decision == "keep", Ic.Check) { vm.update(it.key) { i -> i.copy(decision = if (i.decision == "keep") "pending" else "keep") } }
                TogglePill("Not ours", it.decision == "reject") { vm.update(it.key) { i -> i.copy(decision = if (i.decision == "reject") "pending" else "reject") } }
            }
            if (it.decision == "keep") Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Field(groupDigits(manual), { v -> manual = v.filter(Char::isDigit); vm.update(it.key) { i -> i.copy(manualUsd = manual.toDoubleOrNull()) } }, modifier = Modifier.width(140.dp), placeholder = it.price?.let { p -> groupDigits(p.usd.toLong().toString()) } ?: "0", number = true, prefix = "$")
                if (it.photoIds.isNotEmpty() && Ai.cloudConfigured) TextButton(onClick = onPrice) { Text(if (it.price == null) "Find model" else "Change", fontWeight = FontWeight.SemiBold) }
            }
            SuggestStrip(it, vm)
            it.price?.let { p ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SourceTag(p.source)
                    p.match?.let { m -> MatchTag(m); InfoButton(HelpKey.MATCH) }
                    val name = listOf(p.make, p.model).filter(String::isNotBlank).joinToString(" ").ifBlank { it.name }
                    val href = p.url ?: p.sources.firstOrNull()?.uri
                    if (href != null) TextButton(onClick = { uri.openUri(href) }, contentPadding = PaddingValues(horizontal = 4.dp)) { Text(name, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    else Text(name, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (it.manualUsd != null) Text(usd(p.usd), fontSize = 12.sp, color = pal.ink2)
                }
            }
            if (it.objects.size > 1 || it.unsure.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                it.objects.forEachIndexed { n, o ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        SeenThumb(o[0], vm, "${it.name} ${n + 1}")
                        Text(if (o.size > 1) "in ${o.size} photos" else "1 photo", fontSize = 11.sp, color = pal.ink2)
                    }
                }
            }
            it.unsure.firstOrNull()?.let { u ->
                Column(Modifier.fillMaxWidth().background(pal.soft, RoundedCornerShape(18.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Same ${it.name}?", fontWeight = FontWeight.SemiBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        SeenThumb(u.a, vm, it.name); SeenThumb(u.b, vm, it.name)
                        Spacer(Modifier.width(4.dp))
                        TogglePill("Same", false) { vm.answer(u.a.id, u.b.id, true) }
                        TogglePill("Different", false) { vm.answer(u.a.id, u.b.id, false) }
                    }
                }
            }
        }
    }
}

/** The item's own picture: where it was seen (a crop), else its first photo, else a pen for an item from memory. */
@Composable
fun ItemThumb(it: Item, vm: AppViewModel) {
    val seen = it.objects.firstOrNull()?.firstOrNull()
    if (seen != null) return SeenThumb(seen, vm, "")
    val m = Modifier.size(56.dp).clip(RoundedCornerShape(14.dp)).background(pal.soft)
    val bmp = rememberPhoto(vm, it.photoIds.firstOrNull())
    if (bmp != null) Image(bmp.asImageBitmap(), null, m, contentScale = ContentScale.Crop)
    else Box(m, contentAlignment = Alignment.Center) { Icon(if (it.origin == "spoken") Ic.Pen else Ic.List, null, tint = pal.ink2, modifier = Modifier.size(22.dp)) }
}

/** A crop of where something was seen, cut on the phone. */
@Composable
fun SeenThumb(s: Seen, vm: AppViewModel, label: String) {
    val crop by produceState<Bitmap?>(null, s.id) {
        value = withContext(Dispatchers.IO) {
            vm.bitmap(s.photoId)?.let { b ->
                val x = (s.box.x * b.width).toInt().coerceIn(0, b.width - 1); val y = (s.box.y * b.height).toInt().coerceIn(0, b.height - 1)
                Bitmap.createBitmap(b, x, y, (s.box.w * b.width).toInt().coerceIn(1, b.width - x), (s.box.h * b.height).toInt().coerceIn(1, b.height - y))
            }
        }
    }
    val m = Modifier.size(56.dp).clip(RoundedCornerShape(14.dp)).border(1.dp, pal.rule, RoundedCornerShape(14.dp))
    crop?.let { Image(it.asImageBitmap(), label, m, contentScale = ContentScale.Crop) } ?: Box(m.background(pal.soft))
}

@Composable
fun MatchTag(match: String) {
    val exact = match == "exact"
    Text(if (exact) "Exact" else "Comparable", fontSize = 11.sp, fontWeight = FontWeight.Bold,
        color = if (exact) pal.ink else pal.ink2,
        modifier = Modifier.border(1.dp, if (exact) pal.ink else pal.rule, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
}

/**
 * The owner drags a box around one item. Printed text is read on the phone; only the crop and that text are sent.
 * The cloud returns up to three products and the owner says which one it is, or that it is only close.
 */
@Composable
fun PriceDialog(item: Item, vm: AppViewModel, onClose: () -> Unit) {
    val bmp = remember(item.key) { item.photoIds.firstOrNull()?.let { vm.bitmap(it) } } ?: return onClose()
    val uri = LocalUriHandler.current
    var rect by remember { mutableStateOf(Rect(0.25f, 0.25f, 0.75f, 0.75f)) }
    var settled by remember { mutableStateOf(rect) }
    var size by remember { mutableStateOf(IntSize.Zero) }
    var status by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var live by remember { mutableStateOf("") }
    var printed by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<Ai.Identified?>(null) }
    val scope = rememberCoroutineScope()
    fun crop(r: Rect = rect): Bitmap? {
        val x = (r.left * bmp.width).toInt().coerceIn(0, bmp.width - 1); val y = (r.top * bmp.height).toInt().coerceIn(0, bmp.height - 1)
        val w = (r.width * bmp.width).toInt().coerceIn(1, bmp.width - x); val h = (r.height * bmp.height).toInt().coerceIn(1, bmp.height - y)
        return if (w < 16 || h < 16) null else Bitmap.createBitmap(bmp, x, y, w, h)
    }
    // Read printed text on this phone each time the crop settles, so the owner sees it before anything is sent.
    LaunchedEffect(settled) { printed = ""; crop(settled)?.let { printed = Ai.readLabel(it) } }
    AppSheet(cap(item.name), onClose, dragToClose = false) {
                Box(Modifier.fillMaxWidth().aspectRatio(bmp.width.toFloat() / bmp.height).clip(RoundedCornerShape(16.dp)).onSizeChanged { size = it }
                    .pointerInput(Unit) {
                        var start = Offset.Zero
                        detectDragGestures(onDragStart = { start = it }, onDragEnd = { settled = rect }) { change, _ ->
                            val a = Offset(start.x / size.width, start.y / size.height)
                            val b = Offset((change.position.x / size.width).coerceIn(0f, 1f), (change.position.y / size.height).coerceIn(0f, 1f))
                            rect = Rect(minOf(a.x, b.x), minOf(a.y, b.y), maxOf(a.x, b.x), maxOf(a.y, b.y))
                        }
                    }) {
                    Image(bmp.asImageBitmap(), null, Modifier.fillMaxSize())
                    Canvas(Modifier.fillMaxSize()) {
                        val r = Rect(rect.left * this.size.width, rect.top * this.size.height, rect.right * this.size.width, rect.bottom * this.size.height)
                        drawRect(Color.Black.copy(alpha = 0.55f), size = androidx.compose.ui.geometry.Size(this.size.width, r.top))
                        drawRect(Color.Black.copy(alpha = 0.55f), topLeft = Offset(0f, r.bottom), size = androidx.compose.ui.geometry.Size(this.size.width, this.size.height - r.bottom))
                        drawRect(Color.Black.copy(alpha = 0.55f), topLeft = Offset(0f, r.top), size = androidx.compose.ui.geometry.Size(r.left, r.height))
                        drawRect(Color.Black.copy(alpha = 0.55f), topLeft = Offset(r.right, r.top), size = androidx.compose.ui.geometry.Size(this.size.width - r.right, r.height))
                        drawRect(CloudBlue, topLeft = r.topLeft, size = r.size, style = Stroke(4f))
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                    crop()?.let { c -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Image(c.asImageBitmap(), null, Modifier.size(96.dp).clip(RoundedCornerShape(12.dp)))
                        Text("Only this leaves your phone", fontSize = 12.sp, color = pal.ink2, fontWeight = FontWeight.Bold)
                    } }
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (printed.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            SourceTag(Source.ON_DEVICE); Text("“$printed”", fontSize = 13.sp)
                        }
                        DarkPill(if (sending) "Searching shops…" else "Find it", enabled = !sending) {
                            val c = crop() ?: return@DarkPill
                            sending = true; status = ""; result = null; live = ""
                            scope.launch {
                                runCatching { vm.identify(item.key, c, printed) { live = it } }
                                    .onSuccess { result = it }
                                    .onFailure { status = "Nothing found: ${it.message}" }
                                sending = false
                            }
                        }
                        if (status.isNotEmpty()) Text(status, fontWeight = FontWeight.Bold)
                        if (sending) HowMatchedLive(live)
                    }
                }
                result?.let { r ->
                    HowMatched(r)
                    r.candidates.forEach { c ->
                        Column(Modifier.fillMaxWidth().background(pal.soft, RoundedCornerShape(18.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                val name = c.name.ifBlank { item.name }
                                if (c.url.isNotEmpty()) Text(name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).clickable { uri.openUri(c.url) }, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)
                                else Text(name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                Text(usd(c.usd), fontWeight = FontWeight.Bold)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { r.source?.let { SourceTag(it) }; PageReadTag(r, c) }
                            if (c.why.isNotEmpty()) Text(c.why, fontSize = 13.sp, color = pal.ink2)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TogglePill("This one", true) { vm.choose(item.key, c, "exact", r); onClose() }
                                TogglePill("Close enough", false) { vm.choose(item.key, c, "close", r); onClose() }
                            }
                        }
                    }
                    SearchSuggestion(r.searchHtml)
                    SoftPill("None of these", Modifier.fillMaxWidth(), onClick = onClose)
                }
    }
}
