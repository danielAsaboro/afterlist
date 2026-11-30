import SwiftUI
import WebKit

/// Google Search suggestions (searchEntryPoint.renderedContent), which Google's grounding terms require next to grounded results.
/// Shown exactly as Google sent it, in its own non-persistent WKWebView with JavaScript off: nothing of ours or the model's is
/// injected. Tapping a suggestion opens Google in Safari, never inside the app. Sized to its content.
/// The web isolates the same markup in a shadow root (src/main.ts); Android uses a WebView (SearchSuggestion.kt).
struct SearchSuggestion: View {
    let html: String?
    @State private var height: CGFloat = 1

    var body: some View {
        if let html, !html.isEmpty {
            SuggestionWeb(html: html, height: $height)
                .frame(maxWidth: .infinity)
                .frame(height: height)
                .accessibilityLabel("Google Search suggestions")
        }
    }
}

private struct SuggestionWeb: UIViewRepresentable {
    let html: String
    @Binding var height: CGFloat

    func makeCoordinator() -> Coordinator { Coordinator(height: $height) }

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        cfg.defaultWebpagePreferences.allowsContentJavaScript = false
        let web = WKWebView(frame: .zero, configuration: cfg)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.navigationDelegate = context.coordinator
        context.coordinator.observe(web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        // Load once per markup, not on every SwiftUI update. The viewport makes it lay out at the card's width.
        guard context.coordinator.loaded != html else { return }
        context.coordinator.loaded = html
        web.loadHTMLString("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" + html, baseURL: nil)
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        var height: Binding<CGFloat>
        var loaded: String?
        private var sizeWatch: NSKeyValueObservation?
        init(height: Binding<CGFloat>) { self.height = height }

        /// Follows the content's own height (no script needed), so the view is exactly as tall as the chips.
        func observe(_ web: WKWebView) {
            sizeWatch = web.scrollView.observe(\.contentSize, options: [.new]) { [weak self] sv, _ in
                let h = sv.contentSize.height
                DispatchQueue.main.async { if h > 0, abs((self?.height.wrappedValue ?? 0) - h) > 0.5 { self?.height.wrappedValue = h } }
            }
        }

        /// Only the markup itself loads here; any tap on a suggestion opens in Safari.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
            if action.navigationType == .linkActivated, let url = action.request.url {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
            } else {
                decisionHandler(action.request.url?.scheme == "about" || action.navigationType == .other ? .allow : .cancel)
            }
        }
    }
}
