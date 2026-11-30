import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(Nav.self) private var nav
    @State private var confirmWipe = false
    @State private var writing = false

    var body: some View {
        let done = model.photos.filter { $0.status == .done && $0.source != .inCloud }.count
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                let sentBytes = model.sent.reduce(0) { $0 + $1.bytes }
                PageSummary(text: (model.deviceReady ? "On-device ready" : "No on-device model") + " · " + (sentBytes > 0 ? "\(bytes(sentBytes)) sent to cloud" : "Nothing sent to cloud"))
                SectionLabel(text: "On-device model", info: .model)
                HStack(spacing: 14) {
                    Badge(icon: "iphone", tint: model.deviceReady ? Pal.device : Pal.ink2, bg: model.deviceReady ? Pal.deviceBg : Pal.soft)
                    Text(model.modelState).font(.body.weight(.medium))
                    Spacer(minLength: 0)
                }
                .padding(16).card()

                SectionLabel(text: "Where your data went", info: .data).padding(.top, 12)
                VStack(alignment: .leading, spacing: 12) {
                    // Green and blue here mean only where something ran: on this iPhone, or in the cloud.
                    Ledger(icon: "iphone", tint: Pal.device, bg: Pal.deviceBg, label: "Read on this iPhone", value: plural(done, "photo"))
                    Ledger(icon: "cloud", tint: Pal.cloud, bg: Pal.cloudBg, label: "Sent to cloud", value: bytes(model.sent.reduce(0) { $0 + $1.bytes }))
                    Ledger(icon: "checkmark", tint: Pal.device, bg: Pal.deviceBg, label: "AI runs on this iPhone", value: model.runs.summary)
                    if !model.handed.isEmpty {
                        Ledger(icon: "wifi", tint: Pal.ink2, bg: Pal.soft, label: "Sent to your devices on this Wi-Fi", value: bytes(model.handed.reduce(0) { $0 + $1.bytes }))
                    }
                    GroupLabel(title: "What was sent")
                    if model.sent.isEmpty && model.handed.isEmpty { Text("No photo has left this iPhone").font(.footnote).foregroundStyle(Pal.ink2) }
                    ForEach(model.sent) { s in SentLine(what: withoutLibraryIDs(s.what), size: "\(bytes(s.bytes))\((s.tokens ?? 0) > 0 ? " · \(s.tokens!.formatted(.number.locale(Locale(identifier: "en_US")))) tokens" : "")\((s.cached ?? 0) > 0 ? " (\(s.cached!.formatted(.number.locale(Locale(identifier: "en_US")))) from cache)" : "")") }
                    ForEach(model.handed) { h in SentLine(what: "Photos and list to \(h.to), on this Wi-Fi", size: bytes(h.bytes)) }
                }
                .padding(16).card()

                SectionLabel(text: "Your list").padding(.top, 12)
                VStack(spacing: 0) {
                    ShareLink(item: model.exportURL()) { NavRow(icon: "square.and.arrow.down", text: "Export list") }
                    Divider().padding(.horizontal, 16)
                    Button { writing = true } label: { NavRow(icon: "envelope", text: "Write cover letter") }
                    Divider().padding(.horizontal, 16)
                    Button { Speaker.shared.toggle("list:all") { ReadAloud.list(model.view) } } label: {
                        NavRow(icon: "speaker.wave.2", text: Speaker.shared.playing == "list:all" ? "Stop reading the list" : "Read the list aloud")
                    }
                    Divider().padding(.horizontal, 16)
                    Button { nav.linking = true } label: { NavRow(icon: "wifi", text: "Connect a device on this Wi-Fi") }
                    Divider().padding(.horizontal, 16)
                    ShareLink(item: model.sharedURL()) { NavRow(icon: "square.and.arrow.up", text: "Share list to another device") }
                }
                .buttonStyle(.plain).card()

                Button { confirmWipe = true } label: { NavRow(icon: "trash", text: "Delete everything from this iPhone", color: Pal.failed) }
                    .buttonStyle(.plain).card()
            }
            .padding(20)
        }
        .background(Pal.page)
        .navigationTitle("Settings")
        .sheet(isPresented: $writing) { LetterSheet() }
        .confirmationDialog("Delete every photo, item and price from this iPhone?", isPresented: $confirmWipe, titleVisibility: .visible) {
            Button("Delete everything", role: .destructive) { model.wipe() }
        }
    }
}

