package app.afterlist

/**
 * Settings that can change without a new release, from Firebase Remote Config (same parameters as src/config.ts).
 * Every value has a safe default here, so the app behaves the same with no fetch, offline, or with no project.
 * Nothing about the household is sent: Remote Config only reads these values down.
 */
data class Config(
    /** Cloud Gemini model for identify, search shops, the letter, the line fallback and the cloud scan. */
    val cloudModel: String = "gemini-3.5-flash-lite",
    /** Kill switch: off, phones with no on-device model are never offered the cloud scan. */
    val cloudScan: Boolean = true,
    /** Thought summaries on identify and search shops ("How it matched"). */
    val identifyThinking: Boolean = true,
    /** California SB 495: share of the contents limit paid without a list, and its cap. */
    val noListShare: Double = 0.6,
    val noListCap: Double = 350_000.0,
) {
    companion object {
        val DEFAULTS = Config()

        /** Remote Config parameter names, as set in the console. */
        const val CLOUD_MODEL = "cloud_model"
        const val CLOUD_SCAN = "cloud_scan_enabled"
        const val IDENTIFY_THINKING = "identify_thinking"
        const val NO_LIST_SHARE = "ca_no_list_share"
        const val NO_LIST_CAP = "ca_no_list_cap"
        val KEYS = listOf(CLOUD_MODEL, CLOUD_SCAN, IDENTIFY_THINKING, NO_LIST_SHARE, NO_LIST_CAP)
    }
}

private val MODEL = Regex("^gemini-[a-z0-9.-]+$")

/** Reads raw strings (missing = null) into a config; anything malformed keeps its default. */
/** Gemini 3 and later take a thinking level; 2.x and older reject it. Same rule as the web's takesThinkingLevel. */
fun takesThinkingLevel(model: String) = !Regex("^gemini-[0-2][.-]").containsMatchIn(model)

fun readConfig(raw: (String) -> String?, base: Config = Config.DEFAULTS): Config {
    fun str(k: String, d: String) = raw(k)?.trim()?.takeIf { MODEL.matches(it) } ?: d
    fun bool(k: String, d: Boolean) = when (raw(k)?.trim()?.lowercase()) { "true" -> true; "false" -> false; else -> d }
    fun num(k: String, d: Double, lo: Double, hi: Double) = raw(k)?.trim()?.toDoubleOrNull()?.takeIf { it.isFinite() && it in lo..hi } ?: d
    return Config(
        cloudModel = str(Config.CLOUD_MODEL, base.cloudModel),
        cloudScan = bool(Config.CLOUD_SCAN, base.cloudScan),
        identifyThinking = bool(Config.IDENTIFY_THINKING, base.identifyThinking),
        noListShare = num(Config.NO_LIST_SHARE, base.noListShare, 0.0, 1.0),
        noListCap = num(Config.NO_LIST_CAP, base.noListCap, 0.0, 10_000_000.0),
    )
}

/** Remote Config's defaults map, as strings. Numbers are written the way the web writes them (350000, not 350000.0). */
fun defaultStrings(c: Config = Config.DEFAULTS): Map<String, String> {
    fun n(d: Double) = if (d == Math.floor(d) && !d.isInfinite()) d.toLong().toString() else d.toString()
    return mapOf(
        Config.CLOUD_MODEL to c.cloudModel,
        Config.CLOUD_SCAN to c.cloudScan.toString(),
        Config.IDENTIFY_THINKING to c.identifyThinking.toString(),
        Config.NO_LIST_SHARE to n(c.noListShare),
        Config.NO_LIST_CAP to n(c.noListCap),
    )
}
