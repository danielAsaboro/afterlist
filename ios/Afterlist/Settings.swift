import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(Nav.self) private var nav
    @State private var confirmWipe = false

    var body: some View {
        let done = model.photos.filter { $0.status == .done && $0.source != .inCloud }.count
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                SectionLabel(text: "On-device model")
                HStack(spacing: 14) {
                    Badge(icon: "iphone", tint: model.deviceReady ? Pal.device : Pal.ink2, bg: model.deviceReady ? Pal.deviceBg : Pal.soft)
                    Text(model.modelState).font(.body.weight(.medium))
                    Spacer(minLength: 0)
                }
                .padding(16).card()

                SectionLabel(text: "Where your data went").padding(.top, 12)
                VStack(alignment: .leading, spacing: 12) {
                    // Green and blue here mean only where something ran: on this iPhone, or in the cloud.
                    Ledger(icon: "iphone", tint: Pal.device, bg: Pal.deviceBg, label: "Read on this iPhone", value: plural(done, "photo"))
                    Ledger(icon: "cloud", tint: Pal.cloud, bg: Pal.cloudBg, label: "Sent to cloud", value: bytes(model.sent.reduce(0) { $0 + $1.bytes }))
                    if !model.handed.isEmpty {
                        Ledger(icon: "wifi", tint: Pal.ink2, bg: Pal.soft, label: "Sent to your devices on this Wi-Fi", value: bytes(model.handed.reduce(0) { $0 + $1.bytes }))
                    }
                    if model.sent.isEmpty && model.handed.isEmpty { Text("No photo has left this iPhone").font(.footnote).foregroundStyle(Pal.ink2) }
                    ForEach(model.sent) { s in Text("\(s.what) · \(bytes(s.bytes))").font(.footnote).foregroundStyle(Pal.ink2) }
                    ForEach(model.handed) { h in Text("Photos and list to \(h.to), on this Wi-Fi · \(bytes(h.bytes))").font(.footnote).foregroundStyle(Pal.ink2) }
                }
                .padding(16).card()

                SectionLabel(text: "Your list").padding(.top, 12)
                VStack(spacing: 0) {
                    ShareLink(item: model.exportURL()) { NavRow(icon: "square.and.arrow.down", text: "Export list") }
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
