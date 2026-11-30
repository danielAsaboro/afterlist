package app.afterlist

import java.io.InputStream
import java.security.MessageDigest

/**
 * Adding the same file twice, the same rules as the web's src/intake.ts: each photo or video is hashed (SHA-256 of
 * its original bytes, before any downscaling) on this phone, so a duplicate is never added or read again, and a
 * file added again after it was removed gets its earlier scan back without a model call. Pure, unit-tested.
 * The hash never leaves the phone.
 */
object Intake {
    fun sha256Hex(input: InputStream): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
    fun sha256Hex(bytes: ByteArray) = sha256Hex(bytes.inputStream())

    /** Cache key of one picture: the file's hash, plus the frame number for a video. */
    fun scanKey(hash: String, frame: Int? = null) = if (frame == null) hash else "$hash@$frame"
    fun key(p: Photo) = p.hash?.let { scanKey(it, p.frame) }

    /** A sighting without its photo id; [n] is its number within the photo. */
    data class CachedSighting(val n: Int, val label: String, val score: Float, val box: Box, val emb: List<Float>)
    /** What a finished scan found, kept by hash. */
    data class CachedScan(val room: String, val found: List<Found>, val source: Source, val ms: Long?, val sightings: List<CachedSighting>)

    /** Only a finished scan with a real source is cached: a failed, unread or waiting photo never is, so nothing stored can stand in for a retry. */
    fun remember(cache: Map<String, CachedScan>, p: Photo): Map<String, CachedScan> {
        val k = key(p) ?: return cache
        val source = p.source
        if (p.status != "done" || source == null) return cache
        val seen = p.sightings.map { CachedSighting(it.id.substringAfterLast('#').toIntOrNull() ?: 0, it.label, it.score, it.box, it.emb) }
        return cache + (k to CachedScan(p.room, p.found, source, p.ms, seen))
    }

    /** The photo with its earlier scan restored under its own id, keeping where it really ran; null when there is none. */
    fun recall(cache: Map<String, CachedScan>, p: Photo): Photo? {
        val c = key(p)?.let { cache[it] } ?: return null
        return p.copy(status = "done", room = c.room, found = c.found, source = c.source, ms = c.ms, error = null,
            sightings = c.sightings.map { Sighting("${p.id}#${it.n}", p.id, it.label, it.score, it.box, it.emb) })
    }

    data class Plan<F>(val add: List<F>, val dupes: List<F>, val retry: List<String>, val replace: List<String>)

    /**
     * Splits a batch of hashed files: new ones to add, duplicates (already on the list, or twice in this batch), and how
     * adding a file again retries a failed read, which is never final. When every copy on the list failed, those copies
     * are replaced and the file is read again from scratch ([Plan.replace]); when some frames of a video were read, it is
     * a duplicate and only its failed frames are read again ([Plan.retry]).
     */
    fun <F> planAdd(files: List<F>, hashOf: (F) -> String, photos: List<Photo>): Plan<F> {
        val onList = photos.filter { it.hash != null }.groupBy { it.hash!! }
        val add = mutableListOf<F>(); val dupes = mutableListOf<F>(); val retry = mutableListOf<String>(); val replace = mutableListOf<String>()
        val batch = mutableSetOf<String>()
        for (f in files) {
            val h = hashOf(f)
            val there = onList[h].orEmpty()
            val failed = there.filter { it.status == "failed" }.map { it.id }
            when {
                h in batch -> dupes += f
                failed.size == there.size -> { add += f; replace += failed }
                else -> { dupes += f; retry += failed }
            }
            batch += h
        }
        return Plan(add, dupes, retry, replace)
    }

    /** Plain words for the duplicates, e.g. "Already added: kitchen-1.jpg, sofa.jpg." */
    fun alreadyAdded(names: List<String>): String {
        if (names.isEmpty()) return ""
        val more = if (names.size > 3) " and ${names.size - 3} more" else ""
        return "Already added: ${names.take(3).joinToString(", ")}$more."
    }
}
