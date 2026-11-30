package app.afterlist

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.gson.Gson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/**
 * One cloud call: what went, its bytes, and the tokens the cloud reported for it (0 in older saves). [cached] is the part of
 * the prompt Gemini says it served from its implicit cache (usageMetadata.cachedContentTokenCount), 0 when none.
 */
data class Sent(val what: String, val bytes: Int, val tokens: Int = 0, val cached: Int = 0)

/** Every model call, by where the SDK says it ran. */
data class Runs(val onDevice: Int = 0, val inCloud: Int = 0) {
    val all get() = onDevice + inCloud
}

class AppViewModel(app: Application) : AndroidViewModel(app) {
    val device = "This phone"
    var photos by mutableStateOf(listOf<Photo>()); private set
    var items by mutableStateOf(listOf<Item>()); private set
    var sent by mutableStateOf(listOf<Sent>()); private set
    var runs by mutableStateOf(Runs()); private set
    var limit by mutableStateOf(150_000.0)
    var californiaTotalLoss by mutableStateOf(false)
    /** The household and policy the list is for. Kept on this phone only; never exported or sent. */
    var household by mutableStateOf("")
    var insurer by mutableStateOf("")
    var policyNumber by mutableStateOf("")
    var modelState by mutableStateOf("Checking on-device model…"); private set
    var deviceReady by mutableStateOf(false); private set
    var canDownload by mutableStateOf(false); private set
    /** The on-device model's own name from the SDK (getModelName), shown in Settings; null when unknown. */
    var modelName by mutableStateOf<String?>(null); private set
    private val prefs = app.getSharedPreferences("afterlist", android.content.Context.MODE_PRIVATE)
    /** Settings opt-in: Gemini Nano 4 (PREVIEW_FAST). Off by default; kept on this phone. */
    val fastModel get() = Ai.fastModel
    var busy by mutableStateOf(false); private set
    /** True only when this phone has no on-device model at all (not merely one still to download). */
    var noDeviceModel by mutableStateOf(false); private set
    /** The owner's yes to the cloud scan, per batch. In memory only: never saved, never assumed for the next batch. */
    private val consent = CloudConsent()
    /** Photos the consent question is open for; empty when it isn't showing. */
    var askingCloud by mutableStateOf(listOf<String>()); private set
    val cloudOffer get() = noDeviceModel && Ai.cloudConfigured && Ai.config.cloudScan
    /** Photos still waiting that the owner hasn't said yes to; with no model they wait until asked again. */
    fun unasked() = photos.filter { it.status == "waiting" && !consent.has(it.id) }.map { it.id }
    fun hasCloudYes(id: String) = consent.has(id)
    private var seq = 0
    /** The owner's answers to "Same one?", by pair of sightings. */
    private var answers = mapOf<String, Boolean>()
    private fun remerge(base: List<Item> = items) { items = mergeItems(photos, base, answers) }
    private var scanning = false
    private var warmed = false

    private val dir = File(app.filesDir, "afterlist").apply { File(this, "photos").mkdirs() }
    private val stateFile = File(dir, "state.json")
    fun imageFile(id: String) = File(dir, "photos/$id.jpg")

    init {
        Ai.init(app)
        Ai.useFastModel(prefs.getBoolean("fastModel", false))
        restore()
        Ai.onRan = { s -> runs = if (s == Source.ON_DEVICE) runs.copy(onDevice = runs.onDevice + 1) else runs.copy(inCloud = runs.inCloud + 1); save() }
        refreshModel()
        // Remote Config: settings can change without a release; the defaults hold until (and unless) it arrives.
        viewModelScope.launch { Ai.loadConfig() }
    }

