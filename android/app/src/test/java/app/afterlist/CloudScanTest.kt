package app.afterlist

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** The same cases as src/cloudscan.test.ts on the web. */
class CloudScanTest {
    private class Fake(override val where: Source, val reported: Source = where) : ScanRunner<String> {
        var calls = 0
        private val bytes = if (where == Source.IN_CLOUD) 100 else 0
        override suspend fun list(image: String): ListPass { calls++; return ListPass("kitchen", listOf("kettle", "toaster", "not-a-kind"), reported, bytes) }
        override suspend fun count(image: String, kinds: List<String>): CountPass { calls++; return CountPass(mapOf("kettle" to 1, "toaster" to 0), reported, bytes) }
    }
    private val device = Fake(Source.ON_DEVICE)
    private val cloud = Fake(Source.IN_CLOUD)
    private val consent = CloudConsent()
    private fun scan(id: String, ready: Boolean, noModel: Boolean) = runBlocking { scanGated(id, "jpeg", ready, noModel, consent, device, cloud) }

    @Test fun neverCallsTheCloudWithoutAYes() {
        assertThrows(NeedsConsent::class.java) { scan("p1", ready = false, noModel = true) }
        assertEquals(0, cloud.calls); assertEquals(0, device.calls)
    }

    @Test fun onDeviceWhenAModelIsReadyEvenWithAYes() {
        consent.grant(listOf("p1"))
        val r = scan("p1", ready = true, noModel = false)
        assertEquals(Source.ON_DEVICE, r.source); assertEquals(0, r.bytesSent); assertEquals(0, cloud.calls)
    }

    @Test fun noCloudWhileAModelCouldStillBeDownloaded() {
        consent.grant(listOf("p1"))
        assertThrows(NeedsConsent::class.java) { scan("p1", ready = false, noModel = false) }
        assertEquals(0, cloud.calls)
    }

    @Test fun aYesCoversOnlyThatBatchOnceEach() {
        consent.grant(listOf("p1"))
        val r = scan("p1", ready = false, noModel = true)
        assertEquals(Source.IN_CLOUD, r.source); assertEquals(200, r.bytesSent); assertEquals(listOf(Found("kettle", 1)), r.found)
        assertThrows(NeedsConsent::class.java) { scan("p1", ready = false, noModel = true) }
        assertThrows(NeedsConsent::class.java) { scan("p2", ready = false, noModel = true) }
        assertEquals(2, cloud.calls)
    }

    @Test fun clearWithdrawsAnUnusedYes() {
        consent.grant(listOf("p1", "p2")); consent.clear()
        assertThrows(NeedsConsent::class.java) { scan("p2", ready = false, noModel = true) }
        assertEquals(0, cloud.calls)
    }

    @Test fun refusesAResultThatRanElsewhere() {
        assertThrows(IllegalStateException::class.java) { runBlocking { twoPass(Fake(Source.IN_CLOUD, reported = Source.ON_DEVICE), "jpeg") } }
        assertThrows(IllegalStateException::class.java) { runBlocking { twoPass(Fake(Source.ON_DEVICE, reported = Source.IN_CLOUD), "jpeg") } }
    }
}
