package app.afterlist

import android.content.Context
import android.graphics.Bitmap
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceModelOption
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerateContentResponse
import com.google.firebase.ai.type.GroundingMetadata
import com.google.firebase.ai.type.UrlContextMetadata
import com.google.firebase.ai.type.UsageMetadata
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.Tool
import com.google.firebase.ai.type.UrlRetrievalStatus
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.remoteconfig.remoteConfig
import com.google.firebase.remoteconfig.remoteConfigSettings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.concurrent.ConcurrentHashMap
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import kotlinx.coroutines.flow.Flow
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Firebase AI Logic on Android.
 * - Photo scan and checklist: ONLY_ON_DEVICE (Gemini Nano through AICore). Never a silent fallback: only on a phone with
 *   no on-device model, and only for a batch the owner said yes to, the same scan runs ONLY_IN_CLOUD (see CloudScan.kt).
 * - Spoken/typed line: PREFER_ON_DEVICE. Only the owner's own words can fall back.
 * - Identify one item: printed text read on-device (ML Kit), then ONLY_IN_CLOUD with Google Search and URL context
 *   on an owner-drawn crop. The cloud returns up to three products; the owner says which one it is.
 * - Cover letter: PREFER_IN_CLOUD, streamed, on the kept list only (see Letter.kt).
 * Every cloud call reports its bytes and the tokens the cloud billed through `onSend(bytes, tokens)`.
 * Cloud models are built from [config] at call time, so a Remote Config change applies to the next call.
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

    /** Code defaults (the build may set the model), then Remote Config once fetched. */
    private val base = Config.DEFAULTS.copy(cloudModel = BuildConfig.CLOUD_MODEL.ifBlank { Config.DEFAULTS.cloudModel })
    /** Live settings, read by the UI too; changes only when Remote Config delivers valid values. */
    var config by mutableStateOf(base)
        private set

    /**
     * Reads the control plane down (never up): cloud model, cloud-scan kill switch, thinking on identify, SB 495 numbers.
     * Only with a configured project; the defaults keep the app whole if it fails or is offline. No App Check needed.
     */
    suspend fun loadConfig(): Config {
        if (!cloudConfigured) return config
        val rc = Firebase.remoteConfig
        runCatching {
            rc.setConfigSettingsAsync(remoteConfigSettings { minimumFetchIntervalInSeconds = if (BuildConfig.DEBUG) 60 else 3600 }).done()
            rc.setDefaultsAsync(defaultStrings(base)).done()
            rc.fetchAndActivate().done()
        } // offline or not set up: keep what we have
        config = readConfig({ k -> if (k in Config.KEYS) rc.getString(k) else null }, base)
        return config
    }

    /** Waits for a Play services task; its failure is thrown here. */
    private suspend fun <T> com.google.android.gms.tasks.Task<T>.done(): T = kotlinx.coroutines.suspendCancellableCoroutine { k ->
        addOnCompleteListener { t -> k.resumeWith(if (t.isSuccessful) Result.success(t.result) else Result.failure(t.exception ?: IllegalStateException("Task failed"))) }
    }

    /** One model per settings it was built with; rebuilt only when Remote Config changes the model or thinking. */
    private val models = ConcurrentHashMap<String, GenerativeModel>()
    private fun model(key: String, build: () -> GenerativeModel) = models.getOrPut("$key|${config.cloudModel}|${config.identifyThinking}|$fastModel", build)

    /** Hears where every model call ran, from the SDK's own inferenceSource (the "AI runs" count). */
    var onRan: (Source) -> Unit = {}

    /**
     * Opt-in from Settings: Gemini Nano 4 (AICore's PREVIEW_FAST model) instead of the stable model, for every on-device call.
     * Off by default. Changing it rebuilds the on-device models; the status check then says whether this phone has it.
     */
    var fastModel by mutableStateOf(false)
        private set
    fun useFastModel(on: Boolean) { if (on != fastModel) { fastModel = on; scanModels.clear(); models.clear() } }
    private fun onDevice(mode: InferenceMode) = OnDeviceConfig(mode = mode, modelOption = if (fastModel) OnDeviceModelOption.PREVIEW_FAST else OnDeviceModelOption.STABLE)

    private val scanSchema = Schema.obj(
        mapOf(
            "room" to Schema.enumeration(ROOMS),
            "kinds" to Schema.array(Schema.enumeration(KINDS), maxItems = 25),
        )
    )

    private val scanModels = ConcurrentHashMap<Boolean, GenerativeModel>()
    private val scanModel get() = scanModels.getOrPut(fastModel) {
        ai.generativeModel(
            modelName = base.cloudModel,
            generationConfig = generationConfig { responseMimeType = "application/json"; responseSchema = scanSchema },
            onDeviceConfig = onDevice(InferenceMode.ONLY_ON_DEVICE),
        )
    }

    private fun countSchema(kinds: List<String>) = Schema.obj(kinds.associateWith { Schema.integer() })

    private fun checklistModel(kinds: List<String>) = ai.generativeModel(
        modelName = base.cloudModel,
        generationConfig = generationConfig { responseMimeType = "application/json"; responseSchema = countSchema(kinds) },
        onDeviceConfig = onDevice(InferenceMode.ONLY_ON_DEVICE),
    )

    suspend fun status(): OnDeviceModelStatus? = scanModel.onDeviceExtension?.checkStatus()
    fun download(): Flow<com.google.firebase.ai.DownloadStatus>? = scanModel.onDeviceExtension?.download()
    /** Loads the on-device model into memory so the first scan starts sooner. */
    suspend fun warmUp() { scanModel.onDeviceExtension?.warmUp() }
    /** The on-device model AICore will run (e.g. a Gemini Nano version), as the SDK names it; null when it can't say. */
    suspend fun modelName(): String? = runCatching { scanModel.onDeviceExtension?.getModelName() }.getOrNull()?.takeIf { it.isNotBlank() }

    /** Tokens the cloud billed for a reply, from its own usage metadata. */
    private fun tokensOf(r: GenerateContentResponse) = r.usageMetadata?.totalTokenCount ?: 0
    /**
     * Prompt tokens Gemini served from its implicit cache, as the reply reports them (0 when nothing was reused).
     * Prompts put the fixed instructions first so a hit is possible; most are below the cache's minimum size, so this is usually 0.
     */
    private fun cachedOf(r: GenerateContentResponse) = r.usageMetadata?.cachedContentTokenCount ?: 0
    private fun appCheck(e: Exception) = Regex("app ?check", RegexOption.IGNORE_CASE).containsMatchIn(e.toString())

    const val SCAN_PROMPT = "This is a photo of a room in someone's home. List each kind of belonging you can clearly see, from the list. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is."
    const val COUNT_PROMPT = "For each kind of thing, how many can you clearly see in this photo? Use 0 if it is not clearly visible."

    /** The stored photo: the bitmap for the on-device model, its JPEG bytes for the cloud (so the ledger counts exactly what is sent). */
    class ScanImage(val bitmap: Bitmap, val jpeg: ByteArray)

    private fun parseList(text: String?, source: Source, bytes: Int): ListPass {
        val raw = JSONObject(text ?: "{}")
        val arr = raw.optJSONArray("kinds")
        return ListPass(raw.optString("room"), (0 until (arr?.length() ?: 0)).map { arr!!.optString(it) }, source, bytes)
    }
    private fun countsOf(text: String?, kinds: List<String>, source: Source, bytes: Int): CountPass {
        val o = JSONObject(text ?: "{}")
        return CountPass(kinds.associateWith { o.optInt(it, 0) }, source, bytes)
    }
    /** Where a call ran, as the SDK reported it (never assumed); every report is counted through [onRan]. */
    private fun reported(s: InferenceSource?) = when (s) { InferenceSource.ON_DEVICE -> Source.ON_DEVICE; InferenceSource.IN_CLOUD -> Source.IN_CLOUD; else -> null }?.also { onRan(it) }
    private fun sourceOf(s: InferenceSource?) = reported(s) ?: error("Response did not report where it ran")

    /** Every call is on-device; an on-device failure is reported, never retried in the cloud. */
    val deviceScan = object : ScanRunner<ScanImage> {
        override val where = Source.ON_DEVICE
        override suspend fun list(image: ScanImage) = scanModel.generateContent(content { image(image.bitmap); text(SCAN_PROMPT) }).let { parseList(it.text, sourceOf(it.inferenceSource), 0) }
        override suspend fun count(image: ScanImage, kinds: List<String>) = checklistModel(kinds).generateContent(content { image(image.bitmap); text(COUNT_PROMPT) }).let { countsOf(it.text, kinds, sourceOf(it.inferenceSource), 0) }
    }

    /** The cloud refuses maxItems on a 60-word enum array as "too many states"; twoPass caps kinds at 25 instead. */
    private val cloudScanSchema = Schema.obj(mapOf("room" to Schema.enumeration(ROOMS), "kinds" to Schema.array(Schema.enumeration(KINDS))))

    /** Same prompts and schemas, ONLY_IN_CLOUD. Used only for photos the owner said yes to, on a phone with no on-device model. */
    private fun cloudJson(schema: Schema) = ai.generativeModel(
        modelName = config.cloudModel,
        generationConfig = generationConfig { responseMimeType = "application/json"; responseSchema = schema; temperature = 0f },
        onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD),
    )

    /**
     * Sends the downscaled photo (the stored JPEG the scan reads) twice: list, then count. [onSend] hears each request
     * that went out, on a reply or on a failure after sending; an App Check refusal comes before the request and counts nothing.
     */
    fun cloudScan(onSend: (Int, Int) -> Unit) = object : ScanRunner<ScanImage> {
        override val where = Source.IN_CLOUD
        private suspend fun send(schema: Schema, prompt: String, image: ScanImage): Pair<GenerateContentResponse, Int> {
            check(cloudConfigured && config.cloudScan) { "Cloud scan is off on this build" }
            val bytes = image.jpeg.size + prompt.toByteArray().size
            val r = try {
                cloudJson(schema).generateContent(content { text(prompt); inlineData(image.jpeg, "image/jpeg") })
            } catch (e: Exception) {
                if (!appCheck(e)) onSend(bytes, 0)
                throw e
            }
            onSend(bytes, tokensOf(r))
            return r to bytes
        }
        override suspend fun list(image: ScanImage) = send(cloudScanSchema, SCAN_PROMPT, image).let { (r, n) -> parseList(r.text, sourceOf(r.inferenceSource), n) }
        override suspend fun count(image: ScanImage, kinds: List<String>) = send(countSchema(kinds), COUNT_PROMPT, image).let { (r, n) -> countsOf(r.text, kinds, sourceOf(r.inferenceSource), n) }
    }

    private fun lineModel() = model("line") {
        ai.generativeModel(
            modelName = config.cloudModel,
            generationConfig = generationConfig {
                responseMimeType = "application/json"
                responseSchema = Schema.obj(mapOf("room" to Schema.enumeration(ROOMS), "kind" to Schema.enumeration(KINDS + "other"), "name" to Schema.string(), "count" to Schema.integer()))
            },
            onDeviceConfig = onDevice(if (cloudConfigured) InferenceMode.PREFER_ON_DEVICE else InferenceMode.ONLY_ON_DEVICE),
        )
    }

    /** [source] is where a model ran, or null when no model ran ("As typed": fixed rules on this phone, `Line.kt`). */
    data class Line(val room: String, val kind: String, val name: String, val count: Int, val usd: Double?, val source: Source?, val tokens: Int, val bytesSent: Int = 0)

    private const val LINE_PROMPT = "The owner of a home that was lost is describing one belonging from memory. Turn it into fields. \"name\" is the item as the owner described it, short, with brand or model if they said one. Use room \"other\" if they did not say a room. Do not add anything they did not say.\n\nOwner: "
    private fun lineFrom(line: String, r: GenerateContentResponse, bytesSent: Int): Line {
        val o = JSONObject(r.text ?: "{}")
        return Line(
            room = o.optString("room").takeIf { it in ROOMS } ?: "other",
            kind = o.optString("kind", "other"),
            name = o.optString("name").ifBlank { line },
            count = o.optInt("count", 1).coerceIn(1, 50),
            usd = parseLineOnDevice(line).usd, // the model has no price slot; a price the owner said is kept from the rules
            source = sourceOf(r.inferenceSource),
            tokens = if (r.inferenceSource == InferenceSource.IN_CLOUD) tokensOf(r) else 0,
            bytesSent = bytesSent,
        )
    }

    /**
     * The owner's line → fields, never a dead end. With an on-device model ([deviceReady]): the model, on this phone.
     * Without one, or if it fails: fixed rules on this phone, no model. Nothing is sent either way.
     */
    suspend fun parseLine(line: String, deviceReady: Boolean): Line {
        if (deviceReady) runCatching {
            val r = lineModel().generateContent(LINE_PROMPT + "\"$line\"")
            return lineFrom(line, r, if (r.inferenceSource == InferenceSource.IN_CLOUD) line.toByteArray().size else 0)
        }
        val f = parseLineOnDevice(line)
        return Line(f.room, f.kind, f.name, f.count, f.usd, null, 0)
    }

    private val cloudLineSchema = Schema.obj(mapOf("room" to Schema.enumeration(ROOMS), "kind" to Schema.enumeration(KINDS + "other"), "name" to Schema.string(), "count" to Schema.integer()))
    /** Only on the owner's tap, after they have seen the exact words. [onSend] hears the bytes once they have gone out. */
    suspend fun tidyLineInCloud(line: String, onSend: (Int, Int, Int) -> Unit): Line {
        check(cloudConfigured) { "Cloud is not configured on this build" }
        val prompt = LINE_PROMPT + "\"$line\""
        val bytes = prompt.toByteArray().size
        val r = try { cloudJson(cloudLineSchema).generateContent(prompt) } catch (e: Exception) { if (!appCheck(e)) onSend(bytes, 0, 0); throw e }
        onSend(bytes, tokensOf(r), cachedOf(r))
        return lineFrom(line, r, 0)
    }

    /** With thinking on, Gemini also returns a short summary of how it searched and compared ("How it matched"). */
    private fun identifyModel() = model("identify") {
        ai.generativeModel(
            modelName = config.cloudModel,
            generationConfig = generationConfig { if (config.identifyThinking) thinkingConfig = thinkingConfig { includeThoughts = true } },
            tools = listOf(Tool.googleSearch(), Tool.urlContext()),
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD),
        )
    }

    /**
     * Price lookups are simple and run in batches, so they think at the LOW level: less quota and a faster reply. No thought
     * summary ("How it matched" is only on identify and search shops). Older models that reject a level get none.
     */
    private fun priceModel() = model("price") {
        ai.generativeModel(
            modelName = config.cloudModel,
            generationConfig = generationConfig { temperature = 0.2f; if (takesThinkingLevel(config.cloudModel)) thinkingConfig = thinkingConfig { thinkingLevel = ThinkingLevel.LOW } },
            tools = listOf(Tool.googleSearch(), Tool.urlContext()),
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_IN_CLOUD),
        )
    }

    /** Google's Search suggestion markup, which must be shown with grounded results (rendered isolated, see SearchSuggestion). */
    private fun searchHtml(r: GenerateContentResponse) = r.candidates.firstOrNull()?.groundingMetadata?.searchEntryPoint?.renderedContent?.takeIf { it.isNotBlank() }

    /**
     * [source] is where the call really ran, from the response's inferenceSource (null when the response didn't say).
     * [read] holds the shop pages URL context actually retrieved. [thinking] is the model's own thought summary, plain text.
     */
    class Identified(val candidates: List<Candidate>, val sources: List<Link>, val bytesSent: Int, val source: Source?, val read: List<String>, val thinking: String? = null, val searchHtml: String? = null)

    /** Candidates plus the proof: search sources and the shop pages URL context read. */
    private fun grounded(text: String, thinking: String, meta: GroundingMetadata?, urls: UrlContextMetadata?, source: InferenceSource?, bytes: Int): Identified {
        val candidates = parseCandidates(text)
        check(candidates.isNotEmpty()) { "No match found" }
        val links = meta?.groundingChunks.orEmpty().mapNotNull { c -> c.web?.uri?.let { Link(c.web?.title ?: it, it) } }.take(3)
        val read = urls?.urlMetadata.orEmpty().mapNotNull { u -> u.retrievedUrl?.takeIf { u.urlRetrievalStatus == UrlRetrievalStatus.SUCCESS } }
        val html = meta?.searchEntryPoint?.renderedContent?.takeIf { it.isNotBlank() }
        return Identified(candidates, links, bytes, reported(source), read, thinking.trim().ifEmpty { null }, html)
    }

    /**
     * Streams a grounded call so "How it matched" (the model's own thought summary) appears while it searches; [onThinking]
     * hears the summary so far, as plain text. The reply is rebuilt from the chunks: the answer text, the last non-empty
     * grounding metadata (it carries the Search suggestion Google requires), the first URL-context metadata, the last usage
     * metadata and where it ran. Same rules as the web's ChunkFold (src/stream.ts). [onSend] hears the bytes once the request
     * went out, on a reply or on a failure after sending (not on an App Check refusal), as before.
     */
    private suspend fun streamGrounded(prompt: com.google.firebase.ai.type.Content, bytes: Int, onSend: (Int, Int, Int) -> Unit, onThinking: (String) -> Unit): Identified {
        val text = StringBuilder(); val thinking = StringBuilder()
        var source: InferenceSource? = null; var usage: UsageMetadata? = null
        var meta: GroundingMetadata? = null; var urls: UrlContextMetadata? = null
        try {
            identifyModel().generateContentStream(prompt).collect { c ->
                c.text?.let { text.append(it) }
                c.inferenceSource?.let { source = it }
                c.usageMetadata?.let { usage = it }
                val c0 = c.candidates.firstOrNull()
                c0?.groundingMetadata?.takeIf { g -> g.groundingChunks.isNotEmpty() || g.searchEntryPoint != null }?.let { meta = it }
                if (urls == null) c0?.urlContextMetadata?.takeIf { it.urlMetadata.isNotEmpty() }?.let { urls = it }
                c.thoughtSummary?.takeIf { it.isNotEmpty() }?.let { thinking.append(it); onThinking(thinking.toString()) }
            }
        } catch (e: Exception) {
            if (!(e.message ?: "").contains("appcheck", ignoreCase = true) && e !is kotlinx.coroutines.CancellationException) onSend(bytes, usage?.totalTokenCount ?: 0, 0)
            throw e
        }
        onSend(bytes, usage?.totalTokenCount ?: 0, usage?.cachedContentTokenCount ?: 0)
        return grounded(text.toString(), thinking.toString(), meta, urls, source, bytes)
    }

    /** Fixed instructions first, the item last, so identify calls share their opening text (see cachedOf). Same as the web's IDENTIFY_PROMPT. */
    fun identifyPrompt(kind: String, label: String?, printed: String) = """The owner of a home lost in a fire, flood or burglary must list one household item on a home insurance contents claim. The photo is a crop of that item.
Find the exact product if you can. Search shops and the maker's catalogue, and compare shape, materials, legs, handles, seams and hardware with the photo. Lookalikes from other makers are common, so only call it exact when the details match. If text printed on the item is given below, treat it as the strongest evidence.
Reply with only this JSON, no prose:
{"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words. If you cannot find the exact product, give the closest comparable new products.

Item: ${label ?: kind}""" + (if (printed.isNotEmpty()) "\nText printed on the item: \"$printed\"" else "")

    /** Only the owner-approved crop and the text read from it on this phone are sent. */
    /** [onSend] hears the bytes once the crop has gone out: on a reply, or on a failure after sending (not an App Check refusal). */
    /** [onThinking] hears "How it matched" as it streams (only when Remote Config has thinking on). */
    suspend fun identify(crop: Bitmap, kind: String, label: String?, printed: String, onSend: (Int, Int, Int) -> Unit, onThinking: (String) -> Unit = {}): Identified {
        check(cloudConfigured) { "Cloud is not configured on this build" }
        val bytes = ByteArrayOutputStream().also { crop.compress(Bitmap.CompressFormat.JPEG, 85, it) }.size() + printed.toByteArray().size
        return streamGrounded(content { text(identifyPrompt(kind, label, printed)); image(crop) }, bytes, onSend, onThinking)
    }

    /** Fixed instructions first, the owner's words last (see cachedOf). Same as the web's SHOP_PROMPT. */
    fun shopPrompt(words: String) = """The owner of a home lost in a fire, flood or burglary must list one belonging on a home insurance contents claim. Their own words for it are at the end.
Find that product, or if it is not specific enough, the closest comparable new products. Search shops and the maker's catalogue.
Reply with only this JSON, no prose:
{"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words.

In their own words: "$words""""

    /** Search shops by the owner's own words: ONLY_IN_CLOUD with Google Search. Only these words leave; no photo, no list. */
    /** [onSend] hears the bytes once the words have gone out: on a reply, or on a failure after sending (not an App Check refusal). */
    suspend fun searchShops(words: String, onSend: (Int, Int, Int) -> Unit, onThinking: (String) -> Unit = {}): Identified {
        check(cloudConfigured) { "Cloud is not configured on this build" }
        return streamGrounded(content { text(shopPrompt(words)) }, words.toByteArray(Charsets.UTF_8).size, onSend, onThinking)
    }

    /** Cloud writes it; offline (or with the API off) the SDK falls back to the on-device model. No response schema. */
    private fun letterModel() = model("letter") {
        ai.generativeModel(
            modelName = config.cloudModel,
            generationConfig = generationConfig { temperature = 0.3f },
            onDeviceConfig = onDevice(if (cloudConfigured) InferenceMode.PREFER_IN_CLOUD else InferenceMode.ONLY_ON_DEVICE),
        )
    }

    class Letter(val text: String, val source: Source, val bytesSent: Int, val tokens: Int)

    /**
     * Streams the letter into [onText]. Where it ran comes from the responses. [onSend] hears the prompt's bytes and the
     * tokens only when it ran in the cloud: on a finished reply, or on a failure after a chunk had come back from the cloud.
     */
    suspend fun writeLetter(prompt: String, onText: (String) -> Unit, onSend: (Int, Int, Int) -> Unit): Letter {
        val bytes = prompt.toByteArray(Charsets.UTF_8).size
        val text = StringBuilder()
        var where: InferenceSource? = null
        var tokens = 0
        var cached = 0
        try {
            letterModel().generateContentStream(prompt).collect { c ->
                c.inferenceSource?.let { where = it }
                c.usageMetadata?.let { tokens = it.totalTokenCount; cached = it.cachedContentTokenCount }
                c.text?.let { text.append(it); onText(text.toString()) }
            }
        } catch (e: Exception) {
            if (where == InferenceSource.IN_CLOUD && e !is kotlinx.coroutines.CancellationException) onSend(bytes, tokens, cached)
            throw e
        }
        val source = sourceOf(where)
        if (source == Source.IN_CLOUD) onSend(bytes, tokens, cached)
        return Letter(text.toString(), source, if (source == Source.IN_CLOUD) bytes else 0, if (source == Source.IN_CLOUD) tokens else 0)
    }

    /** One reply for a room batch: a candidate per item (null where nothing was found), and where the call really ran. */
    class Suggestions(val perItem: List<Candidate?>, val sources: List<Link>, val bytesSent: Int, val source: Source? = null, val tokens: Int = 0, val searchHtml: String? = null)

    /** Suggest prices for kept items: ONLY_IN_CLOUD with Google Search. Only each item's name and room leave (batchWords), shown first; no photo. */
    /** [onSend] hears the bytes once the words have gone out: on a reply, or on a failure after sending (not an App Check refusal). */
    suspend fun suggestPrices(batch: PriceBatch, onSend: (Int, Int, Int) -> Unit): Suggestions {
        check(cloudConfigured) { "Cloud is not configured on this build" }
        val bytes = batchWords(batch).toByteArray(Charsets.UTF_8).size
        val r = try {
            priceModel().generateContent(pricePrompt(batch.items.map(::priceWords)))
        } catch (e: Exception) {
            if (!(e.message ?: "").contains("appcheck", ignoreCase = true) && e !is kotlinx.coroutines.CancellationException) onSend(bytes, 0, 0)
            throw e
        }
        onSend(bytes, tokensOf(r), cachedOf(r))
        val links = r.candidates.firstOrNull()?.groundingMetadata?.groundingChunks.orEmpty()
            .mapNotNull { c -> c.web?.uri?.let { Link(c.web?.title ?: it, it) } }.take(3)
        return Suggestions(parseSuggestions(r.text ?: "", batch.items.size), links, bytes, reported(r.inferenceSource), tokensOf(r), searchHtml(r))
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
