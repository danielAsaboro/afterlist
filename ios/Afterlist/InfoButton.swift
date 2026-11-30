import SwiftUI

/// A small ⓘ that opens one or two plain sentences (the words come from Help.swift). The glyph is small, the tap target 44×44.
/// A real popover on iPhone too: a tap outside or VoiceOver's escape gesture closes it, and VoiceOver moves into it and reads the text.
/// The tint follows the text it sits beside (neutral ink, or white on the warm header), never a provenance colour.
struct InfoButton: View {
    @Environment(AppModel.self) private var model
    let key: HelpKey
    @State private var open = false

    var body: some View {
        let h = HelpText.of(key, share: model.config.noListShare, cap: model.config.noListCap)
        Button { open = true } label: {
            Image(systemName: "info.circle").font(.system(size: 15, weight: .regular)).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .frame(width: 24, height: 24)
        .accessibilityLabel("About \(h.topic)")
        .accessibilityHint("Shows a short explanation")
        .popover(isPresented: $open) {
            Text(h.text).font(.subheadline).foregroundStyle(Pal.ink).fixedSize(horizontal: false, vertical: true)
                .padding(16).frame(width: 300, alignment: .leading)
                .presentationCompactAdaptation(.popover)
                .presentationBackground(Pal.card)
        }
    }
}
