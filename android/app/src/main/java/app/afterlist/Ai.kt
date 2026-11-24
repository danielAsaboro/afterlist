package app.afterlist

import android.content.Context
import android.graphics.Bitmap
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.Tool
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import kotlinx.coroutines.flow.Flow
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Firebase AI Logic on Android.
 * - Photo scan and checklist: ONLY_ON_DEVICE (Gemini Nano through AICore). Never a cloud fallback.
 * - Spoken/typed line: PREFER_ON_DEVICE. Only the owner's own words can fall back.
 * - Identify one item: printed text read on-device (ML Kit), then ONLY_IN_CLOUD with Google Search and URL context
 *   on an owner-drawn crop. The cloud returns up to three products; the owner says which one it is.
 */
@OptIn(PublicPreviewAPI::class)
object Ai {
    var cloudConfigured = false
        private set

    fun init(context: Context) {
        if (FirebaseApp.getApps(context).isNotEmpty()) return
        cloudConfigured = BuildConfig.FIREBASE_API_KEY.isNotBlank() && BuildConfig.FIREBASE_APP_ID.isNotBlank() && BuildConfig.FIREBASE_PROJECT_ID.isNotBlank()
        // Without a project the SDK still needs identifiers to build a model. On-device calls never use them,
        // and cloud calls are refused before they are made.
        val options = FirebaseOptions.Builder()
            .setApiKey(if (cloudConfigured) BuildConfig.FIREBASE_API_KEY else "unconfigured")
            .setApplicationId(if (cloudConfigured) BuildConfig.FIREBASE_APP_ID else "1:000000000000:android:0000000000000000")
            .setProjectId(if (cloudConfigured) BuildConfig.FIREBASE_PROJECT_ID else "unconfigured")
            .build()
        FirebaseApp.initializeApp(context, options)
        if (cloudConfigured) {
            FirebaseAppCheck.getInstance().installAppCheckProviderFactory(
                if (BuildConfig.DEBUG) DebugAppCheckProviderFactory.getInstance() else PlayIntegrityAppCheckProviderFactory.getInstance()
            )
        }
    }

    private val ai get() = Firebase.ai(backend = GenerativeBackend.googleAI(), useLimitedUseAppCheckTokens = true)

    private val scanSchema = Schema.obj(
        mapOf(
            "room" to Schema.enumeration(ROOMS),
            "kinds" to Schema.array(Schema.enumeration(KINDS), maxItems = 25),
        )
    )

