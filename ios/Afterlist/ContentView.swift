import SwiftUI
import PhotosUI

enum TabID: Hashable { case home, photos, profile, settings }
/// Pages pushed over a tab: a room's items (or all items when nil), one photo.
enum Route: Hashable { case items(Room?), photo(String) }

@MainActor @Observable
final class Nav {
    var tab: TabID = .home
    var adding = false
    var linking = false
    /// The words a shop search sheet is open for.
    var shopping: ShopWords?
}

/// Four tabs (Home, Photos, Profile, Settings); room items and single photos push over them. Same structure as web and Android.
struct ContentView: View {
    @State private var nav = Nav()
    @State private var listener = Listener()
    var body: some View {
        @Bindable var nav = nav
        TabView(selection: $nav.tab) {
            Tab("Home", systemImage: "house", value: TabID.home) { NavigationStack { HomeView().routes() } }
            Tab("Photos", systemImage: "photo.on.rectangle", value: TabID.photos) { NavigationStack { PhotosView().routes() } }
            Tab("Profile", systemImage: "person", value: TabID.profile) { NavigationStack { ProfileView() } }
            Tab("Settings", systemImage: "slider.horizontal.3", value: TabID.settings) { NavigationStack { SettingsView() } }
        }
        .tint(Pal.ink)
        .environment(nav)
        .environment(listener)
        .sheet(isPresented: $nav.adding) { AddLineSheet() }
        .sheet(item: $nav.shopping) { ShopSheet(words: $0.words) }
        .sheet(isPresented: $nav.linking) { LinkView() }
        .cloudScanAlert()
    }
}

/// Asked per batch, only on an iPhone with no on-device model. Nothing is sent unless the owner taps Scan.
private struct CloudScanAlert: ViewModifier {
    @Environment(AppModel.self) private var model
    func body(content: Content) -> some View {
        let n = model.askingCloud.count
        content.alert(n == 1 ? "Scan this photo in the cloud?" : "Scan these photos in the cloud?",
                      isPresented: Binding(get: { !model.askingCloud.isEmpty }, set: { if !$0 && !model.askingCloud.isEmpty { model.answerCloud(false) } })) {
            Button("Scan \(plural(n, "photo")) in the cloud") { model.answerCloud(true) }
            Button("Not now", role: .cancel) { model.answerCloud(false) }
        } message: {
            Text("This device can’t read photos by itself. If you continue, a smaller copy of \(n == 1 ? "this photo" : "each of these \(n) photos") is sent to Google (Firebase AI Logic, Gemini) to list the items, then the copies are discarded by the app. It’s optional: you can skip this and type or speak items instead.")
        }
    }
}
extension View { func cloudScanAlert() -> some View { modifier(CloudScanAlert()) } }

extension View {
    func routes() -> some View {
        navigationDestination(for: Route.self) { r in
            switch r {
            case .items(let room): ItemsView(room: room)
            case .photo(let id): PhotoDetail(id: id)
            }
        }
    }
    /// Pages pushed over a tab hide the tab bar, as on web and Android.
    func pushed(_ title: String) -> some View {
        background(Pal.page).navigationTitle(title).navigationBarTitleDisplayMode(.inline).toolbar(.hidden, for: .tabBar)
    }
}

/// Opens the photo picker; whatever is picked is read on this iPhone.
struct AddPhotos<L: View>: View {
    @Environment(AppModel.self) private var model
    @State private var picks: [PhotosPickerItem] = []
    @ViewBuilder let label: () -> L
    var body: some View {
        PhotosPicker(selection: $picks, matching: .any(of: [.images, .videos]), photoLibrary: .shared()) { label() }
            .onChange(of: picks) { _, new in
                guard !new.isEmpty else { return }
                Task { await model.add(new); picks = [] }
            }
    }
}

// MARK: - Home

struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(Nav.self) private var nav

    var body: some View {
        let v = model.view
        let rooms = Room.allCases.filter { r in v.contains { $0.room == r } || model.photos.contains { $0.room == r } }
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                hero(v)
                HomeSearch().padding(.horizontal, 20).padding(.top, 20)
                SectionLabel(text: "Add to your list").padding(.horizontal, 20).padding(.top, 28).padding(.bottom, 14)
                Flow(spacing: 10) {
                    AddPhotos { Chip(icon: "camera", text: "Photos & videos") }
                    Button { nav.adding = true } label: { Chip(icon: "pencil", text: "From memory") }
                    NavigationLink(value: Route.items(nil)) { Chip(icon: "list.bullet", text: "All items") }
                    ShareLink(item: model.sharedURL()) { Chip(icon: "square.and.arrow.up", text: "Share list") }
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 20)
                if model.busy { ProgressView().tint(Pal.ink).padding(20) }
                if !model.notice.isEmpty { Text(model.notice).font(.subheadline).foregroundStyle(Pal.ink2).padding(.horizontal, 20).padding(.top, 10) }
                if !rooms.isEmpty {
                    HStack {
                        SectionLabel(text: "Rooms")
                        Spacer()
                        NavigationLink("See all", value: Route.items(nil)).font(.subheadline).foregroundStyle(Pal.ink2)
                    }
                    .padding(.horizontal, 20).padding(.top, 28).padding(.bottom, 14)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 14) {
                            ForEach(rooms, id: \.self) { r in
                                NavigationLink(value: Route.items(r)) { RoomCard(room: r) }.buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal, 20).padding(.vertical, 6)
                    }
                }
                if let last = model.photos.last(where: { $0.status == .done }) {
                    SectionLabel(text: "Last read").padding(.horizontal, 20).padding(.top, 28).padding(.bottom, 14)
                    NavigationLink(value: Route.photo(last.id)) {
                        HStack(spacing: 14) {
                            Thumb(id: last.id, size: 72, radius: 18)
                            VStack(alignment: .leading, spacing: 6) {
                                Text(photoTitle(last)).font(.headline).foregroundStyle(Pal.ink).lineLimit(1)
                                HStack(spacing: 6) { Tag(text: last.room.title); SourceTag(source: last.source ?? .onDevice, ms: last.ms) }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(12).card()
                    }
                    .buttonStyle(.plain).padding(.horizontal, 20)
                }
            }
            .padding(.bottom, 28)
        }
        .background(Pal.page)
        .toolbar(.hidden, for: .navigationBar)
    }

    @ViewBuilder private func hero(_ v: [Item]) -> some View {
        let pr = model.policyResult
        let pending = v.filter { $0.decision == .pending }.count
        let kept = v.filter { $0.decision == .keep }.count
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Afterlist").font(.title3.weight(.semibold))
                Spacer()
                Button { nav.tab = .settings } label: {
                    HStack(spacing: 6) {
                        Circle().fill(model.deviceReady ? Color(Pal.hex(0x7DD3A3)) : .white.opacity(0.7)).frame(width: 8, height: 8)
                        Text(shortModelState).font(.caption.weight(.medium))
                    }
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(.black.opacity(0.24), in: .capsule).overlay(Capsule().stroke(.white.opacity(0.3)))
                }
                .accessibilityLabel("\(model.modelState). Settings")
            }
            HStack(spacing: 6) { Text("Your list unlocks").font(.body.weight(.medium)); InfoButton(key: .unlocks) }.padding(.top, 36)
            Text(usd(pr.unlocks)).font(.system(size: 46, weight: .bold)).tracking(-1).minimumScaleFactor(0.6).lineLimit(1)
            if model.californiaTotalLoss { Text("+ \(usd(pr.advance)) paid without a list").font(.subheadline) }
            Group {
                if pending > 0 { NavigationLink(value: Route.items(nil)) { Banner(badge: Text("\(pending)"), text: "\(plural(pending, "item")) to review") } }
                else if v.isEmpty && model.photos.isEmpty { AddPhotos { Banner(badge: Image(systemName: "camera"), text: "Add photos of your home") } }
                else { NavigationLink(value: Route.items(nil)) { Banner(badge: Image(systemName: "checkmark"), text: "Every item reviewed") } }
            }
            .buttonStyle(.plain).padding(.top, 24)
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(plural(kept, "item")) listed").font(.title2.weight(.semibold))
                    Label(pr.unpriced > 0 ? "\(pr.unpriced) without a price" : kept > 0 ? "All priced" : "Nothing kept yet", systemImage: "tag")
                        .font(.subheadline).foregroundStyle(Pal.ink2)
                }
                .padding(20)
                HStack {
                    VStack(alignment: .leading) {
                        HStack(spacing: 6) { Text("\(Terms.listed) · \(Terms.contentsLimit) \(usd(model.limit))").font(.caption); InfoButton(key: .limit) }.foregroundStyle(Pal.ink2)
                        Text(usd(pr.listed)).font(.headline)
                    }
                    Spacer()
                    ShareLink(item: model.exportURL()) { Label("Export list", systemImage: "square.and.arrow.down") }.buttonStyle(DarkPill())
                }
                .padding(.leading, 20).padding(.trailing, 10).padding(.vertical, 10)
                .background(Pal.soft)
            }
            .foregroundStyle(Pal.ink)
            .clipShape(.rect(cornerRadius: 28))
            .card(28)
            .padding(.top, 16)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 20).padding(.top, 12)
        .background(alignment: .top) {
            // Reaches up behind the status bar (and past it, for the pull-down bounce).
            Warm().clipShape(UnevenRoundedRectangle(bottomLeadingRadius: 36, bottomTrailingRadius: 36))
                .padding(.top, -400).padding(.bottom, 70)
        }
    }

    private var shortModelState: String {
        if model.deviceReady { return "On-device ready" }
        if model.modelState.localizedCaseInsensitiveContains("downloading") { return "Downloading model…" }
        if model.modelState.localizedCaseInsensitiveContains("Apple Intelligence") { return "Apple Intelligence off" }
        return "No on-device model"
    }
}

