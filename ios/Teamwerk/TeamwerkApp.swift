import SwiftUI
import UserNotifications

@main
struct TeamwerkApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var model = AppModel.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .onOpenURL { model.open(url: $0) }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // Set early: a notification button can launch the app in the background.
        UNUserNotificationCenter.current().delegate = Notifier.shared
        return true
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        if model.server != nil {
            ZStack {
                // Behind the status bar and home indicator: the colors at the top and bottom of the page.
                VStack(spacing: 0) {
                    model.chrome.top
                    model.chrome.bottom
                }
                .ignoresSafeArea()
                WebViewHost(web: model.web)
                if let err = model.loadError {
                    OfflineView(message: err)
                        .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: 0.2), value: model.loadError)
            .alert(L("Verbinden hat nicht geklappt", "Couldn't connect"), isPresented: Binding(get: { model.pairError != nil }, set: { if !$0 { model.pairError = nil } })) {
                Button("OK", role: .cancel) { model.pairError = nil }
            } message: { Text(model.pairError ?? "") }
        } else {
            SetupView()
        }
    }
}
