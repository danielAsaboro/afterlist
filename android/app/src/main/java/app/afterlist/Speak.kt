package app.afterlist

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

// Read aloud with the phone's own speech engine: the list or the cover letter. Only voices that need no network are used,
// so the words never go to a speech service. Same text rules as the web's src/speak.ts and iOS ReadAloud.swift.

private fun sayMoney(n: Double) = "$" + String.format(Locale.US, "%,d", Math.round(n))
private fun sayCap(s: String) = s.replaceFirstChar { it.uppercase() }

/** The name a person would say: the chosen product, else the owner's words, else the kind. */
fun spokenName(i: Item) = listOfNotNull(i.price?.make, i.price?.model).filter(String::isNotBlank).joinToString(" ").ifBlank { i.name }

/** The kept list as short sentences, room by room: a summary first, then each room and its items. One utterance each. */
fun listSpeech(items: List<Item>): List<String> {
    val kept = items.filter { it.decision == "keep" }
    if (kept.isEmpty()) return listOf("Nothing is kept on the list yet.")
    val rooms = kept.map { it.room }.distinct()
    val priced = kept.filter { it.unitPrice != null }
    fun n(k: Int, w: String) = "$k ${if (k == 1) w else w + "s"}"
    val head = "Your list has ${n(kept.size, "line")} in ${n(rooms.size, "room")}." +
        if (priced.isNotEmpty()) " ${priced.size} priced, ${sayMoney(priced.sumOf { it.lineTotal })} in all." else " None priced yet."
    return listOf(head) + rooms.flatMap { room ->
        val here = kept.filter { it.room == room }
        listOf("${sayCap(room)}, ${n(here.size, "line")}.") + here.map { i ->
            "${sayCap(spokenName(i))}${if (i.count > 1) ", ${i.count} of them" else ""}, ${if (i.unitPrice == null) "not priced yet" else sayMoney(i.lineTotal)}."
        }
    }
}

/** The letter as sentences (each at most 220 characters), blank lines dropped. */
fun letterSpeech(text: String): List<String> = text.split(Regex("\n+")).map { it.trim() }.filter { it.isNotEmpty() }
    .flatMap { p -> Regex("[^.!?]+[.!?]+[\"”’)]*\\s*|[^.!?]+$").findAll(p).map { it.value.trim() }.filter { it.isNotEmpty() }.toList().ifEmpty { listOf(p) } }
    .flatMap { s -> if (s.length <= 220) listOf(s) else Regex(".{1,220}(\\s|$)").findAll(s).map { it.value.trim() }.filter { it.isNotEmpty() }.toList() }

/** What pickVoice needs to know about a voice; pure so it is unit-tested. */
data class VoiceInfo(val name: String, val lang: String, val country: String, val local: Boolean, val isDefault: Boolean)

/** Only voices that need no network and are installed; English only; the phone's default first, then en-US, then any English. */
fun pickVoice(voices: List<VoiceInfo>, lang: String = "en", country: String = "US"): VoiceInfo? {
    fun rank(v: VoiceInfo) = when { v.lang != lang -> 9; v.isDefault -> 0; v.country == country -> 1; else -> 2 }
    return voices.filter { it.local && rank(it) < 9 }.minByOrNull(::rank)
}

/**
 * The phone's TextToSpeech, on-device voices only. [onChange] hears which reading is playing (its id), or null when stopped.
 * [ready] is false until the engine has started and found a local English voice; the UI hides Read aloud until then.
 */
class ReadAloud(context: Context, private val onChange: (String?) -> Unit) {
    var ready = false; private set
    var playing: String? = null; private set
    private var tts: TextToSpeech? = null
    private var readyListener: () -> Unit = {}

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            val t = tts ?: return@TextToSpeech
            if (status != TextToSpeech.SUCCESS) return@TextToSpeech
            val default = runCatching { t.defaultVoice }.getOrNull()
            val all = runCatching { t.voices.orEmpty().toList() }.getOrDefault(emptyList())
            val usable = all.filter { TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in (it.features ?: emptySet()) }
            val info = usable.map { VoiceInfo(it.name, it.locale.language, it.locale.country, !it.isNetworkConnectionRequired, it.name == default?.name) }
            val pick = pickVoice(info) ?: return@TextToSpeech
            t.voice = usable.first { it.name == pick.name }
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) { if (id?.endsWith("#last") == true) finish(id.substringBefore("#")) }
                @Deprecated("Deprecated in Java") override fun onError(id: String?) { id?.let { finish(it.substringBefore("#")) } }
                override fun onStop(id: String?, interrupted: Boolean) {}
            })
            ready = true
            readyListener()
        }
    }

    fun onReady(f: () -> Unit) { readyListener = f; if (ready) f() }

    private fun finish(id: String) { if (playing == id) { playing = null; onChange(null) } }

    /** Starts [id] or, if it is the one playing, stops it. */
    fun toggle(id: String, parts: () -> List<String>) { if (playing == id) stop() else speak(id, parts()) }

    fun speak(id: String, parts: List<String>) {
        val t = tts ?: return
        if (!ready || parts.isEmpty()) return
        t.stop()
        playing = id; onChange(id)
        // Never a network voice, even if the engine would choose one for some text.
        val params = android.os.Bundle().apply { putString(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS, "false") }
        parts.forEachIndexed { n, s -> t.speak(s, TextToSpeech.QUEUE_ADD, params, if (n == parts.lastIndex) "$id#last" else "$id#$n") }
    }

    fun stop() { tts?.stop(); playing?.let { playing = null; onChange(null) } }

    fun shutdown() { tts?.shutdown(); tts = null }

}
