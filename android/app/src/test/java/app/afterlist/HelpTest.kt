package app.afterlist

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HelpTest {
    private val d = Config()

    @Test fun californiaReadsConfig() {
        assertTrue(HelpText.of(HelpKey.CALIFORNIA, d.noListShare, d.noListCap).text.contains("at least 60% of your contents limit, up to $350,000"))
        assertTrue(HelpText.of(HelpKey.CALIFORNIA, 0.5, 250_000.0).text.contains("at least 50% of your contents limit, up to $250,000"))
    }

    @Test fun shortAndFactual() {
        for (k in HelpKey.entries) {
            val h = HelpText.of(k, d.noListShare, d.noListCap)
            assertTrue(h.topic.isNotEmpty())
            assertTrue(k.name, h.text.length <= 260 && h.text.split(Regex("(?<=[.!?])\\s+")).size <= 3)
        }
        assertTrue(HelpText.of(HelpKey.LIMIT, 0.6, 1.0).text.contains("Check your policy documents"))
        assertFalse(HelpText.of(HelpKey.LIMIT, 0.6, 1.0).text.contains(Regex("\\$\\d")))
    }

    /** Same words as src/help.ts. */
    @Test fun matchesWeb() {
        val web = java.io.File("../../src/help.ts").takeIf { it.exists() }?.readText() ?: return
        for (k in HelpKey.entries) if (k != HelpKey.CALIFORNIA) assertTrue(k.name, web.contains(HelpText.of(k, 0.6, 350_000.0).text))
    }
}
