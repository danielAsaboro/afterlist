package app.afterlist

import org.junit.Assert.*
import org.junit.Test

class IntakeTest {
    private fun photo(id: String = "p1", hash: String? = null, status: String = "waiting", frame: Int? = null) = Photo(id = id, name = "a.jpg", device = "This phone", status = status, hash = hash, frame = frame)
    private data class F(val name: String, val hash: String)
    private fun plan(files: List<F>, photos: List<Photo>) = Intake.planAdd(files, { it.hash }, photos)

    @Test fun hashesLikeAnySha256() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Intake.sha256Hex("abc".toByteArray()))
        assertNotEquals(Intake.sha256Hex(byteArrayOf(1, 2, 3)), Intake.sha256Hex(byteArrayOf(1, 2, 4)))
    }

    @Test fun addsOnlyFilesNotOnTheList() {
        val r = plan(listOf(F("kitchen-1.jpg", "h1"), F("sofa.jpg", "h2")), listOf(photo(hash = "h1", status = "done")))
        assertEquals(listOf("sofa.jpg"), r.add.map { it.name })
        assertEquals(listOf("kitchen-1.jpg"), r.dupes.map { it.name })
        assertTrue(r.retry.isEmpty() && r.replace.isEmpty())
    }

    @Test fun keepsOneCopyOfAFilePickedTwiceInOneBatch() {
        val r = plan(listOf(F("a.jpg", "h"), F("copy of a.jpg", "h")), emptyList())
        assertEquals(listOf("a.jpg"), r.add.map { it.name })
        assertEquals(listOf("copy of a.jpg"), r.dupes.map { it.name })
    }

    @Test fun aFailedPhotoNeverBlocksAddingItsFileAgain() {
        val r = plan(listOf(F("a.jpg", "h"), F("b.jpg", "w")), listOf(photo("p1", "h", "failed"), photo("p2", "w", "waiting")))
        assertEquals(listOf("a.jpg"), r.add.map { it.name })
        assertEquals(listOf("p1"), r.replace)
        assertEquals(listOf("b.jpg"), r.dupes.map { it.name })
    }

    @Test fun aVideoAddedAgainReadsOnlyItsFailedFramesAgain() {
        val r = plan(listOf(F("walk.mp4", "v")), listOf(photo("p1", "v", "done", 0), photo("p2", "v", "failed", 1)))
        assertEquals(1, r.dupes.size)
        assertEquals(listOf("p2"), r.retry)
        assertTrue(r.replace.isEmpty())
    }

    @Test fun photosWithoutAHashNeverMatch() {
        assertEquals(1, plan(listOf(F("a.jpg", "h")), listOf(photo())).add.size)
    }

    private val done = Photo(id = "p3", name = "k.jpg", device = "This phone", room = "kitchen", status = "done", ms = 1200, source = Source.ON_DEVICE, hash = "h",
        found = listOf(Found("chair", 2)),
        sightings = listOf(Sighting("p3#0", "p3", "chair", 0.8f, Box(0f, 0f, .5f, .5f), listOf(.1f)), Sighting("p3#1", "p3", "chair", 0.7f, Box(.5f, 0f, .5f, .5f), listOf(.3f))))

    @Test fun restoresAFinishedScanUnderANewIdWithItsOriginalSource() {
        val r = Intake.recall(Intake.remember(emptyMap(), done), photo("p9", "h"))!!
        assertEquals("done", r.status)
        assertEquals("kitchen", r.room)
        assertEquals(Source.ON_DEVICE, r.source)
        assertEquals(done.found, r.found)
        assertEquals(listOf("p9#0" to "p9", "p9#1" to "p9"), r.sightings.map { it.id to it.photoId })
        assertEquals(Source.IN_CLOUD, Intake.recall(Intake.remember(emptyMap(), done.copy(source = Source.IN_CLOUD)), photo("p9", "h"))!!.source)
    }

    @Test fun neverCachesAFailureOrAnUnreadPhoto() {
        for (p in listOf(photo(hash = "h", status = "failed"), photo(hash = "h"), photo(hash = "h", status = "scanning"), done.copy(source = null)))
            assertTrue(Intake.remember(emptyMap(), p).isEmpty())
        val cache = Intake.remember(emptyMap(), done)
        assertSame(cache, Intake.remember(cache, photo(hash = "h", status = "failed")))
    }

    @Test fun aVideoFrameIsCachedByFileAndFrame() {
        val cache = Intake.remember(emptyMap(), done.copy(frame = 2))
        assertEquals(setOf("h@2"), cache.keys)
        assertNull(Intake.recall(cache, photo(hash = "h", frame = 1)))
        assertNotNull(Intake.recall(cache, photo(hash = "h", frame = 2)))
        assertNull(Intake.recall(cache, photo(hash = "h")))
    }

    @Test fun namesDuplicatesInPlainWords() {
        assertEquals("Already added: kitchen-1.jpg.", Intake.alreadyAdded(listOf("kitchen-1.jpg")))
        assertEquals("Already added: a, b, c and 2 more.", Intake.alreadyAdded(listOf("a", "b", "c", "d", "e")))
        assertEquals("", Intake.alreadyAdded(emptyList()))
    }
}
