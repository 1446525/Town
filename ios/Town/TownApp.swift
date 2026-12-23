import SwiftUI

@main
struct TownApp: App {
    @StateObject private var controller = GameController()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(controller)
                .preferredColorScheme(.dark)
        }
    }
}

struct ContentView: View {
    @EnvironmentObject private var controller: GameController

    var body: some View {
        ZStack {
            GameView(controller: controller)
                .ignoresSafeArea()
            HUDView(controller: controller)
        }
        .background(Color(.sRGB, red: 0.79, green: 0.89, blue: 0.96, opacity: 1).ignoresSafeArea())
    }
}
