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
 * - Price one item: ONLY_IN_CLOUD with Google Search grounding, on an owner-drawn crop.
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
            "items" to Schema.array(Schema.obj(mapOf("kind" to Schema.enumeration(KINDS), "count" to Schema.integer())), maxItems = 20),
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
        generationConfig = generationConfig { responseMimeType = "application/json"; responseSchema = Schema.obj(kinds.associateWith { Schema.boolean() }) },
        onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE),
    )

    suspend fun status(): OnDeviceModelStatus? = scanModel.onDeviceExtension?.checkStatus()
    fun download(): Flow<com.google.firebase.ai.DownloadStatus>? = scanModel.onDeviceExtension?.download()

    const val SCAN_PROMPT = "This is a photo of a room in someone's home. For each kind of belonging you can clearly see, give its kind from the list and how many. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is."
    const val CHECK_PROMPT = "For each kind of thing, answer true only if it is clearly visible in this photo, otherwise false."

    data class ScanResult(val room: String, val found: List<Found>, val ms: Long)

    /** Two passes, as on web and iOS: closed-list kinds, then one true/false checklist call. */
    suspend fun scan(bitmap: Bitmap): ScanResult {
        val t0 = System.currentTimeMillis()
        val r = scanModel.generateContent(content { image(bitmap); text(SCAN_PROMPT) })
        check(r.inferenceSource == InferenceSource.ON_DEVICE) { "Scan did not run on this device" }
        val raw = JSONObject(r.text ?: "{}")
        val room = raw.optString("room").takeIf { it in ROOMS } ?: "other"
        val listed = LinkedHashMap<String, Int>()
        val arr = raw.optJSONArray("items")
        for (i in 0 until (arr?.length() ?: 0)) {
            val o = arr!!.getJSONObject(i)
            val k = o.optString("kind"); val c = o.optInt("count", 1).coerceIn(1, 20)
            if (k in KINDS) listed[k] = maxOf(listed[k] ?: 0, c)
        }
        if (listed.isEmpty()) return ScanResult(room, emptyList(), System.currentTimeMillis() - t0)
        val c = checklistModel(listed.keys.toList()).generateContent(content { image(bitmap); text(CHECK_PROMPT) })
        check(c.inferenceSource == InferenceSource.ON_DEVICE) { "Check did not run on this device" }
        val seen = JSONObject(c.text ?: "{}")
        val found = listed.filter { (k, _) -> seen.optBoolean(k, false) }.map { (k, n) -> Found(k, n) }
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

    private val priceModel by lazy {
        ai.generativeModel(
            modelName = BuildConfig.CLOUD_MODEL,
            tools = listOf(Tool.googleSearch()),
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD),
        )
    }

    suspend fun price(crop: Bitmap, kind: String, label: String?): Price {
        check(cloudConfigured) { "Cloud is not configured on this build" }
        val r = priceModel.generateContent(content {
            image(crop)
            text("""This cropped photo shows one household item (${label ?: kind}) that was lost and must be listed on a home insurance contents claim.
Identify its make and model if you can tell, otherwise describe it in a few words. Then search for what it costs to buy a comparable new one today in the United States.
Reply with only this JSON, no prose: {"make": string, "model": string, "usd": number}
Use "" for make or model you cannot tell. usd is one typical new replacement price in US dollars.""")
        })
        val text = r.text ?: ""
        val o = JSONObject(text.substring(text.indexOf('{').coerceAtLeast(0), text.lastIndexOf('}') + 1))
        val usd = o.optDouble("usd", 0.0)
        check(usd > 0) { "No price found" }
        val links = r.candidates.firstOrNull()?.groundingMetadata?.groundingChunks.orEmpty()
            .mapNotNull { c -> c.web?.uri?.let { Link(c.web?.title ?: it, it) } }.take(3)
        val bytes = ByteArrayOutputStream().also { crop.compress(Bitmap.CompressFormat.JPEG, 85, it) }.size()
        return Price(o.optString("make"), o.optString("model"), Math.round(usd).toDouble(), links, Source.IN_CLOUD, bytes)
    }
}