/// Frosted strip on the warm header: a round badge, a line, a chevron.
private struct Banner<B: View>: View {
    let badge: B
    let text: String
    var body: some View {
        HStack(spacing: 14) {
            badge.font(.headline).foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .background(LinearGradient(colors: [Color(Pal.hex(0xF59A62)), Color(Pal.hex(0xD04A18))], startPoint: .topLeading, endPoint: .bottomTrailing), in: .circle)
            Text(text).font(.body.weight(.medium)).foregroundStyle(Color(Pal.hex(0x1B1B1A)))
            Spacer()
            Image(systemName: "chevron.right").foregroundStyle(Color(Pal.hex(0x55534E))).padding(.trailing, 10)
        }
        .padding(6)
        .background(.white.opacity(0.82), in: .capsule)
        .overlay(Capsule().stroke(.white.opacity(0.6)))
    }
}

/// A tall room card: its best photo, how many items, the room's name.
private struct RoomCard: View {
    @Environment(AppModel.self) private var model
    let room: Room
    var body: some View {
        let ps = model.photos.filter { $0.room == room }
        let n = model.view.filter { $0.room == room && $0.decision != .reject }.count
        let cover = (ps.first { $0.status == .done } ?? ps.first).flatMap { model.image($0.id) }
        ZStack(alignment: .bottomLeading) {
            // The photo fills behind a fixed-size frame, so a wide photo can't push the title off the card.
            if let cover { Color.clear.overlay { Image(uiImage: cover).resizable().scaledToFill() }.clipped() } else { Warm() }
            LinearGradient(stops: [.init(color: .clear, location: 0.45), .init(color: .black.opacity(0.6), location: 1)], startPoint: .top, endPoint: .bottom)
            VStack(alignment: .leading, spacing: 2) {
                Text(room.title).font(.title3.weight(.semibold))
                Text(plural(ps.count, "photo")).font(.footnote).opacity(0.85)
            }
            .foregroundStyle(.white).padding(16)
        }
        .frame(width: 188, height: 240)
        .overlay(alignment: .topLeading) {
            Text(plural(n, "item")).font(.footnote.weight(.medium)).foregroundStyle(Color(Pal.hex(0x1B1B1A)))
                .padding(.horizontal, 12).padding(.vertical, 5).background(.white.opacity(0.88), in: .capsule).padding(14)
        }
        .clipShape(.rect(cornerRadius: 28))
        .shadow(color: .black.opacity(0.12), radius: 12, y: 6)
        .accessibilityElement(children: .combine)
    }
}

struct Thumb: View {
    @Environment(AppModel.self) private var model
    let id: String
    var size: CGFloat = 100
    var radius: CGFloat = 20
    var body: some View {
        Group {
            if let img = model.image(id) { Image(uiImage: img).resizable().scaledToFill() } else { Pal.soft }
        }
        .frame(width: size, height: size).clipShape(.rect(cornerRadius: radius))
        .accessibilityHidden(true)
    }
}

func photoTitle(_ p: Photo) -> String {
    let s = p.found.map(\.kind).joined(separator: ", ")
    let t = s.isEmpty ? photoName(p.name) : s
    return t.prefix(1).uppercased() + t.dropFirst()
}

// MARK: - Photos

struct PhotosView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let done = model.photos.filter { $0.status == .done && $0.source != .inCloud }.count
        let inCloud = model.photos.filter { $0.status == .done && $0.source == .inCloud }.count
        let unasked = model.cloudOffer ? model.unasked : []
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                if model.photos.isEmpty {
                    EmptyState(icon: "photo.on.rectangle", title: "No photos yet", line: "Add photos or videos of each room; they're read on this iPhone.") {
                        AddPhotos { Label("Add photos and videos", systemImage: "camera") }.buttonStyle(DarkPill(wide: true))
                    }
                } else {
                    PageSummary(text: "\(plural(model.photos.count, "photo")) · \(done) read on this iPhone" + (inCloud > 0 ? " · \(inCloud) in the cloud" : ""))
                    if model.busy { ProgressView().tint(Pal.ink) }
                    if !model.notice.isEmpty { Text(model.notice).font(.subheadline).foregroundStyle(Pal.ink2) }
                    // With no on-device model, unread photos can be offered to the cloud again; it asks first.
                    if !unasked.isEmpty {
                        Button { model.askCloud(unasked) } label: {
                            HStack(spacing: 14) {
                                Image(systemName: "cloud").foregroundStyle(Pal.ink2)
                                Text("Scan \(plural(unasked.count, "unread photo")) in the cloud…").font(.body.weight(.medium)).foregroundStyle(Pal.ink)
                                Spacer(minLength: 0)
                                Image(systemName: "chevron.right").foregroundStyle(Pal.ink2)
                            }
                            .padding(16).card(24)
                        }
                        .buttonStyle(.plain)
                    }
                    ForEach(Room.allCases, id: \.self) { r in
                        let ps = model.photos.filter { $0.room == r }
                        if !ps.isEmpty {
                            GroupLabel(title: r.title, aside: plural(ps.count, "photo"))
                            ForEach(ps) { p in
                                NavigationLink(value: Route.photo(p.id)) { PhotoRow(photo: p) }.buttonStyle(.plain)
                            }
                        }
                    }
                }
            }
            .padding(20)
        }
        .background(Pal.page)
        .navigationTitle("Photos")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                AddPhotos { Image(systemName: "plus") }.accessibilityLabel("Add photos and videos")
            }
        }
    }
}

