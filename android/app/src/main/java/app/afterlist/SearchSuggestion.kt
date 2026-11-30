package app.afterlist

import android.annotation.SuppressLint
import android.content.Intent
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.viewinterop.AndroidView

/**
 * Google Search suggestions (searchEntryPoint.renderedContent), which Google's grounding terms require next to grounded results.
 * Shown exactly as Google sent it, in its own WebView: no script, no file or content access, nothing of ours or the model's
 * injected. Tapping a suggestion opens Google in the browser, never inside the app. Sized to its content.
 * The web isolates the same markup in a shadow root (src/main.ts); iOS uses a WKWebView (SearchSuggestion.swift).
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun SearchSuggestion(html: String?, modifier: Modifier = Modifier) {
    if (html.isNullOrBlank()) return
    AndroidView(
        factory = { c ->
            WebView(c).apply {
                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                settings.javaScriptEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.domStorageEnabled = false
                setBackgroundColor(android.graphics.Color.TRANSPARENT)
                isVerticalScrollBarEnabled = false
                isHorizontalScrollBarEnabled = false
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        runCatching { c.startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        return true
                    }
                }
            }
        },
        // Load once per markup, not on every recomposition.
        update = { w -> if (w.tag != html) { w.tag = html; w.loadDataWithBaseURL(null, html, "text/html", "utf-8", null) } },
        modifier = modifier.fillMaxWidth().semantics { contentDescription = "Google Search suggestions" },
    )
}
