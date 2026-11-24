package app.afterlist

import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

val DeviceGreen = Color(0xFF146C43)
val CloudBlue = Color(0xFF0B57D0)
fun usd(v: Double): String = NumberFormat.getCurrencyInstance(Locale.US).apply { maximumFractionDigits = 0 }.format(v)
fun bytes(n: Int) = if (n < 1024) "$n bytes" else "%.1f KB".format(n / 1024.0)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            // Same paper-and-ink palette as the web app (design.md); colour is kept for where something ran.
            val dark = isSystemInDarkTheme()
            val scheme = if (dark) darkColorScheme(
                primary = Color(0xFFF1EFE9), onPrimary = Color(0xFF161615), background = Color(0xFF161615), surface = Color(0xFF161615),
                onSurface = Color(0xFFF1EFE9), onSurfaceVariant = Color(0xFFB4B0A6), surfaceVariant = Color(0xFF1F1F1D),
                surfaceContainer = Color(0xFF1F1F1D), surfaceContainerHigh = Color(0xFF242422), surfaceContainerHighest = Color(0xFF2A2A27),
                outline = Color(0xFF55534E), outlineVariant = Color(0xFF34332F), secondaryContainer = Color(0xFF34332F), onSecondaryContainer = Color(0xFFF1EFE9), error = Color(0xFFF2A097),
            ) else lightColorScheme(
                primary = Color(0xFF1B1B1A), onPrimary = Color(0xFFFBFAF7), background = Color(0xFFFBFAF7), surface = Color(0xFFFBFAF7),
                onSurface = Color(0xFF1B1B1A), onSurfaceVariant = Color(0xFF55534E), surfaceVariant = Color(0xFFFFFFFF),
                surfaceContainer = Color(0xFFFFFFFF), surfaceContainerHigh = Color(0xFFFFFFFF), surfaceContainerHighest = Color(0xFFF3F1EC),
                outline = Color(0xFFB9B5AB), outlineVariant = Color(0xFFDEDBD3), secondaryContainer = Color(0xFFE9E6DE), onSecondaryContainer = Color(0xFF1B1B1A), error = Color(0xFFA3261A),
            )
            val corner = RoundedCornerShape(6.dp)
            MaterialTheme(colorScheme = scheme, shapes = Shapes(extraSmall = corner, small = corner, medium = RoundedCornerShape(10.dp), large = RoundedCornerShape(12.dp))) {
                Surface(Modifier.fillMaxSize()) { App() }
            }
        }
    }
}

