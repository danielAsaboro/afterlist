import SwiftUI

/// Tokens from design.md, the same values as the web (`src/style.css`) and Android (`Theme.kt`).
/// Device green and cloud blue mean only where something ran.
enum Pal {
    static let page = dyn(0xF0EEEB, 0x121211)
    static let card = dyn(0xFFFFFF, 0x1D1C1A)
    static let soft = dyn(0xF6F4F1, 0x262522)
    static let ink = dyn(0x1B1B1A, 0xF2F0EA)
    static let ink2 = dyn(0x6B675F, 0xA8A398)
    static let rule = dyn(0xE3DFD8, 0x34322E)
    static let tagBg = dyn(0xFCE1D2, 0x43271B)
    static let tagInk = dyn(0xA8431C, 0xF7B293)
    static let failed = dyn(0xA3261A, 0xF2A097)
    static let device = dyn(0x146C43, 0x7DD3A3)
    static let deviceBg = dyn(0xE6F4EC, 0x16301F)
    static let cloud = dyn(0x0B57D0, 0x8AB4F8)
    static let cloudBg = dyn(0xE8EFFC, 0x18243A)

    static func hex(_ v: UInt32) -> UIColor { UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1) }
    static func dyn(_ light: UInt32, _ dark: UInt32) -> Color { Color(UIColor { $0.userInterfaceStyle == .dark ? hex(dark) : hex(light) }) }
}

/// The one accent: a warm orange sweep over a muted mauve. Its stops are dark enough for white text at 4.5:1 where text sits.
struct Warm: View {
    var body: some View {
        ZStack {
            LinearGradient(stops: [.init(color: Color(Pal.hex(0x7A6E7A)), location: 0), .init(color: Color(Pal.hex(0xC0553A)), location: 0.55), .init(color: Color(Pal.hex(0xE8501A)), location: 1)],
                           startPoint: .bottomLeading, endPoint: .topTrailing)
            GeometryReader { g in
                let r = max(g.size.width, g.size.height)
                RadialGradient(colors: [Color(Pal.hex(0xFF7A3D)).opacity(0.7), .clear], center: UnitPoint(x: 0.92, y: 0.08), startRadius: 0, endRadius: r * 0.55)
                RadialGradient(colors: [Color(Pal.hex(0x6C6878)).opacity(0.55), .clear], center: UnitPoint(x: 0, y: 0.85), startRadius: 0, endRadius: r * 0.6)
            }
        }
    }
}

/// A white card on a soft shadow (an outline in dark mode, where shadows don't show).
struct CardStyle: ViewModifier {
    @Environment(\.colorScheme) private var scheme
    var radius: CGFloat = 24
    func body(content: Content) -> some View {
        content
            .background(Pal.card, in: .rect(cornerRadius: radius))
            .overlay { if scheme == .dark { RoundedRectangle(cornerRadius: radius).stroke(Pal.rule) } }
            .shadow(color: .black.opacity(scheme == .dark ? 0 : 0.07), radius: 14, y: 6)
    }
}
extension View { func card(_ radius: CGFloat = 24) -> some View { modifier(CardStyle(radius: radius)) } }

/// The primary action: a dark pill (light in dark mode).
struct DarkPill: ButtonStyle {
    var wide = false
    @Environment(\.colorScheme) private var scheme
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        let dark = scheme == .dark
        configuration.label
            .font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
            .foregroundStyle(dark ? Color(Pal.hex(0x161615)) : .white)
            .padding(.horizontal, 22).frame(minHeight: 50).frame(maxWidth: wide ? .infinity : nil)
            .background(LinearGradient(colors: dark ? [Color(Pal.hex(0xF4F2EE)), Color(Pal.hex(0xD9D5CD))] : [Color(Pal.hex(0x4A4946)), Color(Pal.hex(0x1B1B1A))], startPoint: .top, endPoint: .bottom), in: .capsule)
            .shadow(color: .black.opacity(dark || !enabled ? 0 : 0.25), radius: 10, y: 5)
            .opacity(enabled ? (configuration.isPressed ? 0.85 : 1) : 0.4)
    }
}

/// A secondary action: a soft pill with a hairline.
struct SoftPill: ButtonStyle {
    var wide = false
    var selected = false
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.medium)).lineLimit(1)
            .foregroundStyle(selected ? Pal.page : Pal.ink)
            .padding(.horizontal, 16).frame(minHeight: 44).frame(maxWidth: wide ? .infinity : nil)
            .background(selected ? Pal.ink : Pal.soft, in: .capsule)
            .overlay(Capsule().stroke(selected ? Pal.ink : Pal.rule))
            .opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.4)
    }
}

/// A white pill with an icon, for the shortcuts on Home.
struct Chip: View {
    let icon: String
    let text: String
    var body: some View {
        HStack(spacing: 8) { Image(systemName: icon).foregroundStyle(Pal.ink2); Text(text).foregroundStyle(Pal.ink) }
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 16).frame(minHeight: 46)
            .card(23)
    }
}

