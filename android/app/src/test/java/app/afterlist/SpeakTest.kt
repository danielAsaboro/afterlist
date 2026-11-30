package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as src/speak.test.ts on the web. */
class SpeakTest {
    private fun item(room: String = "living room", kind: String = "sofa", count: Int = 1, decision: String = "keep", manual: Double? = null, label: String? = null) =
        Item(key = "$room|$kind|$label|$decision", room = room, kind = kind, label = label, count = count, decision = decision, manualUsd = manual)

    @Test fun summaryThenRoomsAndLineTotals() {
        val s = listSpeech(listOf(item(manual = 899.0), item(kind = "lamp", count = 2, manual = 40.0), item(room = "kitchen", kind = "kettle"), item(kind = "tv", decision = "reject", manual = 500.0)))
        assertEquals(listOf(
            "Your list has 3 lines in 2 rooms. 2 priced, $979 in all.",
            "Living room, 2 lines.", "Sofa, $899.", "Lamp, 2 of them, $80.",
            "Kitchen, 1 line.", "Kettle, not priced yet.",
        ), s)
    }

    @Test fun ownersWordsBeforeKind() { assertEquals("Mum's piano, not priced yet.", listSpeech(listOf(item(kind = "piano", label = "Mum's piano")))[2]) }

    @Test fun emptyListSaysSo() { assertEquals(listOf("Nothing is kept on the list yet."), listSpeech(listOf(item(decision = "pending")))) }

    @Test fun letterInSentences() {
        assertEquals(listOf("Dear Acme,", "Please find the list.", "It has 3 lines!", "Thanks"), letterSpeech("Dear Acme,\n\nPlease find the list. It has 3 lines!\nThanks"))
        val parts = letterSpeech("word ".repeat(120))
        assert(parts.size > 1 && parts.all { it.length <= 220 })
    }

    @Test fun neverANetworkVoiceDefaultFirst() {
        assertNull(pickVoice(listOf(VoiceInfo("net", "en", "US", local = false, isDefault = true))))
        assertEquals("gb", pickVoice(listOf(VoiceInfo("us", "en", "US", true, false), VoiceInfo("gb", "en", "GB", true, true)))?.name)
        assertEquals("us", pickVoice(listOf(VoiceInfo("gb", "en", "GB", true, false), VoiceInfo("us", "en", "US", true, false)))?.name)
        assertNull(pickVoice(listOf(VoiceInfo("fr", "fr", "FR", true, true))))
    }
}