    fun refreshModel() = viewModelScope.launch {
        val s = runCatching { Ai.status() }.getOrNull()
        deviceReady = s == OnDeviceModelStatus.AVAILABLE
        if (deviceReady && !warmed) { warmed = true; launch { runCatching { Ai.warmUp() } } }
        canDownload = s == OnDeviceModelStatus.DOWNLOADABLE
        noDeviceModel = s != OnDeviceModelStatus.AVAILABLE && s != OnDeviceModelStatus.DOWNLOADABLE && s != OnDeviceModelStatus.DOWNLOADING
        modelName = if (s == OnDeviceModelStatus.AVAILABLE) Ai.modelName() else null
        modelState = when (s) {
            OnDeviceModelStatus.AVAILABLE -> "On-device model ready"
            OnDeviceModelStatus.DOWNLOADABLE -> "On-device model not downloaded"
            OnDeviceModelStatus.DOWNLOADING -> "Downloading on-device model…"
            else -> if (Ai.cloudConfigured) "No on-device model on this phone: photos are read in the cloud only if you say yes" else "No on-device model on this phone: photos can’t be read"
        }
        pump()
    }

    /**
     * Switches every on-device call between the stable model and Gemini Nano 4 (preview), then re-checks: a phone without
     * the preview model says so in the status line and the owner can switch back. Nothing is downloaded until they tap Download.
     */
    fun setFastModel(on: Boolean) {
        prefs.edit().putBoolean("fastModel", on).apply()
        Ai.useFastModel(on)
        warmed = false
        modelState = "Checking on-device model…"
        refreshModel()
    }

    fun download() = viewModelScope.launch {
        modelState = "Downloading on-device model…"; canDownload = false
        runCatching { Ai.download()?.collect { } }
        refreshModel()
    }

    /** What the last add did, in plain words ("Already added: kitchen-1.jpg."); shown and announced politely. */
    var notice by mutableStateOf(""); private set
    /** Earlier scans by file hash ([Intake]): a file added again gets its result back without a model call. */
    private var scanCache = mapOf<String, Intake.CachedScan>()

    private data class Picked(val uri: Uri, val name: String, val video: Boolean, val hash: String)

    private fun displayName(uri: Uri): String = runCatching {
        getApplication<Application>().contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
    }.getOrNull() ?: uri.lastPathSegment ?: "Photo"

    fun add(uris: List<Uri>) = viewModelScope.launch {
        busy = true
        val before = photos.map { it.id }.toSet()
        val cr = getApplication<Application>().contentResolver
        // Each file is hashed once, from its original bytes and on this phone, before any downscaling.
        // No hash (unreadable stream) only means it can't be recognised as a duplicate.
        val picked = withContext(Dispatchers.IO) {
            uris.map { uri -> Picked(uri, displayName(uri), (cr.getType(uri) ?: "").startsWith("video/"), runCatching { cr.openInputStream(uri)!!.use(Intake::sha256Hex) }.getOrDefault("")) }
        }
        val plan = Intake.planAdd(picked.filter { it.hash.isNotEmpty() }, { it.hash }, photos)
        // A file whose earlier copy only failed is read again from scratch.
        synchronized(this@AppViewModel) {
            photos = photos.filter { it.id !in plan.replace }.map { if (it.id in plan.retry) it.copy(status = "waiting", error = null) else it }
        }
        var reused = 0
        withContext(Dispatchers.IO) {
            plan.replace.forEach { imageFile(it).delete() }
            for (f in plan.add + picked.filter { it.hash.isEmpty() }) {
                val hash = f.hash.ifEmpty { null }
                if (f.video) frames(f.uri).forEachIndexed { i, b -> if (store(b, "${f.name} · frame ${i + 1}", hash, i)) reused++ }
                else cr.openInputStream(f.uri)?.use { BitmapFactory.decodeStream(it) }?.let { if (store(it, f.name, hash, null)) reused++ }
            }
        }
        busy = false
        val n = uris.size - plan.dupes.size
        notice = listOf(
            if (n > 0) "Added ${plural(n, "file")}." else "",
            if (reused > 0) "${plural(reused, "photo")} already read before, not read again." else "",
            Intake.alreadyAdded(plan.dupes.map { it.name }),
            if (plan.retry.isNotEmpty()) "Reading ${plural(plan.retry.size, "photo")} again." else "",
        ).filter { it.isNotEmpty() }.joinToString(" ")
        if (reused > 0) remerge()
        save(); pump()
        // This batch only, plus copies of it still unread. Earlier photos the owner said Not now to stay unread until asked from Photos.
        val dupeHashes = plan.dupes.map { it.hash }.toSet()
        if (cloudOffer) askCloud(photos.filter { (it.id !in before || it.hash in dupeHashes) && it.status == "waiting" && !consent.has(it.id) }.map { it.id })
    }