private struct Badge: View {
    let icon: String, tint: Color, bg: Color
    var body: some View { Image(systemName: icon).foregroundStyle(tint).frame(width: 40, height: 40).background(bg, in: .circle).accessibilityHidden(true) }
}

private struct Ledger: View {
    let icon: String, tint: Color, bg: Color, label: String, value: String
    var body: some View {
        HStack(spacing: 14) {
            Badge(icon: icon, tint: tint, bg: bg)
            Text(label)
            Spacer()
            Text(value).fontWeight(.semibold)
        }
        .accessibilityElement(children: .combine)
    }
}

/// One request in Where your data went: what left on the left, its size on the right, a hairline above.
private struct SentLine: View {
    let what: String, size: String
    var body: some View {
        VStack(spacing: 8) {
            Divider()
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(what).font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
                Text(size).font(.footnote).foregroundStyle(Pal.ink2).monospacedDigit().multilineTextAlignment(.trailing).frame(maxWidth: 140, alignment: .trailing)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

private struct NavRow: View {
    let icon: String, text: String
    var color: Color = Pal.ink
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: icon).frame(width: 24)
            Text(text).font(.body.weight(.medium))
            Spacer()
            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Pal.ink2)
        }
        .foregroundStyle(color)
        .padding(16).frame(minHeight: 56)
        .contentShape(Rectangle())
    }
}

/// Only the kept list leaves; the owner's name, insurer and policy number are filled in on this iPhone.
struct LetterSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var source: Source?
    @State private var ms: Int?
    @State private var status = ""
    @State private var writing = false

    var body: some View {
        let kept = model.view.filter { $0.decision == .keep }.count
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(kept > 0 ? "Sends only your kept list (\(plural(kept, "item")), \(bytes(model.letterPrompt.utf8.count))). Your name, insurer and policy number are filled in on this device." : "Keep some items first.")
                        .font(.subheadline).foregroundStyle(Pal.ink2)
                    if kept > 0 {
                        Button(writing ? "Writing…" : "Write letter") { write() }.buttonStyle(DarkPill(wide: true)).disabled(writing)
                    }
                    if let source { SourceTag(source: source, ms: ms) }
                    if !status.isEmpty { Text(status).font(.subheadline.bold()).foregroundStyle(Pal.failed) }
                    if !text.isEmpty {
                        Text(text).font(.body).foregroundStyle(Pal.ink).textSelection(.enabled)
                            .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Pal.soft, in: .rect(cornerRadius: 18))
                    }
                    if !text.isEmpty && !writing {
                        HStack {
                            Button("Copy") {
                                UIPasteboard.general.string = text
                                AccessibilityNotification.Announcement("Letter copied").post()
                            }
                            .buttonStyle(SoftPill())
                            ShareLink(item: text) { Text("Share") }.buttonStyle(SoftPill())
                            let on = Speaker.shared.playing == "letter"
                            Button(on ? "Stop reading" : "Read aloud") { Speaker.shared.toggle("letter") { ReadAloud.letter(text) } }.buttonStyle(SoftPill(selected: on))
                        }
                    }
                }
                .padding(20)
            }
            .sheetChrome("Cover letter") { dismiss() }
            .presentationDetents([.medium, .large])
        }
        .onAppear { if !model.letterText.isEmpty { text = model.filled(model.letterText) } }
        .onDisappear { if Speaker.shared.playing == "letter" { Speaker.shared.stop() } }
    }

    private func write() {
        guard !writing else { return }
        writing = true
        status = ""; source = nil; ms = nil
        let t0 = Date()
        Task {
            defer { writing = false }
            do {
                let r = try await model.writeLetter { text = $0 }
                text = model.filled(r.text)
                source = r.source
                ms = Int(Date().timeIntervalSince(t0) * 1000)
                AccessibilityNotification.Announcement("Cover letter written \(r.source == .onDevice ? "on this device" : "in the cloud")").post()
            } catch {
                status = "Not written: \(error.localizedDescription)"
            }
        }
    }
}
