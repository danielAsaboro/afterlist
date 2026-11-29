package app.afterlist

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Search by voice with Android's own speech recognition: the on-device recogniser where the phone has one (API 31+),
 * else the system recogniser asked to stay offline. Audio and words never go to Firebase; the words only fill the field.
 */
class Speech(private val context: Context, private val onWords: (String) -> Unit) {
    val available = SpeechRecognizer.isRecognitionAvailable(context) ||
        (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(context))
    var listening by mutableStateOf(false); private set
    /** Why the last try heard nothing, shown under the field; "" when fine. */
    var problem by mutableStateOf(""); private set
    private var rec: SpeechRecognizer? = null

    /** [onDevice] null: the on-device recogniser where there is one. A phone without its language pack retries once with the system one, offline preferred. */
    fun start(onDevice: Boolean? = null) {
        stop()
        problem = ""
        val useOnDevice = onDevice ?: (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(context))
        val r = if (useOnDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) SpeechRecognizer.createOnDeviceSpeechRecognizer(context) else SpeechRecognizer.createSpeechRecognizer(context)
        r.setRecognitionListener(object : RecognitionListener {
            override fun onResults(results: Bundle?) {
                val words = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }
                stop()
                if (words != null) onWords(words) else problem = "Didn’t catch that. Try again, or type."
            }
            override fun onError(error: Int) {
                stop()
                val noPack = error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
                if (useOnDevice && noPack && SpeechRecognizer.isRecognitionAvailable(context)) { start(onDevice = false); return }
                problem = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Didn’t catch that. Try again, or type."
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone not allowed. You can type instead."
                    else -> if (noPack) "Speech isn’t set up for your language on this phone. You can type instead." else "Couldn’t listen just now. You can type instead."
                }
            }
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        rec = r
        listening = true
        r.startListening(intent)
    }

    fun stop() {
        rec?.let { runCatching { it.cancel() }; it.destroy() }
        rec = null
        listening = false
    }
}

/** The search field with its mic. Typing always works; the mic is hidden where the phone has no recogniser. */
@Composable
fun SearchField(vm: AppViewModel, modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val focus = LocalFocusManager.current
    val speech = remember { Speech(ctx) { vm.query = it } }
    DisposableEffect(Unit) { onDispose { speech.stop() } }
    // Asked on the first press of the mic, not before.
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) speech.start() }
    val p = pal
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            vm.query, { vm.query = it }, Modifier.weight(1f), singleLine = true, shape = RoundedCornerShape(50),
            placeholder = { Text("Search your items", maxLines = 1) },
            leadingIcon = { Icon(Ic.Search, null, tint = p.ink2, modifier = Modifier.size(20.dp)) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = p.ink, unfocusedBorderColor = p.rule, focusedContainerColor = p.card, unfocusedContainerColor = p.card,
                cursorColor = p.ink, focusedPlaceholderColor = p.ink2, unfocusedPlaceholderColor = p.ink2,
            ),
        )
        if (speech.available) {
            Spacer(Modifier.width(10.dp))
            val on = speech.listening
            Box(
                Modifier.size(52.dp).clip(CircleShape).background(if (on) p.ink else p.card).border(1.dp, if (on) p.ink else p.rule, CircleShape)
                    .clickable {
                        when {
                            speech.listening -> speech.stop()
                            ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> speech.start()
                            else -> ask.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    }
                    .semantics { contentDescription = "Speak to search"; role = Role.Button; stateDescription = if (on) "Listening" else "" },
                contentAlignment = Alignment.Center,
            ) { Icon(Ic.Mic, null, tint = if (on) p.page else p.ink, modifier = Modifier.size(22.dp)) }
        }
    }
    if (speech.problem.isNotEmpty()) Text(speech.problem, fontSize = 14.sp, color = p.ink2, modifier = Modifier.padding(start = 8.dp).semantics { liveRegion = LiveRegionMode.Polite })
    }
}

/** "3 items match “piano”", shown and announced politely to TalkBack after a pause in typing, not on every key. */
@Composable
fun MatchCount(query: String, n: Int, modifier: Modifier = Modifier) {
    val q = query.trim()
    val text = if (q.isEmpty()) "" else if (n > 0) "${plural(n, "item")} match “$q”" else "Nothing on your list matches “$q”"
    var shown by remember { mutableStateOf(text) }
    LaunchedEffect(text) { if (text.isNotEmpty()) delay(700); shown = text }
    if (shown.isNotEmpty()) Text(shown, fontSize = 14.sp, color = pal.ink2, modifier = modifier.semantics { liveRegion = LiveRegionMode.Polite })
}

