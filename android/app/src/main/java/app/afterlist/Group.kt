package app.afterlist

import kotlin.math.sqrt

/**
 * Same object across photos. Same rules, models and thresholds as the web app (src/group.ts):
 * boxes of one kind in one room join when they look alike, never two boxes from one photo,
 * and the owner's "Same one?" answer always wins.
 */
data class Box(val x: Float, val y: Float, val w: Float, val h: Float)
data class Sighting(val id: String, val photoId: String, val label: String, val score: Float, val box: Box, val emb: List<Float>)
data class Seen(val id: String, val photoId: String, val box: Box)
data class Unsure(val a: Seen, val b: Seen, val sim: Float)

val DETECTOR_KINDS = mapOf(
    "couch" to listOf("sofa", "armchair"),
    "chair" to listOf("chair", "armchair", "stool"),
    "bed" to listOf("bed"),
    "dining table" to listOf("dining table", "coffee table", "side table", "desk"),
    "tv" to listOf("television", "computer monitor"),
    "laptop" to listOf("laptop"),
    "microwave" to listOf("microwave"),
    "oven" to listOf("oven or stove"),
    "toaster" to listOf("toaster"),
    "refrigerator" to listOf("refrigerator"),
    "clock" to listOf("clock"),
    "vase" to listOf("vase"),
    "potted plant" to listOf("potted plant"),
    "bicycle" to listOf("bicycle"),
    "backpack" to listOf("clothes or bags"),
    "handbag" to listOf("clothes or bags"),
    "suitcase" to listOf("luggage", "clothes or bags"),
    "teddy bear" to listOf("toys"),
    "cell phone" to listOf("phone"),
    "hair drier" to listOf("hair dryer or straightener"),
    "sports ball" to listOf("sports equipment"), "baseball bat" to listOf("sports equipment"), "baseball glove" to listOf("sports equipment"),
    "skateboard" to listOf("sports equipment"), "surfboard" to listOf("sports equipment"), "tennis racket" to listOf("sports equipment"),
    "skis" to listOf("sports equipment"), "snowboard" to listOf("sports equipment"),
    // Cups, bowls and cutlery are left out, like books: too many to count one by one.
)

const val SAME = 0.6f
const val UNSURE = 0.45f
const val SURE = 0.5f

fun cosine(a: List<Float>, b: List<Float>): Float {
    var d = 0f; var na = 0f; var nb = 0f
    for (i in a.indices) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
    return if (na > 0 && nb > 0) d / sqrt(na * nb) else 0f
}

fun pairKey(a: String, b: String) = if (a < b) "$a~$b" else "$b~$a"

class Grouping(val groups: List<List<Sighting>>, val unsure: List<Triple<Sighting, Sighting, Float>>)

fun group(s: List<Sighting>, answers: Map<String, Boolean> = emptyMap()): Grouping {
    val n = s.size
    val parent = IntArray(n) { it }
    fun find(i: Int): Int { if (parent[i] != i) parent[i] = find(parent[i]); return parent[i] }
    val photosOf = Array(n) { mutableSetOf(s[it].photoId) }
    data class P(val i: Int, val j: Int, val sim: Float, val said: Boolean?)
    val sims = buildList { for (i in 0 until n) for (j in i + 1 until n) if (s[i].photoId != s[j].photoId) add(P(i, j, cosine(s[i].emb, s[j].emb), answers[pairKey(s[i].id, s[j].id)])) }
    val apart = sims.filter { it.said == false }.map { pairKey(s[it.i].id, s[it.j].id) }.toSet()
    fun blocked(ri: Int, rj: Int) = (0 until n).any { a -> find(a) == ri && (0 until n).any { b -> find(b) == rj && pairKey(s[a].id, s[b].id) in apart } }
    fun overlap(ri: Int, rj: Int) = photosOf[rj].any { it in photosOf[ri] }
    fun join(i: Int, j: Int) {
        val ri = find(i); val rj = find(j)
        if (ri == rj || overlap(ri, rj) || blocked(ri, rj)) return
        parent[rj] = ri; photosOf[ri] += photosOf[rj]
    }
    for (p in sims.sortedWith(compareByDescending<P> { it.said == true }.thenByDescending { it.sim }))
        if (p.said == true || (p.said == null && p.sim >= SAME)) join(p.i, p.j)
    val weight = { x: Sighting -> x.box.w * x.box.h * x.score }
    val groups = (0 until n).groupBy { find(it) }.values.map { g -> g.map { s[it] }.sortedByDescending(weight) }
    val asked = mutableSetOf<String>()
    val unsure = sims.filter { it.said == null && it.sim >= UNSURE && it.sim < SAME }.sortedByDescending { it.sim }.mapNotNull { p ->
        val ri = find(p.i); val rj = find(p.j)
        val k = "${minOf(ri, rj)}~${maxOf(ri, rj)}"
        if (ri == rj || k in asked || overlap(ri, rj) || blocked(ri, rj)) null else { asked += k; Triple(s[p.i], s[p.j], p.sim) }
    }
    return Grouping(groups, unsure)
}