private struct PhotoRow: View {
    let photo: Photo
    var body: some View {
        HStack(spacing: 14) {
            Thumb(id: photo.id)
                .overlay { if photo.status == .scanning { RoundedRectangle(cornerRadius: 20).stroke(Pal.device, lineWidth: 3) } }
                .opacity(photo.status == .waiting ? 0.6 : 1)
            VStack(alignment: .leading, spacing: 6) {
                Tag(text: photo.room.title)
                Text(photoTitle(photo)).font(.headline).foregroundStyle(Pal.ink).lineLimit(1)
                PhotoStatus(photo: photo)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").foregroundStyle(Pal.ink2).padding(.trailing, 8)
        }
        .padding(8).card(26)
    }
}

struct PhotoStatus: View {
    @Environment(AppModel.self) private var model
    let photo: Photo
    var body: some View {
        switch photo.status {
        case .done: SourceTag(source: photo.source ?? .onDevice, ms: photo.ms)
        case .scanning: Text("Reading…").font(.footnote.bold())
        case .waiting: Text(model.deviceReady || model.hasCloudYes(photo.id) ? "Waiting" : model.cloudOffer ? "Not read: no on-device model" : "Needs on-device model").font(.footnote).foregroundStyle(Pal.ink2)
        case .failed: Text("Not read: \(photo.error ?? "")").font(.footnote).foregroundStyle(Pal.failed).lineLimit(2)
        }
    }
}

struct PhotoDetail: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let id: String
    var body: some View {
        ScrollView {
            if let p = model.photos.first(where: { $0.id == id }) {
                VStack(alignment: .leading, spacing: 14) {
                    if let img = model.image(p.id) {
                        Image(uiImage: img).resizable().scaledToFit().clipShape(.rect(cornerRadius: 24)).accessibilityHidden(true)
                    }
                    VStack(alignment: .leading, spacing: 14) {
                        HStack(spacing: 8) { Tag(text: p.room.title); PhotoStatus(photo: p) }
                        Text(photoTitle(p)).font(.title2.weight(.semibold)).lineLimit(2)
                        Text(photoName(p.name)).font(.footnote).foregroundStyle(Pal.ink2).lineLimit(1)
                        if !p.found.isEmpty {
                            GroupLabel(title: "Found in this photo", aside: plural(p.found.reduce(0) { $0 + $1.count }, "item"))
                            Flow {
                                ForEach(p.found, id: \.kind) { f in
                                    Text(cap(f.count > 1 ? "\(f.kind) ×\(f.count)" : f.kind)).font(.subheadline)
                                        .padding(.horizontal, 12).padding(.vertical, 6).overlay(Capsule().stroke(Pal.rule))
                                }
                            }
                        }
                        HStack(spacing: 12) {
                            Menu {
                                ForEach(Room.allCases, id: \.self) { r in Button(r.title) { model.setRoom(p.id, r) } }
                            } label: { Label("Room: \(p.room.title)", systemImage: "chevron.up.chevron.down") }
                            .buttonStyle(SoftPill(wide: true))
                            NavigationLink(value: Route.items(p.room)) {
                                Image(systemName: "list.bullet").font(.title3).foregroundStyle(Pal.ink).frame(width: 48, height: 48).card(24)
                            }
                            .accessibilityLabel("Items in this room")
                        }
                        if p.status != .scanning {
                            Button { model.removePhoto(p.id); dismiss() } label: { Label("Remove photo", systemImage: "trash").font(.body.weight(.semibold)).foregroundStyle(Pal.failed) }
                                .frame(minHeight: 44)
                        }
                    }
                    .padding(.horizontal, 10).padding(.bottom, 10)
                }
                .padding(10).card(32).padding(20)
            }
        }
        .pushed("Photo")
    }
}
