import SwiftUI

@main
struct AfterlistApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var phase
    init() { Cloud.configure() }
    var body: some Scene {
        WindowGroup {
            ContentView().environment(model)
                .task { await model.loadConfig() }
                .onChange(of: phase) { _, p in if p == .active { model.refreshModel() } }
        }
    }
}
