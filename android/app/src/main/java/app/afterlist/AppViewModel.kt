package app.afterlist

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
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

data class Sent(val what: String, val bytes: Int)

class AppViewModel(app: Application) : AndroidViewModel(app) {
    val device = "This phone"
    var photos by mutableStateOf(listOf<Photo>()); private set
    var items by mutableStateOf(listOf<Item>()); private set
    var sent by mutableStateOf(listOf<Sent>()); private set
    var limit by mutableStateOf(150_000.0)
    var californiaTotalLoss by mutableStateOf(false)
    var modelState by mutableStateOf("Checking on-device model…"); private set
    var deviceReady by mutableStateOf(false); private set
    var canDownload by mutableStateOf(false); private set
    var busy by mutableStateOf(false); private set
    private var seq = 0
    /** The owner's answers to "Same one?", by pair of sightings. */
    private var answers = mapOf<String, Boolean>()
    private fun remerge(base: List<Item> = items) { items = mergeItems(photos, base, answers) }
    private var scanning = false

    private val dir = File(app.filesDir, "afterlist").apply { File(this, "photos").mkdirs() }
    private val stateFile = File(dir, "state.json")
    fun imageFile(id: String) = File(dir, "photos/$id.jpg")

    init {
        Ai.init(app)
        restore()
        refreshModel()
    }

    fun refreshModel() = viewModelScope.launch {
        val s = runCatching { Ai.status() }.getOrNull()
        deviceReady = s == OnDeviceModelStatus.AVAILABLE
        canDownload = s == OnDeviceModelStatus.DOWNLOADABLE
        modelState = when (s) {
            OnDeviceModelStatus.AVAILABLE -> "On-device model ready"
            OnDeviceModelStatus.DOWNLOADABLE -> "On-device model not downloaded"
            OnDeviceModelStatus.DOWNLOADING -> "Downloading on-device model…"
            else -> "No on-device model on this phone: photos can’t be read"
        }
        if (deviceReady) pump()
    }

    fun download() = viewModelScope.launch {
        modelState = "Downloading on-device model…"; canDownload = false
        runCatching { Ai.download()?.collect { } }
        refreshModel()
    }

    fun add(uris: List<Uri>) = viewModelScope.launch {
        busy = true
        withContext(Dispatchers.IO) {
            val cr = getApplication<Application>().contentResolver
            for (uri in uris) {
                val type = cr.getType(uri) ?: ""
                if (type.startsWith("video/")) frames(uri).forEachIndexed { i, b -> store(b, "Video frame ${i + 1}") }
                else cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }?.let { store(it, uri.lastPathSegment ?: "Photo") }
            }
        }
        busy = false
        save(); pump()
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

    private fun store(b: Bitmap, name: String) {
        val k = minOf(1f, 768f / maxOf(b.width, b.height))
        val small = if (k < 1f) Bitmap.createScaledBitmap(b, (b.width * k).toInt(), (b.height * k).toInt(), true) else b
        val id = synchronized(this) { "p${++seq}" }
        imageFile(id).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        synchronized(this) { photos = photos + Photo(id = id, name = name, device = device) }
    }

    fun bitmap(id: String): Bitmap? = BitmapFactory.decodeFile(imageFile(id).path)

    /** One photo at a time, on this phone only, while the app is open (AICore runs in the foreground only). */
    fun pump() {
        if (scanning || !deviceReady) return
        scanning = true
        viewModelScope.launch {
            try {
                while (true) {
                    val p = photos.firstOrNull { it.status == "waiting" } ?: break
                    setPhoto(p.id) { it.copy(status = "scanning") }
                    val bmp = withContext(Dispatchers.IO) { bitmap(p.id) }
                    try {
                        val r = Ai.scan(bmp ?: error("Can’t read image"))
                        setPhoto(p.id) { it.copy(status = "done", ms = r.ms, found = r.found, room = if (it.roomSetByUser) it.room else r.room) }
                        // Boxes and embeddings to tell objects apart across photos; a failure only loses the grouping.
                        val seen = withContext(Dispatchers.Default) { runCatching { Objects.find(getApplication(), p.id, bmp) }.getOrDefault(emptyList()) }
                        setPhoto(p.id) { it.copy(sightings = seen) }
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

    suspend fun addLine(line: String) {
        val r = Ai.parseLine(line)
        val kind = if (r.kind in KINDS) r.kind else "other"
        val key = itemKey(r.room, kind, r.name)
        if (r.source == Source.IN_CLOUD) sent = sent + Sent("Your words: “$line”", line.toByteArray().size)
        remerge(items.filter { it.key != key } + Item(key = key, room = r.room, kind = kind, label = r.name, count = r.count, devices = listOf(device), decision = "keep", origin = "spoken"))
        save()
    }

    suspend fun identify(key: String, crop: Bitmap, printed: String): Ai.Identified {
        val it = items.first { it.key == key }
        val r = Ai.identify(crop, it.kind, it.label, printed)
        sent = sent + Sent("Crop of ${it.name}" + if (printed.isNotEmpty()) " + printed text" else "", r.bytesSent)
        save()
        return r
    }

    /** The owner picked a candidate: "exact" or "close". */
    fun choose(key: String, c: Candidate, match: String, r: Ai.Identified) {
        val p = Price(c.make, c.model, c.usd, r.sources, Source.IN_CLOUD, r.bytesSent, match, c.url.ifBlank { null }, c.why.ifBlank { null })
        update(key) { i -> i.copy(price = p, decision = if (i.decision == "pending") "keep" else i.decision) }
    }

    fun policyResult() = policy(items, limit, californiaTotalLoss)

    fun sharedFile(): File = File(getApplication<Application>().cacheDir, "afterlist-items.json").apply { writeText(Gson().toJson(toShared(items, device))) }

    fun exportFile(): File = File(getApplication<Application>().cacheDir, "contents-list.csv").apply { writeText(toCsv(items, photos)) }

    fun wipe() {
        dir.deleteRecursively(); File(dir, "photos").mkdirs()
        photos = emptyList(); items = emptyList(); sent = emptyList(); seq = 0; answers = emptyMap()
    }

    private data class Saved(val seq: Int, val photos: List<Photo>, val items: List<Item>, val sent: List<Sent>, val limit: Double, val ca: Boolean, val answers: Map<String, Boolean>? = null)
    fun save() {
        val s = Saved(seq, photos.map { if (it.status == "scanning") it.copy(status = "waiting") else it }, items, sent, limit, californiaTotalLoss, answers)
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
        remerge(s.items.map { it.fixed() })
    }

    val deviceName: String = Build.MODEL
}
