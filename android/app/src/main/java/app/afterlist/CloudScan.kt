package app.afterlist

/** The first pass: room and kinds, where it really ran, and the bytes it sent off the phone. */
data class ListPass(val room: String, val kinds: List<String>, val source: Source, val bytesSent: Int)
/** The second pass: how many of each kind. */
data class CountPass(val counts: Map<String, Int>, val source: Source, val bytesSent: Int)

/** Runs the two scan passes in one place: on this phone, or in the cloud. Same as src/cloudscan.ts. */
interface ScanRunner<I> {
    val where: Source
    suspend fun list(image: I): ListPass
    suspend fun count(image: I, kinds: List<String>): CountPass
}

data class ScanResult(val room: String, val found: List<Found>, val ms: Long, val source: Source, val bytesSent: Int)

/** List kinds from the closed vocabulary, then count each one (0 drops it). A pass that ran elsewhere is an error. */
suspend fun <I> twoPass(runner: ScanRunner<I>, image: I, now: () -> Long = System::currentTimeMillis): ScanResult {
    val t0 = now()
    fun check(s: Source) = check(s == runner.where) { if (runner.where == Source.ON_DEVICE) "Scan did not run on this device" else "Scan did not run in the cloud" }
    val first = runner.list(image).also { check(it.source) }
    val room = first.room.takeIf { it in ROOMS } ?: "other"
    val kinds = first.kinds.filter { it in KINDS }.distinct().take(25)
    if (kinds.isEmpty()) return ScanResult(room, emptyList(), now() - t0, runner.where, first.bytesSent)
    val second = runner.count(image, kinds).also { check(it.source) }
    val found = kinds.mapNotNull { k -> (second.counts[k] ?: 0).takeIf { it > 0 }?.let { Found(k, it.coerceAtMost(20)) } }
    return ScanResult(room, found, now() - t0, runner.where, first.bytesSent + second.bytesSent)
}

/**
 * The owner's yes to scanning one batch of photos in the cloud. In memory only: never saved,
 * never carried to the next batch, and each photo's yes is used up by its one scan.
 */
class CloudConsent {
    private val ids = mutableSetOf<String>()
    @Synchronized fun grant(batch: Collection<String>) { ids += batch }
    @Synchronized fun has(id: String) = id in ids
    /** Spends the yes for this photo; true only if there was one. */
    @Synchronized fun take(id: String) = ids.remove(id)
    @Synchronized fun clear() = ids.clear()
}

class NeedsConsent : IllegalStateException("No on-device model, and no yes to scan in the cloud")

/** On this phone whenever a model is ready; in the cloud only with no on-device model at all and a yes for this photo. */
suspend fun <I> scanGated(id: String, image: I, deviceReady: Boolean, noDeviceModel: Boolean, consent: CloudConsent, device: ScanRunner<I>, cloud: ScanRunner<I>): ScanResult = when {
    deviceReady -> twoPass(device, image)
    noDeviceModel && consent.take(id) -> twoPass(cloud, image)
    else -> throw NeedsConsent()
}
