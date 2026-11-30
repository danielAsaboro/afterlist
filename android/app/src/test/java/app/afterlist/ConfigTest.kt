package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same cases as src/config.test.ts on the web, plus the SB 495 case from src/inventory.test.ts. */
class ConfigTest {
    @Test fun keepsEveryDefaultWhenNothingCameDown() {
        assertEquals(Config.DEFAULTS, readConfig({ null }))
    }

    @Test fun takesValidValues() {
        val raw = mapOf("cloud_model" to "gemini-3.5-flash", "cloud_scan_enabled" to "false", "identify_thinking" to "false", "ca_no_list_share" to "0.5", "ca_no_list_cap" to "250000")
        assertEquals(Config("gemini-3.5-flash", cloudScan = false, identifyThinking = false, noListShare = 0.5, noListCap = 250_000.0), readConfig(raw::get))
    }

    @Test fun ignoresMalformedValuesInsteadOfBreakingTheApp() {
        val raw = mapOf("cloud_model" to "gpt-5", "cloud_scan_enabled" to "maybe", "ca_no_list_share" to "1.5", "ca_no_list_cap" to "")
        assertEquals(Config.DEFAULTS, readConfig(raw::get))
    }

    @Test fun roundTripsTheDefaultsThroughRemoteConfigStrings() {
        val s = defaultStrings()
        assertEquals(Config.DEFAULTS, readConfig(s::get))
        assertEquals("350000", s["ca_no_list_cap"])
    }

    @Test fun noListNumbersComeFromConfig() {
        val kept = Item(key = "sofa", room = "living room", kind = "sofa", count = 1, decision = "keep", manualUsd = 50_000.0)
        assertEquals(350_000.0, policy(listOf(kept), 1_000_000.0, true).advance, 0.0)
        assertEquals(40_000.0, policy(listOf(kept), 100_000.0, true, NoList(0.5, 40_000.0)).advance, 0.0)
    }

    @Test fun gemini3AndLaterTakeAThinkingLevel() {
        assert(takesThinkingLevel("gemini-3.5-flash-lite"))
        assert(takesThinkingLevel("gemini-3-flash-preview"))
        assert(!takesThinkingLevel("gemini-2.5-flash"))
        assert(!takesThinkingLevel("gemini-1.5-pro"))
    }
}