@Composable
fun SourceTag(source: Source, ms: Long? = null) {
    val c = if (source == Source.ON_DEVICE) DeviceGreen else CloudBlue
    Text(
        if (source == Source.ON_DEVICE) "On this device" + (ms?.let { " · %.1f s".format(it / 1000.0) } ?: "") else "Cloud",
        color = c, fontSize = 12.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.background(c.copy(alpha = 0.12f), RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

@Composable
fun App(vm: AppViewModel = viewModel()) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    var line by remember { mutableStateOf("") }
    var lineError by remember { mutableStateOf<String?>(null) }
    var pricing by remember { mutableStateOf<Item?>(null) }
    var confirmWipe by remember { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(50)) { uris -> if (uris.isNotEmpty()) vm.add(uris) }

    LazyColumn(Modifier.fillMaxSize().safeDrawingPadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Text("Afterlist", fontSize = 26.sp, fontWeight = FontWeight.Bold)
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                Box(Modifier.size(8.dp).clip(RoundedCornerShape(4.dp)).background(if (vm.deviceReady) DeviceGreen else Color(0xFFE08A00)))
                Spacer(Modifier.width(6.dp))
                Text(vm.modelState, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (vm.canDownload) TextButton(onClick = { vm.download() }) { Text("Download on-device model") }
        }
        item {
            Button(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) }, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                Text(if (vm.photos.isEmpty()) "Add photos and videos of your home" else "Add more", fontWeight = FontWeight.Bold)
            }
            if (vm.busy) LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp))
        }
        if (vm.photos.isNotEmpty()) {
            item {
                Text("Photos · ${vm.photos.count { it.status == "done" }} of ${vm.photos.size} read on this phone", fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) { items(vm.photos, key = { it.id }) { PhotoCard(it, vm) } }
            }
        }
        item {
            Text("What you owned", fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(line, { line = it }, Modifier.weight(1f), placeholder = { Text("Mum’s Yamaha piano, lounge", maxLines = 1, overflow = TextOverflow.Ellipsis) }, singleLine = true)
                Spacer(Modifier.width(8.dp))
                Button(enabled = line.isNotBlank(), onClick = {
                    val l = line.trim(); lineError = null
                    scope.launch { runCatching { vm.addLine(l) }.onSuccess { line = "" }.onFailure { lineError = it.message } }
                }) { Text("Add") }
            }
            lineError?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp) }
        }
        for (room in ROOMS) {
            val its = vm.items.filter { it.room == room }
            if (its.isEmpty()) continue
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(room.replaceFirstChar { it.uppercase() }, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.weight(1f))
                    if (its.any { it.decision == "pending" }) TextButton(onClick = { its.filter { it.decision == "pending" }.forEach { i -> vm.update(i.key) { it.copy(decision = "keep") } } }) { Text("Keep all") }
                }
            }
            items(its, key = { it.key }) { ItemRow(it, vm) { pricing = it } }
        }
        item {
            val pr = vm.policyResult()
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Claim", fontWeight = FontWeight.Bold)
                    var limitText by remember { mutableStateOf(vm.limit.toLong().toString()) }
                    OutlinedTextField(limitText, { limitText = it.filter(Char::isDigit); vm.limit = limitText.toDoubleOrNull() ?: 0.0; vm.save() }, label = { Text("Contents limit (USD)") }, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(vm.californiaTotalLoss, { vm.californiaTotalLoss = it; vm.save() }); Text("California total loss")
                    }
                    Row { Text("Listed"); Spacer(Modifier.weight(1f)); Text(usd(pr.listed)) }
                    if (vm.californiaTotalLoss) Row { Text("Paid without a list"); Spacer(Modifier.weight(1f)); Text(usd(pr.advance)) }
                    HorizontalDivider()
                    Row { Text("Your list unlocks", fontWeight = FontWeight.Bold, fontSize = 18.sp); Spacer(Modifier.weight(1f)); Text(usd(pr.unlocks), fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                    if (pr.unpriced > 0) Text("${pr.unpriced} kept item${if (pr.unpriced > 1) "s" else ""} without a price", fontSize = 12.sp)
                    Button(onClick = {
                        val uri = FileProvider.getUriForFile(ctx, "app.afterlist.files", vm.exportFile())
                        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/csv").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Export list"))
                    }, modifier = Modifier.fillMaxWidth()) { Text("Export list") }
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Where your data went", fontWeight = FontWeight.Bold)
                Row { Text("Read on this phone"); Spacer(Modifier.weight(1f)); Text("${vm.photos.count { it.status == "done" }} photos") }
                Row { Text("Sent to cloud"); Spacer(Modifier.weight(1f)); Text(bytes(vm.sent.sumOf { it.bytes })) }
                if (vm.sent.isEmpty()) Text("No photo has left this phone", fontSize = 12.sp)
                OutlinedButton(onClick = {
                    val uri = FileProvider.getUriForFile(ctx, "app.afterlist.files", vm.sharedFile())
                    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share list"))
                }) { Text("Share list to another device") }
                vm.sent.forEach { Text("${it.what} · ${bytes(it.bytes)}", fontSize = 12.sp) }
                TextButton(onClick = { confirmWipe = true }) { Text("Delete everything from this phone", color = MaterialTheme.colorScheme.error) }
            }
        }
    }
    if (confirmWipe) AlertDialog(
        onDismissRequest = { confirmWipe = false },
        title = { Text("Delete every photo, item and price from this phone?") },
        confirmButton = { TextButton(onClick = { vm.wipe(); confirmWipe = false }) { Text("Delete everything", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirmWipe = false }) { Text("Cancel") } },
    )
    pricing?.let { PriceDialog(it, vm) { pricing = null } }
}