/// A peach label, e.g. the room a photo belongs to.
struct Tag: View {
    let text: String
    var body: some View {
        Text(text).font(.caption.weight(.medium)).foregroundStyle(Pal.tagInk).lineLimit(1)
            .padding(.horizontal, 10).padding(.vertical, 4).background(Pal.tagBg, in: .capsule)
    }
}

struct SourceTag: View {
    let source: Source
    var ms: Int? = nil
    var body: some View {
        let c = source == .onDevice ? Pal.device : Pal.cloud
        Text(source == .onDevice ? "On this device\(ms.map { String(format: " · %.1f s", Double($0) / 1000) } ?? "")" : "Cloud")
            .font(.caption.bold()).foregroundStyle(c).lineLimit(1)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(source == .onDevice ? Pal.deviceBg : Pal.cloudBg, in: .capsule)
    }
}

struct SectionLabel: View {
    let text: String
    var info: HelpKey? = nil
    var body: some View {
        HStack(spacing: 6) {
            Text(text).font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader)
            if let info { InfoButton(key: info) }
        }
        .foregroundStyle(Pal.ink)
    }
}

/// The summary line under a page's title: counts and totals only.
struct PageSummary: View {
    let text: String
    var body: some View { Text(text).font(.subheadline).foregroundStyle(Pal.ink2).monospacedDigit().frame(maxWidth: .infinity, alignment: .leading) }
}

/// The small label over a group of cards, with its count or total on the right.
struct GroupLabel: View {
    let title: String
    var aside: String? = nil
    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(.subheadline.weight(.semibold))
            Spacer(minLength: 8)
            if let aside { Text(aside).font(.footnote).monospacedDigit().multilineTextAlignment(.trailing) }
        }
        .foregroundStyle(Pal.ink2).padding(.top, 8)
        .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
    }
}

/// What to do next when a page has nothing to show: icon, title, one line, then the actions (primary first).
struct EmptyState<Actions: View>: View {
    let icon: String
    let title: String
    let line: String
    @ViewBuilder var actions: Actions
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: icon).font(.title2).foregroundStyle(Pal.ink2).frame(width: 56, height: 56).background(Pal.soft, in: .circle).accessibilityHidden(true)
            Text(title).font(.headline).multilineTextAlignment(.center)
            Text(line).font(.subheadline).foregroundStyle(Pal.ink2).multilineTextAlignment(.center)
            actions
        }
        .padding(24).frame(maxWidth: .infinity).card(28)
    }
}

/// A labelled text field.
struct Field: View {
    let label: String
    @Binding var text: String
    var placeholder = ""
    var numeric = false
    @FocusState private var focused: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.footnote).foregroundStyle(Pal.ink2)
            TextField(placeholder, text: $text)
                .keyboardType(numeric ? .numberPad : .default)
                .focused($focused)
                .padding(.horizontal, 16).frame(minHeight: 52)
                .background(focused ? Pal.card : Pal.soft, in: .rect(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(focused ? Pal.ink : Pal.rule))
                .accessibilityLabel(label)
        }
    }
}

/// Lays children left to right and wraps, like a paragraph of chips.
struct Flow: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let w = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for s in subviews {
            let z = s.sizeThatFits(.unspecified)
            if x > 0, x + z.width > w { y += row + spacing; x = 0; row = 0 }
            x += z.width + spacing; row = max(row, z.height); widest = max(widest, x - spacing)
        }
        return CGSize(width: proposal.width ?? widest, height: y + row)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for s in subviews {
            let z = s.sizeThatFits(.unspecified)
            if x > bounds.minX, x + z.width > bounds.maxX { y += row + spacing; x = bounds.minX; row = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(z))
            x += z.width + spacing; row = max(row, z.height)
        }
    }
}

/// US dollars as the web and Android show them ("$1,299"), whatever the phone's region.
/// Same as the web: "0 bytes", "251.9 KB", "6.1 MB".
func bytes(_ n: Int) -> String { n < 1024 ? "\(n) bytes" : n < 1024 * 1024 ? String(format: "%.1f KB", Double(n) / 1024) : String(format: "%.1f MB", Double(n) / 1024 / 1024) }
extension Room { var title: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() } }

/// Every sheet the same way (design.md: Sheets): card background, a short inline title, Close always on the right,
/// a drag indicator, and no swipe-to-dismiss while something is being sent.
struct SheetChrome: ViewModifier {
    let title: String
    var close = "Close"
    var busy = false
    let onClose: () -> Void
    func body(content: Content) -> some View {
        content
            .background(Pal.card)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Pal.card, for: .navigationBar)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(close, action: onClose).fontWeight(.semibold).tint(Pal.ink).disabled(busy) } }
            .interactiveDismissDisabled(busy)
            .presentationBackground(Pal.card)
            .presentationDragIndicator(.visible)
    }
}
extension View {
    func sheetChrome(_ title: String, close: String = "Close", busy: Bool = false, onClose: @escaping () -> Void) -> some View {
        modifier(SheetChrome(title: title, close: close, busy: busy, onClose: onClose))
    }
}
