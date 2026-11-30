package app.afterlist

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.util.Locale

@Composable
fun SettingsScreen(vm: AppViewModel) {
    val ctx = LocalContext.current
    var confirmWipe by remember { mutableStateOf(false) }
    var writing by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        val sentBytes = vm.sent.sumOf { it.bytes }
        PageTitle("Settings", (if (vm.deviceReady) "On-device ready" else if (vm.canDownload) "Model not downloaded" else "No on-device model") + " · " + if (sentBytes > 0) "${bytes(sentBytes)} sent to cloud" else "Nothing sent to cloud")
        SectionLabel("On-device model", Modifier.padding(top = 12.dp), info = HelpKey.MODEL)
        Soft(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconBadge(Ic.Phone, if (vm.deviceReady) DeviceGreen else pal.ink2)
                    Spacer(Modifier.width(14.dp))
                    Text(vm.modelState, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                }
                vm.modelName?.let { Text("Model: $it", fontSize = 13.sp, color = pal.ink2) }
                if (vm.canDownload) DarkPill("Download on-device model", Modifier.fillMaxWidth(), Ic.Export) { vm.download() }
                HorizontalDivider(color = pal.rule)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Faster on-device model (preview)", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                        Text("Gemini Nano 4, on phones that have it. Still on this phone; off uses the stable model.", fontSize = 13.sp, color = pal.ink2)
                    }
                    Spacer(Modifier.width(12.dp))
                    Switch(vm.fastModel, { vm.setFastModel(it) }, modifier = Modifier.semantics { contentDescription = "Faster on-device model (preview)" })
                }
            }
        }
        SectionLabel("Where your data went", Modifier.padding(top = 12.dp), info = HelpKey.DATA)
        Soft(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                LedgerRow(Ic.Phone, DeviceGreen, "Read on this phone", plural(vm.photos.count { it.status == "done" && it.source != Source.IN_CLOUD }, "photo"))
                LedgerRow(Ic.Cloud, CloudBlue, "Sent to cloud", bytes(vm.sent.sumOf { it.bytes }))
                LedgerRow(Ic.Check, DeviceGreen, "AI runs on this device", vm.runs.let { r -> if (r.all == 0) "—" else "${Math.round(100.0 * r.onDevice / r.all)}% · ${r.onDevice} of ${r.all}" })
                GroupLabel("What was sent")
                if (vm.sent.isEmpty()) Text("No photo has left this phone", fontSize = 13.sp, color = pal.ink2)
                vm.sent.forEachIndexed { n, it ->
                    if (n > 0) HorizontalDivider(color = pal.rule)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(it.what, fontSize = 14.sp, modifier = Modifier.weight(1f))
                        Text(bytes(it.bytes) + (if (it.tokens > 0) " · ${String.format(Locale.US, "%,d", it.tokens)} tokens" else "") + (if (it.cached > 0) " (${String.format(Locale.US, "%,d", it.cached)} from cache)" else ""), fontSize = 13.sp, color = pal.ink2, textAlign = TextAlign.End, modifier = Modifier.widthIn(max = 150.dp))
                    }
                }
            }
        }
        SectionLabel("Your list", Modifier.padding(top = 12.dp))
        Soft(Modifier.fillMaxWidth()) {
            NavRow(Ic.Export, "Export list") { exportList(ctx, vm) }
            if (vm.items.any { it.decision == "keep" }) {
                HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = pal.rule)
                NavRow(Ic.Pen, "Write cover letter") { writing = true }
            }
            if (vm.canRead) {
                HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = pal.rule)
                NavRow(Ic.Speaker, if (vm.speaking == "list:all") "Stop reading the list" else "Read the list aloud") { vm.readList("list:all", vm.items) }
            }
            HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = pal.rule)
            NavRow(Ic.Share, "Share list to another device") { shareList(ctx, vm) }
        }
        Soft(Modifier.fillMaxWidth()) {
            NavRow(Ic.Trash, "Delete everything from this phone", MaterialTheme.colorScheme.error) { confirmWipe = true }
        }
    }
    if (writing) LetterSheet(vm) { writing = false }
    if (confirmWipe) AlertDialog(
        onDismissRequest = { confirmWipe = false },
        containerColor = pal.card,
        title = { Text("Delete every photo, item and price from this phone?") },
        confirmButton = { TextButton(onClick = { vm.wipe(); confirmWipe = false }) { Text("Delete everything", color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirmWipe = false }) { Text("Cancel") } },
    )
}

@Composable
private fun IconBadge(icon: ImageVector, tint: Color) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(tint.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(20.dp))
    }
}

/** Green and blue here mean only where something ran: on this phone, or in the cloud. */
@Composable
private fun LedgerRow(icon: ImageVector, tint: Color, label: String, value: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconBadge(icon, tint)
        Spacer(Modifier.width(14.dp))
        Text(label, fontSize = 15.sp, modifier = Modifier.weight(1f))
        Text(value, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun NavRow(icon: ImageVector, label: String, color: Color = pal.ink, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = color, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(14.dp))
        Text(label, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = color, modifier = Modifier.weight(1f))
        Icon(Ic.Chevron, null, tint = pal.ink2, modifier = Modifier.size(18.dp))
    }
}

/** Sends only the kept list, after the owner taps Write letter. The owner's details are filled in on this phone. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LetterSheet(vm: AppViewModel, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val clip = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val kept = vm.items.count { it.decision == "keep" }
    val size = remember(vm.items) { vm.letterRequest().toByteArray(Charsets.UTF_8).size }
    var sending by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf(vm.letter.isNotEmpty()) }
    var result by remember { mutableStateOf<Ai.Letter?>(null) }
    var ms by remember { mutableStateOf<Long?>(null) }
    var error by remember { mutableStateOf("") }
    val text = vm.filledLetter()
    val p = pal
    DisposableEffect(Unit) { onDispose { if (vm.speaking == "letter") vm.stopReading() } }
    ModalBottomSheet(onDismissRequest = onClose, containerColor = p.card, shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            SheetTitle("Cover letter", onClose)
            Text("Sends only your kept list (${plural(kept, "item")}, ${bytes(size)}). Your name, insurer and policy number are filled in on this device.", fontSize = 14.sp, color = p.ink2)
            DarkPill(if (sending) "Writing…" else "Write letter", Modifier.fillMaxWidth(), Ic.Pen, enabled = !sending) {
                sending = true; done = false; result = null; error = ""
                val t0 = System.currentTimeMillis()
                scope.launch {
                    runCatching { vm.writeLetter() }
                        .onSuccess { result = it; ms = System.currentTimeMillis() - t0; done = true }
                        .onFailure { error = "Not written: ${it.message}" }
                    sending = false
                }
            }
            Box(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                result?.let { SourceTag(it.source, ms) }
                if (error.isNotEmpty()) Text(error, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.error)
            }
            if (text.isNotEmpty()) SelectionContainer {
                Text(text, fontSize = 15.sp, modifier = Modifier.fillMaxWidth().background(p.soft, RoundedCornerShape(18.dp)).padding(14.dp))
            }
            if (done && text.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TogglePill("Copy", false) { clip.setText(AnnotatedString(text)) }
                if (vm.canRead) TogglePill(if (vm.speaking == "letter") "Stop reading" else "Read aloud", vm.speaking == "letter", Ic.Speaker) { vm.readLetter() }
                TogglePill("Share", false) {
                    ctx.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, text), "Share letter"))
                }
            }
        }
    }
}