/** One search result: where it is; opens the photo it was seen in, or its room. */
@Composable
fun HitRow(vm: AppViewModel, it: Item, open: (Page) -> Unit) {
    val photo = vm.photos.firstOrNull { p -> p.id in it.photoIds }
    val name = cap(it.name)
    val where = if (photo != null) plural(it.photoIds.size, "photo") else if (it.origin == "spoken") "from memory" else "no photo here"
    val rejected = it.decision == "reject"
    val desc = "$name, ${cap(it.room)} · $where${if (rejected) ", marked not ours" else ""}. Open ${if (photo != null) "photo" else "room"}"
    Soft(Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = desc; role = Role.Button }, onClick = { open(if (photo != null) Page.PhotoView(photo.id) else Page.Items(it.room)) }) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
            val bmp = rememberPhoto(vm, photo?.id)
            Box(Modifier.size(52.dp).clip(RoundedCornerShape(14.dp)).background(pal.soft), contentAlignment = Alignment.Center) {
                if (bmp != null) Image(bmp.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                else Icon(if (it.origin == "spoken") Ic.Pen else Ic.List, null, tint = pal.ink2, modifier = Modifier.size(22.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(if (it.count > 1) "$name ×${it.count}" else name, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Tag(cap(it.room))
                    Text(if (rejected) "Not ours" else where, fontSize = 13.sp, color = pal.ink2, maxLines = 1)
                }
            }
            Icon(Ic.Chevron, null, tint = pal.ink2, modifier = Modifier.size(20.dp))
        }
    }
}

/** Under the results: search shops for the owner's words, after showing them exactly what would be sent. */
@Composable
fun ShopsButton(query: String, onOpen: (String) -> Unit) {
    val words = shopWords(query)
    if (words.isEmpty()) return
    if (!Ai.cloudConfigured) { Text("Cloud not configured: searching shops is off.", fontSize = 14.sp, color = pal.ink2); return }
    val p = pal
    val shape = RoundedCornerShape(50)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(shape).background(p.card).border(1.dp, p.rule, shape)
            .clickable(role = Role.Button) { onOpen(words) }.padding(horizontal = 18.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center,
    ) {
        Icon(Ic.Cloud, null, tint = p.ink2, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text("Search shops for “$words”…", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = p.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * Shows the exact words before anything is sent, lets the owner pick which item the price is for (or a new item),
 * then lists up to three products from the cloud for them to confirm.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShopsSheet(vm: AppViewModel, words: String, onClose: () -> Unit) {
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val targets = remember(words) { searchItems(words, vm.items).map { it.item }.filter { it.decision != "reject" }.take(5) }
    val pq = remember(words) { parseQuery(words) }
    var forKey by remember(words) { mutableStateOf(targets.firstOrNull()?.key) }
    var status by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<Ai.Identified?>(null) }
    val p = pal
    ModalBottomSheet(onDismissRequest = onClose, containerColor = p.card, shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Search shops", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).semantics { heading() })
                TextButton(onClick = onClose) { Text("Close", color = p.ink) }
            }
            Column(Modifier.fillMaxWidth().background(p.soft, RoundedCornerShape(18.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Only these words leave your device, to Google Search (Firebase AI Logic, Gemini):", fontSize = 14.sp, color = p.ink2)
                Text("“$words”", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
            Text("Price for", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = p.ink2)
            Column(Modifier.selectableGroup()) {
                val options = targets.map { it.key to "${cap(it.name)} · ${cap(it.room)}" } + (null to "New item: ${labelFrom(words)} · ${cap(pq.room ?: "other")}")
                options.forEach { (key, label) ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp))
                            .selectable(selected = forKey == key, role = Role.RadioButton) { forKey = key }.padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = forKey == key, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = p.ink, unselectedColor = p.ink2))
                        Spacer(Modifier.width(10.dp))
                        Text(label, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            if (result == null) DarkPill(if (sending) "Searching shops…" else "Search shops", Modifier.fillMaxWidth(), Ic.Search, enabled = !sending) {
                sending = true; status = "Searching shops…"
                scope.launch {
                    runCatching { vm.searchShops(words) }
                        .onSuccess { result = it; status = "${plural(it.candidates.size, "match", "matches")} found in the cloud." }
                        .onFailure { status = "Nothing found: ${it.message}" }
                    sending = false
                }
            }
            if (status.isNotEmpty()) Text(status, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            result?.let { r ->
                HowMatched(r)
                r.candidates.forEach { c ->
                    val nm = c.name.ifBlank { words }
                    Column(Modifier.fillMaxWidth().background(p.soft, RoundedCornerShape(18.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (c.url.isNotEmpty()) Text(nm, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).clickable { uri.openUri(c.url) }, textDecoration = TextDecoration.Underline)
                            else Text(nm, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            Text(usd(c.usd), fontWeight = FontWeight.Bold)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { r.source?.let { SourceTag(it) }; PageReadTag(r, c) }
                        if (c.why.isNotEmpty()) Text(c.why, fontSize = 13.sp, color = p.ink2)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(Modifier.semantics(mergeDescendants = true) { contentDescription = "This one: $nm, ${usd(c.usd)}" }) {
                                TogglePill("This one", true) { vm.chooseShop(forKey, words, c, "exact", r); onClose() }
                            }
                            Box(Modifier.semantics(mergeDescendants = true) { contentDescription = "Close enough: $nm, ${usd(c.usd)}" }) {
                                TogglePill("Close enough", false) { vm.chooseShop(forKey, words, c, "close", r); onClose() }
                            }
                        }
                    }
                }
                TextButton(onClick = onClose) { Text("None of these", color = p.ink2) }
            }
        }
    }
}
