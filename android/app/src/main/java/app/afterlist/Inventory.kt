package app.afterlist

import com.google.gson.annotations.SerializedName
import kotlin.math.max
import kotlin.math.min

enum class Source { @SerializedName("on_device") ON_DEVICE, @SerializedName("in_cloud") IN_CLOUD }

data class Found(val kind: String, val count: Int)

data class Photo(
    val id: String,
    val name: String,
    val device: String,
    val room: String = "other",
    val roomSetByUser: Boolean = false,
    val status: String = "waiting", // waiting | scanning | done | failed
    val ms: Long? = null,
    /** Where the scan really ran (null in saves from before the cloud scan: those all ran on this phone). */
    val source: Source? = null,
    val error: String? = null,
    val found: List<Found> = emptyList(),
    /** Object boxes with embeddings from the on-device detector. Never leave the device. */
    val sightings: List<Sighting> = emptyList(),
    /** SHA-256 of the original file, computed on this phone ([Intake]); a video's frames share it. */
    val hash: String? = null,
    /** Which frame of a video this is, from 0. */
    val frame: Int? = null,
)

data class Link(val title: String, val uri: String)
/** [match] is the owner's verdict on the cloud's candidate: "exact" or "close". */
data class Price(val make: String, val model: String, val usd: Double, val sources: List<Link>, val source: Source, val bytesSent: Int, val match: String? = null, val url: String? = null, val why: String? = null)

/** One product the cloud thinks the crop shows. Same JSON as the web and iOS apps. */
data class Candidate(val make: String, val model: String, val usd: Double, val url: String, val why: String) {
    val name get() = listOf(make, model).filter(String::isNotBlank).joinToString(" ")
}

/** The model replies with JSON somewhere in its text (search grounding rules out a response schema). */
fun parseCandidates(text: String): List<Candidate> {
    val a = text.indexOf('{'); val b = text.lastIndexOf('}')
    if (a < 0 || b < a) return emptyList()
    val list = runCatching { org.json.JSONObject(text.substring(a, b + 1)).optJSONArray("candidates") }.getOrNull() ?: return emptyList()
    return (0 until list.length()).mapNotNull { i -> cleanCandidate(list.optJSONObject(i)) }.take(3)
}

/** One candidate from model JSON: a positive price, trimmed text, and a link only if it is http(s). */
fun cleanCandidate(c: org.json.JSONObject?): Candidate? {
    c ?: return null
    val usd = c.optDouble("usd", 0.0)
    if (usd.isNaN() || usd <= 0) return null
    val url = c.optString("url")
    return Candidate(c.optString("make").trim(), c.optString("model").trim(), Math.round(usd).toDouble(), if (url.startsWith("http://") || url.startsWith("https://")) url else "", c.optString("why").trim())
}

/** A price the web suggested from words only. Counted nowhere until the owner accepts it. Same fields as web and iOS. */
data class Suggested(val make: String, val model: String, val usd: Double, val url: String, val why: String, val sources: List<Link>, val source: Source, val bytesSent: Int) {
    /** Accepted, it becomes a comparable price: the owner never said it is the exact product. */
    fun accepted() = Price(make, model, usd, sources, source, bytesSent, "close", url.ifBlank { null }, why.ifBlank { null })
}

data class Item(
    val key: String,
    val room: String,
    val kind: String,
    val label: String? = null,
    val count: Int,
    val photoIds: List<String> = emptyList(),
    val devices: List<String> = emptyList(),
    val decision: String = "pending", // pending | keep | reject
    val price: Price? = null,
    val manualUsd: Double? = null,
    /** A words-only web suggestion waiting for the owner to accept, edit or skip. */
    val suggested: Suggested? = null,
    /** Why the last suggestion failed; the price stays blank with a retry. */
    val suggestError: String? = null,
    val origin: String = "photo", // photo | spoken
    /** One entry per real object told apart across photos, best view first. */
    val objects: List<List<Seen>> = emptyList(),
    val unsure: List<Unsure> = emptyList(),
) {
    val name get() = label ?: kind
    val unitPrice get() = manualUsd ?: price?.usd
    val lineTotal get() = (unitPrice ?: 0.0) * count
}

fun itemKey(room: String, kind: String, label: String? = null) = "$room|$kind|${label ?: ""}".lowercase()

/** Same rules as web and iOS: one item per kind per room; count is the largest in any single photo,
 *  unless the detector tells more objects apart across photos. */
