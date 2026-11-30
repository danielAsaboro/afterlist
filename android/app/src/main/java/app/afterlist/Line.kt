package app.afterlist

import kotlin.math.roundToInt

/**
 * A spoken or typed line → fields, on this phone, with no model at all.
 * Used when there is no on-device model, so adding what the owner said never fails.
 * Same rules as the web (`src/line.ts`) and iOS (`Line.swift`), tested in `LineTest.kt`.
 */
data class Fields(val room: String, val kind: String, val name: String, val count: Int, val usd: Double? = null)

private val NUMBER_WORDS = mapOf("one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5, "six" to 6, "seven" to 7, "eight" to 8, "nine" to 9, "ten" to 10, "eleven" to 11, "twelve" to 12, "fifteen" to 15, "twenty" to 20, "dozen" to 12)
/** Words after a number that make it a size, not how many ("65 inch TV", "3 seater sofa"). */
private val UNITS = setOf("inch", "inches", "in", "cm", "mm", "ft", "foot", "feet", "m", "l", "litre", "liter", "kg", "lb", "lbs", "gb", "tb", "w", "watt", "watts", "seater", "seat", "piece", "pc", "year", "years", "yr", "speed", "burner", "door", "drawer", "k")
private val PREPS = setOf("in", "from", "at", "on")
private val DETS = setOf("the", "my", "our", "their", "his", "her", "a")
private val LEAD = listOf(listOf("i", "had"), listOf("we", "had"), listOf("i", "have"), listOf("we", "have"), listOf("there", "was"), listOf("there", "were"), listOf("add"), listOf("a"), listOf("an"), listOf("the"), listOf("some"))

private val LINE_ROOM_NAMES: List<Pair<List<String>, String>> = (ROOMS.filter { it != "other" }.map { it to it } + ROOM_ALIASES.toList())
    .map { (n, r) -> n.split(' ') to r }
    .sortedWith(compareByDescending<Pair<List<String>, String>> { it.first.size }.thenByDescending { it.first.joinToString(" ").length })
/** Kind names, and each half of an "x or y" kind ("hair dryer", "straightener"), as stemmed words. */
private val KIND_PHRASES: List<Pair<List<String>, String>> = KINDS.flatMap { k ->
    (listOf(k) + if (" or " in k) k.split(" or ").filter { it != "ceiling" } else emptyList()).map { p -> p.split(' ').map(::stem) to k }
}

private val PRICE = Regex("""(?:\b(?:for|cost|costs|paid|worth|at|about|around)\s+)?(?:\$\s?(\d[\d,]*(?:\.\d{1,2})?)|\b(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|usd|bucks)\b|\busd\s?(\d[\d,]*(?:\.\d{1,2})?))(\s+(?:each|apiece|a piece|total|in total|altogether|for (?:both|all|the lot|all of them)))?""", RegexOption.IGNORE_CASE)
private val TIMES = Regex("^x(\\d{1,2})$|^(\\d{1,2})x$")
private val ENDS_PUNCT = Regex("[,;:]$")

private fun at(hay: List<String>, needle: List<String>, from: Int = 0): Int {
    var i = from
    while (i + needle.size <= hay.size) { if (needle.indices.all { hay[i + it] == needle[it] }) return i; i++ }
    return -1
}

private class Tok(val raw: String, val w: String, var gone: Boolean = false)

fun parseLineOnDevice(line: String): Fields {
    var text = line.replace(Regex("\\s+"), " ").trim()
    // 1. Price: "$900", "$1,200.50", "900 dollars", "for $45 each", "$90 for both".
    var usd: Double? = null
    var total = false
    PRICE.find(text)?.let { m ->
        val n = (m.groups[1] ?: m.groups[2] ?: m.groups[3])!!.value.replace(",", "").toDouble()
        if (n > 0) usd = n
        val tail = m.groups[4]?.value
        total = tail != null && !Regex("each|apiece|piece", RegexOption.IGNORE_CASE).containsMatchIn(tail)
        text = (text.substring(0, m.range.first) + " " + text.substring(m.range.last + 1)).replace(Regex("\\s+"), " ").trim()
    }
    val toks = text.split(' ').filter(String::isNotEmpty).map { Tok(it, norm(it.replace(Regex("['’]"), "")).replace(" ", "")) }
    val ws = toks.map { it.w }
    val stems = ws.map(::stem)

    // 2. Kind: the longest kind name; else an everyday word for one, the last one said (the head noun).
    var kind = "other"; var kindAt = -1; var kindLen = 0
    for ((p, k) in KIND_PHRASES) {
        val i = at(stems, p)
        if (i >= 0 && (p.size > kindLen || (p.size == kindLen && i > kindAt))) { kind = k; kindAt = i; kindLen = p.size }
    }
    if (kind == "other") for (i in ws.indices) {
        val k = (KIND_ALIASES[ws[i]] ?: KIND_ALIASES[stems[i]])?.firstOrNull()
        if (k != null) { kind = k; kindAt = i; kindLen = 1 }
    }

    // 3. Room: a room name or everyday word, longest first, not inside the kind ("dining" in "dining table").
    var room = "other"
    for ((n, r) in LINE_ROOM_NAMES) {
        var i = at(ws, n)
        while (i >= 0 && kindAt >= 0 && i < kindAt + kindLen && i + n.size > kindAt) i = at(ws, n, i + 1)
        if (i < 0) continue
        room = r
        // Drop it from the name when it reads as a place: after "in (the)", or set off at the start or end.
        var s = i
        while (s > 0 && ws[s - 1] in DETS) s--
        val prep = s > 0 && ws[s - 1] in PREPS
        val end = i + n.size
        val atEnd = end == toks.size || ENDS_PUNCT.containsMatchIn(toks[end - 1].raw) || Regex("^[-–—(]").containsMatchIn(toks.getOrNull(end)?.raw ?: "")
        val atStart = (i == 0 || ENDS_PUNCT.containsMatchIn(toks[i - 1].raw)) && (ENDS_PUNCT.containsMatchIn(toks[end - 1].raw) || end == toks.size)
        if (prep || atEnd || atStart) for (j in (if (prep) s - 1 else i) until end) toks[j].gone = true
        break
    }

    // 4. Count: a number before the item ("four chairs", "2 lamps"), "a pair of", "x3"; never a size or a model number.
    var count = 1
    val limit = if (kindAt >= 0) kindAt else minOf(1, toks.size)
    for (i in toks.indices) {
        val t = toks[i]
        if (t.gone) continue
        TIMES.find(t.w)?.let { m -> count = (m.groups[1] ?: m.groups[2])!!.value.toInt(); t.gone = true }
        if (t.gone) break
        if (i > limit) continue
        if ((ws[i] == "pair" || ws[i] == "couple") && ws.getOrNull(i + 1) == "of") {
            count = 2; t.gone = true; toks[i + 1].gone = true
            if (i > 0 && ws[i - 1] == "a") toks[i - 1].gone = true
            break
        }
        if (ws[i] == "half" && ws.getOrNull(i + 1) == "a" && ws.getOrNull(i + 2) == "dozen") { count = 6; t.gone = true; toks[i + 1].gone = true; toks[i + 2].gone = true; break }
        val n = if (Regex("^\\d{1,2}$").matches(ws[i]) && Regex("^\\d+[,;:]?$").matches(t.raw)) ws[i].toInt() else NUMBER_WORDS[ws[i]]
        if (n != null && n in 1..50 && (ws.getOrNull(i + 1) ?: "") !in UNITS) {
            count = n; t.gone = true
            if (ws.getOrNull(i + 1) == "of" && n == 12) toks[i + 1].gone = true
            if (i > 0 && ws[i - 1] == "a" && n == 12) toks[i - 1].gone = true
            if (i > 1 && ws[i - 1] == "of" && ws[i - 2] in setOf("set", "pack", "box")) { toks[i - 1].gone = true; toks[i - 2].gone = true }
            break
        }
    }
    val u = usd
    if (u != null && total && count > 1) usd = (u / count * 100).roundToInt() / 100.0

    // 5. Name: the owner's own words, without what became the room, the count and the price.
    val kept = toks.filter { !it.gone }.map { it.raw }.toMutableList()
    while (kept.size > 1) {
        val lead = LEAD.firstOrNull { l -> kept.size > l.size && l.indices.all { norm(kept[it]) == l[it] } } ?: break
        repeat(lead.size) { kept.removeAt(0) }
    }
    var name = kept.joinToString(" ").replace(Regex("\\s+([,;:.!?])"), "$1")
        .replace(Regex("^[\\s,;:.\\-–—]+|[\\s,;:.!?\\-–—(]+$"), "")
    name = name.replace(Regex("\\s+(?:in|from|at|on|and|with)$", RegexOption.IGNORE_CASE), "").trim().take(60)
    if (norm(name).isEmpty()) name = if (kind == "other") line.trim().take(60) else kind
    // Capital first letter, but leave words like "iPhone" as said.
    if (!Regex("^[a-z]+[A-Z]").containsMatchIn(name)) name = name.replaceFirstChar { it.uppercase() }
    return Fields(room, kind, name, count, usd)
}
