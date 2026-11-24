package app.afterlist

import android.content.Context
import android.graphics.Bitmap
import android.graphics.RectF
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.ImageProcessingOptions
import com.google.mediapipe.tasks.vision.imageembedder.ImageEmbedder
import com.google.mediapipe.tasks.vision.objectdetector.ObjectDetector
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Object boxes and an embedding per box, on this phone (MediaPipe Tasks).
 * Same models as the web app, read from the shared public/mediapipe folder at build time.
 */
object Objects {
    private var detector: ObjectDetector? = null
    private var embedder: ImageEmbedder? = null
    private const val PAD = 0.08f

    @Synchronized
    private fun load(context: Context) {
        if (detector != null) return
        detector = ObjectDetector.createFromOptions(context, ObjectDetector.ObjectDetectorOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("efficientdet_lite0.tflite").build())
            .setScoreThreshold(0.35f).setMaxResults(25).setCategoryAllowlist(DETECTOR_KINDS.keys.toList()).build())
        embedder = ImageEmbedder.createFromOptions(context, ImageEmbedder.ImageEmbedderOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("mobilenet_v3_small.tflite").build())
            .setL2Normalize(true).build())
    }

    fun find(context: Context, photoId: String, bitmap: Bitmap): List<Sighting> {
        load(context)
        val image = BitmapImageBuilder(bitmap.copy(Bitmap.Config.ARGB_8888, false)).build()
        val w = bitmap.width.toFloat(); val h = bitmap.height.toFloat()
        val out = mutableListOf<Sighting>()
        for (d in detector!!.detect(image).detections()) {
            val c = d.categories().firstOrNull() ?: continue
            val b = d.boundingBox()
            val box = Box(b.left / w, b.top / h, b.width() / w, b.height() / h)
            if (box.w * box.h < 0.004f) continue
            val roi = RectF(max(0f, box.x - PAD * box.w), max(0f, box.y - PAD * box.h), min(1f, box.x + box.w * (1 + PAD)), min(1f, box.y + box.h * (1 + PAD)))
            val e = embedder!!.embed(image, ImageProcessingOptions.builder().setRegionOfInterest(roi).build())
                .embeddingResult().embeddings().firstOrNull()?.floatEmbedding() ?: continue
            out += Sighting("$photoId#${out.size}", photoId, c.categoryName(), c.score(), box, e.map { (it * 1e4f).roundToInt() / 1e4f })
        }
        return out
    }
}