fun mergeItems(photos: List<Photo>, previous: List<Item>, answers: Map<String, Boolean> = emptyMap()): List<Item> {
    val byKey = LinkedHashMap<String, Item>()
    val sightings = LinkedHashMap<String, List<Sighting>>()
    for (p in photos) {
        if (p.status != "done") continue
        for (f in p.found) {
            val key = itemKey(p.room, f.kind)
            val it = byKey[key] ?: Item(key = key, room = p.room, kind = f.kind, count = 0)
            byKey[key] = it.copy(
                count = max(it.count, f.count),
                photoIds = if (p.id in it.photoIds) it.photoIds else it.photoIds + p.id,
                devices = if (p.device in it.devices) it.devices else it.devices + p.device,
            )
        }
        val kinds = p.found.map { it.kind }.toSet()
        for (s in p.sightings) {
            val kind = DETECTOR_KINDS[s.label]?.firstOrNull { it in kinds } ?: continue
            val key = itemKey(p.room, kind)
            sightings[key] = (sightings[key] ?: emptyList()) + s
        }
    }
    fun seen(s: Sighting) = Seen(s.id, s.photoId, s.box)
    for ((key, list) in sightings) {
        val it = byKey.getValue(key)
        val g = group(list, answers)
        val objects = g.groups.filter { it.size > 1 || it[0].score >= SURE }.map { it.map(::seen) }
        byKey[key] = it.copy(count = max(it.count, objects.size), objects = objects, unsure = g.unsure.map { (a, b, sim) -> Unsure(seen(a), seen(b), sim) })
    }
    for (old in previous) {
        val now = byKey[old.key]
        if (now != null) byKey[old.key] = now.copy(decision = old.decision, price = old.price, manualUsd = old.manualUsd, suggested = old.suggested, suggestError = old.suggestError)
        else if (old.origin == "spoken") byKey[old.key] = old
    }
    return byKey.values.sortedWith(compareBy({ it.room }, { it.kind }))
}

data class Policy(val listed: Double, val unpriced: Int, val advance: Double, val unlocks: Double)

/** California SB 495 pays this share of the contents limit, up to the cap, without a list. Remote Config can update both. */
data class NoList(val share: Double = 0.6, val cap: Double = 350_000.0)

/** California SB 495: [noList] share of the contents limit, up to its cap, paid without a list after a total loss. */
fun policy(items: List<Item>, limit: Double, californiaTotalLoss: Boolean, noList: NoList = NoList()): Policy {
    val kept = items.filter { it.decision == "keep" }
    val listed = kept.sumOf { it.lineTotal }
    val advance = if (californiaTotalLoss) min(noList.share * limit, noList.cap) else 0.0
    return Policy(listed, kept.count { it.unitPrice == null }, advance, max(0.0, min(listed, limit) - advance))
}

fun toCsv(items: List<Item>, photos: List<Photo>): String {
    val names = photos.associate { it.id to it.name }
    fun cell(s: String) = if (s.any { it == ',' || it == '"' || it == '\n' }) "\"${s.replace("\"", "\"\"")}\"" else s
    val rows = mutableListOf(listOf("Room", "Item", "Make / model", "Match", "Quantity", "Unit replacement price (USD)", "Line total (USD)", "Price source", "Proof (photos)", "Found on"))
    for (it in items.filter { it.decision == "keep" }) {
        rows += listOf(
            it.room, it.name, it.price?.let { listOf(it.make, it.model).filter(String::isNotBlank).joinToString(" ") } ?: "",
            when { it.price?.match == "exact" -> "Exact"; it.price != null -> "Comparable"; else -> "" },
            it.count.toString(), it.unitPrice?.let { "%.2f".format(it) } ?: "", if (it.lineTotal > 0) "%.2f".format(it.lineTotal) else "",
            if (it.manualUsd != null) "Entered by owner" else it.price?.url ?: it.price?.sources?.firstOrNull()?.uri ?: "",
            if (it.origin == "spoken") "Owner statement" else it.photoIds.mapNotNull { names[it] }.joinToString("; "),
            it.devices.joinToString("; "),
        )
    }
    return rows.joinToString("\n") { r -> r.joinToString(",") { cell(it) } } + "\n"
}

/** Same file format as the web app: item fields only, never photos. */
data class SharedList(val app: String = "afterlist", val version: Int = 1, val device: String, val items: List<Item>)

fun toShared(items: List<Item>, device: String) = SharedList(
    device = device,
    items = items.filter { it.decision != "reject" }.map { it.copy(suggested = null, suggestError = null, photoIds = it.photoIds.map { id -> "$device:$id" }, devices = it.devices.ifEmpty { listOf(device) }) },
)

/** A shop page's identity: host without www and path without a trailing slash. */
fun urlKey(u: String): String = runCatching { java.net.URI(u).let { (it.host ?: return u).removePrefix("www.") + (it.path ?: "").removeSuffix("/") } }.getOrDefault(u)

/** True when URL context actually read this candidate's page. */
fun pageRead(read: List<String>, url: String) = url.isNotEmpty() && read.any { urlKey(it) == urlKey(url) }
