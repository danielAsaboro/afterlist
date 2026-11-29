package app.afterlist

import android.graphics.BitmapFactory
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Runs the real detector and embedder on a photo pushed to the app's files folder:
 *   adb push living_1.jpg /sdcard/Android/data/app.afterlist/files/test.jpg
 */
@RunWith(AndroidJUnit4::class)
class ObjectsTest {
    @Test fun findsAndGroupsObjects() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val f = File(ctx.getExternalFilesDir(null), "test.jpg")
        assumeTrue("push a test photo first", f.exists())
        val bmp = BitmapFactory.decodeFile(f.path)
        val t0 = System.currentTimeMillis()
        val a = Objects.find(ctx, "a", bmp)
        val ms = System.currentTimeMillis() - t0
        val b = Objects.find(ctx, "b", android.graphics.Bitmap.createScaledBitmap(bmp, bmp.width * 7 / 10, bmp.height * 7 / 10, true))
        android.util.Log.i("ObjectsTest", "a=${a.map { "${it.label} %.2f".format(it.score) }} b=${b.size} ms=$ms groups=${group(a + b).groups.size}")
        assertTrue(a.isNotEmpty())
        // The same photo at another size: every confident object should find its twin.
        assertTrue(group(a + b).groups.size < a.size + b.size)
    }
}