    private val scanModel by lazy {
        ai.generativeModel(
            modelName = BuildConfig.CLOUD_MODEL,
            generationConfig = generationConfig { responseMimeType = "application/json"; responseSchema = scanSchema },
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE),
        )
    }

    private fun checklistModel(kinds: List<String>) = ai.generativeModel(
        modelName = BuildConfig.CLOUD_MODEL,
        generationConfig = generationConfig { responseMimeType = "application/json"; responseSchema = Schema.obj(kinds.associateWith { Schema.integer() }) },
        onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE),
    )

    suspend fun status(): OnDeviceModelStatus? = scanModel.onDeviceExtension?.checkStatus()
    fun download(): Flow<com.google.firebase.ai.DownloadStatus>? = scanModel.onDeviceExtension?.download()

    const val SCAN_PROMPT = "This is a photo of a room in someone's home. List each kind of belonging you can clearly see, from the list. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is."
    const val COUNT_PROMPT = "For each kind of thing, how many can you clearly see in this photo? Use 0 if it is not clearly visible."

    data class ScanResult(val room: String, val found: List<Found>, val ms: Long)

    /** Two passes, as on web and iOS: list kinds from the closed vocabulary, then count each one (0 drops it). */
    suspend fun scan(bitmap: Bitmap): ScanResult {
        val t0 = System.currentTimeMillis()
        val r = scanModel.generateContent(content { image(bitmap); text(SCAN_PROMPT) })
        check(r.inferenceSource == InferenceSource.ON_DEVICE) { "Scan did not run on this device" }
        val raw = JSONObject(r.text ?: "{}")
        val room = raw.optString("room").takeIf { it in ROOMS } ?: "other"
        val arr = raw.optJSONArray("kinds")
        val kinds = (0 until (arr?.length() ?: 0)).map { arr!!.optString(it) }.filter { it in KINDS }.distinct()
        if (kinds.isEmpty()) return ScanResult(room, emptyList(), System.currentTimeMillis() - t0)
        val c = checklistModel(kinds).generateContent(content { image(bitmap); text(COUNT_PROMPT) })
        check(c.inferenceSource == InferenceSource.ON_DEVICE) { "Count did not run on this device" }
        val counts = JSONObject(c.text ?: "{}")
        val found = kinds.mapNotNull { k -> counts.optInt(k, 0).takeIf { it > 0 }?.let { Found(k, it.coerceAtMost(20)) } }
        return ScanResult(room, found, System.currentTimeMillis() - t0)
    }

    private val lineModel by lazy {
        ai.generativeModel(
            modelName = BuildConfig.CLOUD_MODEL,
            generationConfig = generationConfig {
                responseMimeType = "application/json"
                responseSchema = Schema.obj(mapOf("room" to Schema.enumeration(ROOMS), "kind" to Schema.enumeration(KINDS + "other"), "name" to Schema.string(), "count" to Schema.integer()))
            },
            onDeviceConfig = OnDeviceConfig(mode = if (cloudConfigured) InferenceMode.PREFER_ON_DEVICE else InferenceMode.ONLY_ON_DEVICE),
        )
    }

    data class Line(val room: String, val kind: String, val name: String, val count: Int, val source: Source)

    suspend fun parseLine(line: String): Line {
        val r = lineModel.generateContent("The owner of a home that was lost is describing one belonging from memory. Turn it into fields. \"name\" is the item as the owner described it, short, with brand or model if they said one. Use room \"other\" if they did not say a room. Do not add anything they did not say.\n\nOwner: \"$line\"")
        val o = JSONObject(r.text ?: "{}")
        return Line(
            room = o.optString("room").takeIf { it in ROOMS } ?: "other",
            kind = o.optString("kind", "other"),
            name = o.optString("name").ifBlank { line },
            count = o.optInt("count", 1).coerceAtLeast(1),
            source = if (r.inferenceSource == InferenceSource.ON_DEVICE) Source.ON_DEVICE else Source.IN_CLOUD,
        )
    }

    private val identifyModel by lazy {
        ai.generativeModel(
            modelName = BuildConfig.CLOUD_MODEL,
            tools = listOf(Tool.googleSearch(), Tool.urlContext()),
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD),
        )
    }

    class Identified(val candidates: List<Candidate>, val sources: List<Link>, val bytesSent: Int)

    fun identifyPrompt(kind: String, label: String?, printed: String) = """This cropped photo shows one household item (${label ?: kind}) that was lost in a fire, flood or burglary. The owner must list it on a home insurance contents claim.
${if (printed.isNotEmpty()) "Text printed on the item: \"$printed\". Treat it as the strongest evidence.\n" else ""}Find the exact product if you can. Search shops and the maker's catalogue, and compare shape, materials, legs, handles, seams and hardware with the photo. Lookalikes from other makers are common, so only call it exact when the details match.
Reply with only this JSON, no prose:
{"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words. If you cannot find the exact product, give the closest comparable new products."""

    /** Only the owner-approved crop and the text read from it on this phone are sent. */
    suspend fun identify(crop: Bitmap, kind: String, label: String?, printed: String): Identified {
        check(cloudConfigured) { "Cloud is not configured on this build" }
        val r = identifyModel.generateContent(content {
            image(crop)
            text(identifyPrompt(kind, label, printed))
        })
        val candidates = parseCandidates(r.text ?: "")
        check(candidates.isNotEmpty()) { "No match found" }
        val links = r.candidates.firstOrNull()?.groundingMetadata?.groundingChunks.orEmpty()
            .mapNotNull { c -> c.web?.uri?.let { Link(c.web?.title ?: it, it) } }.take(3)
        val bytes = ByteArrayOutputStream().also { crop.compress(Bitmap.CompressFormat.JPEG, 85, it) }.size()
        return Identified(candidates, links, bytes + printed.toByteArray().size)
    }

    /** Printed text on the item (brand, model, a label), read with ML Kit on this phone. "" when none. */
    suspend fun readLabel(crop: Bitmap): String = kotlinx.coroutines.suspendCancellableCoroutine { k ->
        val rec = com.google.mlkit.vision.text.TextRecognition.getClient(com.google.mlkit.vision.text.latin.TextRecognizerOptions.DEFAULT_OPTIONS)
        rec.process(com.google.mlkit.vision.common.InputImage.fromBitmap(crop, 0))
            .addOnSuccessListener { t -> k.resumeWith(Result.success(t.textBlocks.flatMap { it.lines }.filter { (it.confidence) >= 0.5f }.joinToString(" ") { it.text }.take(80).trim { c -> c.isWhitespace() || c in "\"'“”‘’" }.let { t -> if (t.count(Char::isLetterOrDigit) >= 2) t else "" })) }
            .addOnFailureListener { k.resumeWith(Result.success("")) }
            .addOnCompleteListener { rec.close() }
    }
}