@Composable
fun PhotoCard(p: Photo, vm: AppViewModel) {
    val bmp = remember(p.id) { vm.bitmap(p.id) }
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.width(180.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        bmp?.let {
            Image(it.asImageBitmap(), null, contentScale = ContentScale.Crop,
                modifier = Modifier.size(180.dp, 135.dp).clip(RoundedCornerShape(8.dp))
                    .then(if (p.status == "scanning") Modifier.border(3.dp, DeviceGreen, RoundedCornerShape(8.dp)) else Modifier))
        }
        when (p.status) {
            "done" -> SourceTag(Source.ON_DEVICE, p.ms)
            "scanning" -> Text("Reading…", fontSize = 12.sp, fontWeight = FontWeight.Bold)
            "failed" -> Text("Not read: ${p.error}", fontSize = 12.sp, color = MaterialTheme.colorScheme.error, maxLines = 2, overflow = TextOverflow.Ellipsis)
            else -> Text(if (vm.deviceReady) "Waiting" else "Not read yet", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Box {
            OutlinedButton(onClick = { menu = true }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp), modifier = Modifier.height(32.dp)) { Text(p.room.replaceFirstChar { it.uppercase() } + " ▾", fontSize = 12.sp) }
            DropdownMenu(menu, { menu = false }) { ROOMS.forEach { r -> DropdownMenuItem({ Text(r) }, { vm.setRoom(p.id, r); menu = false }) } }
        }
        Text(p.found.joinToString(", ") { if (it.count > 1) "${it.kind} ×${it.count}" else it.kind }, fontSize = 11.sp, maxLines = 4, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun ItemRow(it: Item, vm: AppViewModel, onPrice: () -> Unit) {
    val uri = LocalUriHandler.current
    var manual by remember(it.key) { mutableStateOf(it.manualUsd?.toLong()?.toString() ?: "") }
    OutlinedCard(Modifier.fillMaxWidth().alpha(if (it.decision == "reject") 0.5f else 1f), border = BorderStroke(if (it.decision == "keep") 2.dp else 1.dp, if (it.decision == "keep") MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(if (it.count > 1) "${it.name.replaceFirstChar(Char::uppercase)} ×${it.count}" else it.name.replaceFirstChar(Char::uppercase), fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(8.dp))
                Text(if (it.origin == "spoken") "From memory" else "${it.photoIds.size} photo${if (it.photoIds.size > 1) "s" else ""}" + if (it.devices.size > 1) " · ${it.devices.size} devices" else "", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.weight(1f))
                if (it.unitPrice != null) Text(usd(it.lineTotal), fontWeight = FontWeight.Bold)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                FilterChip(it.decision == "keep", { vm.update(it.key) { i -> i.copy(decision = if (i.decision == "keep") "pending" else "keep") } }, { Text("Keep") })
                FilterChip(it.decision == "reject", { vm.update(it.key) { i -> i.copy(decision = if (i.decision == "reject") "pending" else "reject") } }, { Text("Not ours") })
                if (it.decision == "keep") {
                    OutlinedTextField(manual, { v -> manual = v.filter(Char::isDigit); vm.update(it.key) { i -> i.copy(manualUsd = manual.toDoubleOrNull()) } }, Modifier.width(96.dp), placeholder = { Text("$") }, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number))
                    if (it.photoIds.isNotEmpty() && Ai.cloudConfigured) TextButton(onClick = onPrice) { Text(if (it.price == null) "Find model" else "Change") }
                }
            }
            it.price?.let { p ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SourceTag(p.source)
                    p.match?.let { m -> MatchTag(m) }
                    val name = listOf(p.make, p.model).filter(String::isNotBlank).joinToString(" ").ifBlank { it.name }
                    val href = p.url ?: p.sources.firstOrNull()?.uri
                    if (href != null) TextButton(onClick = { uri.openUri(href) }, contentPadding = PaddingValues(horizontal = 4.dp)) { Text(name, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    else Text(name, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(usd(p.usd), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (it.objects.size > 1 || it.unsure.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                it.objects.forEachIndexed { n, o ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        SeenThumb(o[0], vm, "${it.name} ${n + 1}")
                        Text(if (o.size > 1) "in ${o.size} photos" else "1 photo", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            it.unsure.firstOrNull()?.let { u ->
                Column(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp)).padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Same ${it.name}?", fontWeight = FontWeight.Bold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        SeenThumb(u.a, vm, it.name); SeenThumb(u.b, vm, it.name)
                        OutlinedButton(onClick = { vm.answer(u.a.id, u.b.id, true) }) { Text("Same") }
                        OutlinedButton(onClick = { vm.answer(u.a.id, u.b.id, false) }) { Text("Different") }
                    }
                }
            }
        }
    }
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
    val m = Modifier.size(56.dp).clip(RoundedCornerShape(6.dp)).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp))
    crop?.let { Image(it.asImageBitmap(), label, m, contentScale = ContentScale.Crop) } ?: Box(m.background(MaterialTheme.colorScheme.surfaceVariant))
}

@Composable
fun MatchTag(match: String) {
    val exact = match == "exact"
    Text(if (exact) "Exact" else "Comparable", fontSize = 11.sp, fontWeight = FontWeight.Bold,
        color = if (exact) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.border(1.dp, if (exact) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 1.dp))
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
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(item.name.replaceFirstChar(Char::uppercase), maxLines = 1, overflow = TextOverflow.Ellipsis) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.fillMaxWidth().aspectRatio(bmp.width.toFloat() / bmp.height).onSizeChanged { size = it }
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
                        Image(c.asImageBitmap(), null, Modifier.size(96.dp))
                        Text("Only this leaves your phone", fontSize = 11.sp, color = CloudBlue, fontWeight = FontWeight.Bold)
                    } }
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (printed.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            SourceTag(Source.ON_DEVICE); Text("“$printed”", fontSize = 13.sp)
                        }
                        Button(enabled = !sending, onClick = {
                            val c = crop() ?: return@Button
                            sending = true; status = ""; result = null
                            scope.launch {
                                runCatching { vm.identify(item.key, c, printed) }
                                    .onSuccess { result = it }
                                    .onFailure { status = "Nothing found: ${it.message}" }
                                sending = false
                            }
                        }) { Text(if (sending) "Searching shops…" else "Find it") }
                        if (status.isNotEmpty()) Text(status, fontWeight = FontWeight.Bold)
                    }
                }
                result?.let { r ->
                    r.candidates.forEach { c ->
                        OutlinedCard(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    val name = c.name.ifBlank { item.name }
                                    if (c.url.isNotEmpty()) Text(name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).clickable { uri.openUri(c.url) }, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)
                                    else Text(name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                    Text(usd(c.usd), fontWeight = FontWeight.Bold)
                                }
                                if (c.why.isNotEmpty()) Text(c.why, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = { vm.choose(item.key, c, "exact", r); onClose() }) { Text("This one") }
                                    OutlinedButton(onClick = { vm.choose(item.key, c, "close", r); onClose() }) { Text("Close enough") }
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { if (result != null) TextButton(onClick = onClose) { Text("None of these") } },
        dismissButton = { TextButton(onClick = onClose) { Text("Close") } },
    )
}