    /** Takes one photo off the list. Its scan stays cached by hash, so adding the file again needs no model call. */
    fun removePhoto(id: String) {
        val p = photos.firstOrNull { it.id == id } ?: return
        if (p.status == "scanning") return
        photos = photos.filter { it.id != id }
        imageFile(id).delete()
        notice = "Removed ${p.name}."
        remerge(); save()
    }

    /** Asks before anything leaves; the answer comes back through [answerCloud]. */
    fun askCloud(ids: List<String>) { if (ids.isNotEmpty() && cloudOffer && askingCloud.isEmpty()) askingCloud = ids }

    /** Not now (or dismissing) sends nothing. */
    fun answerCloud(yes: Boolean) {
        if (yes) consent.grant(askingCloud)
        askingCloud = emptyList()
        pump()
    }

    private fun frames(uri: Uri, everySec: Double = 2.0, max: Int = 12): List<Bitmap> {
        val r = MediaMetadataRetriever()
        return try {
            r.setDataSource(getApplication(), uri)
            val durMs = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: return emptyList()
            val step = maxOf(everySec * 1000, durMs.toDouble() / max)
            generateSequence(minOf(500.0, durMs / 2.0)) { it + step }.takeWhile { it < durMs }.take(max)
                .mapNotNull { r.getFrameAtTime((it * 1000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC) }.toList()
        } catch (e: Exception) { emptyList() } finally { r.release() }
    }

    /** Keeps a small JPEG of [b]; true when an earlier scan of the same file was restored instead of reading it again. */
    private fun store(b: Bitmap, name: String, hash: String?, frame: Int?): Boolean {
        val k = minOf(1f, 768f / maxOf(b.width, b.height))
        val small = if (k < 1f) Bitmap.createScaledBitmap(b, (b.width * k).toInt(), (b.height * k).toInt(), true) else b
        val id = synchronized(this) { "p${++seq}" }
        imageFile(id).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        val fresh = Photo(id = id, name = name, device = device, hash = hash, frame = frame)
        val earlier = Intake.recall(scanCache, fresh)
        synchronized(this) { photos = photos + (earlier ?: fresh) }
        return earlier != null
    }

    fun bitmap(id: String): Bitmap? = BitmapFactory.decodeFile(imageFile(id).path)

    /** One photo at a time, on this phone; in the cloud only on the owner's yes. While the app is open (AICore runs in the foreground only). */
    fun pump() {
        if (scanning) return
        scanning = true
        viewModelScope.launch {
            try {
                while (true) {
                    val p = photos.firstOrNull { it.status == "waiting" && (deviceReady || consent.has(it.id)) } ?: break
                    setPhoto(p.id) { it.copy(status = "scanning") }
                    val bmp = withContext(Dispatchers.IO) { bitmap(p.id) }
                    try {
                        val jpeg = withContext(Dispatchers.IO) { imageFile(p.id).readBytes() }
                        // Every cloud byte is counted as it is sent, on one ledger line per photo.
                        var line = -1
                        val onSend = { n: Int, t: Int ->
                            if (line < 0) { line = sent.size; sent = sent + Sent("Photo “${p.name}”, smaller copy, to scan", 0) }
                            sent = sent.mapIndexed { i, s -> if (i == line) s.copy(bytes = s.bytes + n, tokens = s.tokens + t) else s }
                        }
                        val r = scanGated(p.id, Ai.ScanImage(bmp ?: error("Can’t read image"), jpeg), deviceReady, noDeviceModel, consent, Ai.deviceScan, Ai.cloudScan(onSend))
                        setPhoto(p.id) { it.copy(status = "done", ms = r.ms, source = r.source, found = r.found, room = if (it.roomSetByUser) it.room else r.room) }
                        // Boxes and embeddings to tell objects apart across photos; a failure only loses the grouping.
                        val seen = withContext(Dispatchers.Default) { runCatching { Objects.find(getApplication(), p.id, bmp) }.getOrDefault(emptyList()) }
                        setPhoto(p.id) { it.copy(sightings = seen) }
                        photos.firstOrNull { it.id == p.id }?.let { scanCache = Intake.remember(scanCache, it) }
                    } catch (e: Exception) {
                        setPhoto(p.id) { it.copy(status = "failed", error = e.message ?: e.javaClass.simpleName) }
                    }
                    remerge(); save()
                }
            } finally { scanning = false }
        }
    }

    private fun setPhoto(id: String, f: (Photo) -> Photo) { photos = photos.map { if (it.id == id) f(it) else it } }

    fun setRoom(id: String, room: String) {
        setPhoto(id) { it.copy(room = room, roomSetByUser = true) }
        remerge(); save()
    }

    fun answer(a: String, b: String, same: Boolean) { answers = answers + (pairKey(a, b) to same); remerge(); save() }

    fun update(key: String, f: (Item) -> Item) { items = items.map { if (it.key == key) f(it) else it }; save() }

    /** Reads the owner's line into fields to check: on-device model if there is one, else fixed rules. Sends nothing. */
    suspend fun readLine(line: String): Ai.Line = Ai.parseLine(line, deviceReady)

    /** Only on the owner's tap: their words, shown first, to the cloud; counted on the ledger. */
    suspend fun tidyLine(line: String): Ai.Line = Ai.tidyLineInCloud(line) { n, t, c -> sent = sent + Sent("Your words, to tidy: “$line”", n, t, c); save() }

    /** Adds the fields the owner checked (and maybe corrected). */
    fun addLine(line: String, r: Ai.Line) {
        val kind = if (r.kind in KINDS) r.kind else "other"
        val key = itemKey(r.room, kind, r.name)
        if (r.bytesSent > 0) sent = sent + Sent("Your words: “$line”", r.bytesSent, r.tokens)
        remerge(items.filter { it.key != key } + Item(key = key, room = r.room, kind = kind, label = r.name, count = r.count, devices = listOf(device), decision = "keep", origin = "spoken", manualUsd = r.usd))
        save()
    }

    suspend fun identify(key: String, crop: Bitmap, printed: String, onThinking: (String) -> Unit = {}): Ai.Identified {
        val it = items.first { it.key == key }
        return Ai.identify(crop, it.kind, it.label, printed, { n, t, c ->
            sent = sent + Sent("Crop of ${it.name}" + (if (printed.isNotEmpty()) " + printed text" else ""), n, t, c)
            save()
        }, onThinking)
    }

    /** The owner picked a candidate: "exact" or "close". */
    fun choose(key: String, c: Candidate, match: String, r: Ai.Identified) {
        val p = Price(c.make, c.model, c.usd, r.sources, Source.IN_CLOUD, r.bytesSent, match, c.url.ifBlank { null }, c.why.ifBlank { null })
        update(key) { i -> i.copy(price = p, decision = if (i.decision == "pending") "keep" else i.decision) }
    }

    /** What the owner typed or said to search their own list. Matched on this phone only; never sent unless they search shops. */
    var query by mutableStateOf("")

    /** Only the owner's words leave, shown to them first; counted on the ledger. */
    suspend fun searchShops(words: String, onThinking: (String) -> Unit = {}): Ai.Identified {
        return Ai.searchShops(words, { n, t, c ->
            sent = sent + Sent("Your words, to search shops: “$words”", n, t, c)
            save()
        }, onThinking)
    }

    /**
     * The owner picked a shop candidate ("exact" or "close") for an item on the list, or, with [targetKey] null,
     * for a new item named from their words. Returns the item's name.
     */
    fun chooseShop(targetKey: String?, words: String, c: Candidate, match: String, r: Ai.Identified): String {
        // The cloud call reports where it ran; searchShops is ONLY_IN_CLOUD, so a missing report can only be the cloud.
        val p = Price(c.make, c.model, c.usd, r.sources, r.source ?: Source.IN_CLOUD, r.bytesSent, match, c.url.ifBlank { null }, c.why.ifBlank { null })
        val target = targetKey?.let { k -> items.firstOrNull { it.key == k } }
        if (target != null) {
            update(target.key) { i -> i.copy(price = p, decision = if (i.decision == "pending") "keep" else i.decision) }
            return target.name
        }
        val pq = parseQuery(words)
        val kind = pq.kinds.firstOrNull() ?: "other"
        val room = pq.room ?: "other"
        val name = labelFrom(words)
        val key = itemKey(room, kind, name)
        remerge(items.filter { it.key != key } + Item(key = key, room = room, kind = kind, label = name, count = 1, devices = listOf(device), decision = "keep", origin = "spoken", price = p))
        save()
        return name
    }

    /** Google Search suggestion markup per item, shown with its price suggestion (Google requires it). In memory only. */
    var suggestHtml by mutableStateOf(mapOf<String, String>()); private set

    /** Items whose words are out right now. */
    var priceAsking by mutableStateOf(setOf<String>()); private set

    /**
     * One call per batch, one after another; each item gets a suggestion to accept, edit or skip, or a blank price with a retry.
     * Returns how many got a suggestion, how many didn't, and the last error in the owner's words.
     */
    suspend fun suggest(batches: List<PriceBatch>): Triple<Int, Int, String?> {
        var found = 0; var failed = 0; var error: String? = null
        for (b in batches) {
            val keys = b.items.map { it.key }.toSet()
            priceAsking = priceAsking + keys
            items = items.map { if (it.key in keys) it.copy(suggestError = null) else it }
            try {
                val r = Ai.suggestPrices(b) { n, t, c -> sent = sent + Sent("Item words, to suggest prices: “${b.items.joinToString("; ", transform = ::priceWords)}”", n, t, c); save() }
                // suggestPrices is ONLY_IN_CLOUD, so a response that doesn't report where it ran can only be the cloud (as in chooseShop).
                val share = r.bytesSent / b.items.size
                b.items.forEachIndexed { n, it ->
                    val c = r.perItem[n]
                    if (c != null) found++ else failed++
                    if (c != null && r.searchHtml != null) suggestHtml = suggestHtml + (it.key to r.searchHtml)
                    update(it.key) { i -> if (c != null) i.copy(suggested = Suggested(c.make, c.model, c.usd, c.url, c.why, r.sources, r.source ?: Source.IN_CLOUD, share)) else i.copy(suggestError = "No price found on the web") }
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                error = cloudError(e); failed += b.items.size
                items = items.map { if (it.key in keys) it.copy(suggestError = error) else it }; save()
            } finally {
                priceAsking = priceAsking - keys
            }
        }
        return Triple(found, failed, error)
    }

    /** Keep's one-tap ask for a single item; runs on the view model so scrolling the card away doesn't cancel it. */
    fun suggestOne(it: Item) { viewModelScope.launch { suggest(listOf(PriceBatch(it.room, listOf(it)))) } }

    fun acceptSuggestion(key: String) { suggestHtml = suggestHtml - key; update(key) { i -> i.suggested?.let { i.copy(price = it.accepted(), suggested = null) } ?: i } }
    /** Accept the source, and put its price in the owner's own field to change. */
    fun editSuggestion(key: String) { suggestHtml = suggestHtml - key; update(key) { i -> i.suggested?.let { i.copy(price = it.accepted(), manualUsd = it.usd, suggested = null) } ?: i } }
    fun skipSuggestion(key: String) { suggestHtml = suggestHtml - key; update(key) { i -> i.copy(suggested = null) } }

    /** Which reading is playing ("list:<room or all>" or "letter"), or null. The phone's own on-device voice only (Speak.kt). */
    var speaking by mutableStateOf<String?>(null); private set
    /** True once the phone's speech engine is up with a local English voice; Read aloud is hidden until then. */
    var canRead by mutableStateOf(false); private set
    private val reader = ReadAloud(app) { speaking = it }.also { r -> r.onReady { canRead = true } }
    fun readList(id: String, its: List<Item>) = reader.toggle(id) { listSpeech(its) }
    fun readLetter() = reader.toggle("letter") { letterSpeech(filledLetter()) }
    fun stopReading() = reader.stop()
    override fun onCleared() { reader.shutdown() }

    /** The last letter as the model wrote it, placeholders and all; the owner's details go in only for display. In memory only. */
    var letter by mutableStateOf(""); private set
    fun letterRequest() = letterPrompt(items, policyResult().listed)
    fun filledLetter(text: String = letter) = fillLetter(text, household, insurer, policyNumber)

    /** Sends only the kept list; streams into [letter]. Counted on the ledger only when it ran in the cloud. */
    suspend fun writeLetter(): Ai.Letter {
        letter = ""
        return Ai.writeLetter(letterRequest(), { letter = it }) { n, t, c ->
            sent = sent + Sent("Kept list, to write the cover letter", n, t, c)
            save()
        }.also { letter = it.text }
    }

    fun policyResult() = policy(items, limit, californiaTotalLoss, NoList(Ai.config.noListShare, Ai.config.noListCap))

    fun sharedFile(): File = File(getApplication<Application>().cacheDir, "afterlist-items.json").apply { writeText(Gson().toJson(toShared(items, device))) }

    fun exportFile(): File = File(getApplication<Application>().cacheDir, "contents-list.csv").apply { writeText(toCsv(items, photos)) }

    fun wipe() {
        dir.deleteRecursively(); File(dir, "photos").mkdirs()
        photos = emptyList(); items = emptyList(); sent = emptyList(); runs = Runs(); seq = 0; answers = emptyMap(); consent.clear(); scanCache = emptyMap(); notice = ""
        household = ""; insurer = ""; policyNumber = ""; letter = ""
    }

    private data class Saved(val seq: Int, val photos: List<Photo>, val items: List<Item>, val sent: List<Sent>, val limit: Double, val ca: Boolean, val answers: Map<String, Boolean>? = null, val household: String? = null, val insurer: String? = null, val policyNumber: String? = null, val runs: Runs? = null, val scans: Map<String, Intake.CachedScan>? = null)
    fun save() {
        val s = Saved(seq, photos.map { if (it.status == "scanning") it.copy(status = "waiting") else it }, items, sent, limit, californiaTotalLoss, answers, household, insurer, policyNumber, runs, scanCache)
        runCatching { stateFile.writeText(Gson().toJson(s)) }
    }
    private fun restore() {
        val s = runCatching { Gson().fromJson(stateFile.readText(), Saved::class.java) }.getOrNull() ?: return
        // Gson skips Kotlin defaults, so lists added later come back null from older saves.
        @Suppress("SENSELESS_COMPARISON", "USELESS_ELVIS")
        fun Photo.fixed() = copy(sightings = sightings ?: emptyList())
        @Suppress("SENSELESS_COMPARISON", "USELESS_ELVIS")
        fun Item.fixed() = copy(objects = objects ?: emptyList(), unsure = unsure ?: emptyList())
        seq = s.seq; photos = s.photos.map { it.fixed() }; sent = s.sent; limit = s.limit; californiaTotalLoss = s.ca
        answers = s.answers ?: emptyMap()
        runs = s.runs ?: Runs()
        scanCache = s.scans ?: emptyMap()
        household = s.household ?: ""; insurer = s.insurer ?: ""; policyNumber = s.policyNumber ?: ""
        remerge(s.items.map { it.fixed() })
    }

    val deviceName: String = Build.MODEL
}
