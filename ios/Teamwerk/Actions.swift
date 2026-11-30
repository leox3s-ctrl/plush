import UIKit

/// Answers from notifications and from the Dynamic Island. The app never knows any credentials:
/// it collects the answers, and the page fetches them with take_actions and sends them with its own sign-in (web/src/native-sync.ts).
/// The queue lives in UserDefaults so nothing gets lost if iOS kills the app in between.
@MainActor
final class Actions {
    static let shared = Actions()
    enum Source { case notification, activity }

    private let key = "pendingActions"
    private var queue: [[String: String]] {
        get { UserDefaults.standard.array(forKey: key) as? [[String: String]] ?? [] }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }

    func decide(id: String, decision: String, answer: String?, from: Source) async {
        var entry = ["id": id, "decision": decision]
        if let answer { entry["answer"] = answer }
        var q = queue.filter { $0["id"] != id }
        q.append(entry)
        queue = q
        if from == .activity { LiveActivities.shared.markSending(id: id) }

        // Ask for some background time so the page can send the answer.
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        task = app.beginBackgroundTask(withName: "Plush-Antwort") {
            app.endBackgroundTask(task)
            task = .invalid
        }
        AppModel.shared.web.dispatchActions()
        var taken = false
        for _ in 0..<40 {
            if !queue.contains(where: { $0["id"] == id }) { taken = true; break }
            try? await Task.sleep(for: .milliseconds(500))
            // If the page is still loading, the event may arrive too early: nudge it once more.
            AppModel.shared.web.dispatchActions()
        }
        if taken {
            // Give the page time for its request to the server.
            try? await Task.sleep(for: .seconds(3))
        } else if app.applicationState != .active {
            await Notifier.shared.postPlain(title: L("Antwort noch nicht gesendet", "Reply not sent yet"), body: L("Öffne Plush, dann geht sie raus.", "Open Plush to send it."))
        }
        if task != .invalid { app.endBackgroundTask(task) }
    }

    func take() -> [[String: String]] {
        let q = queue
        queue = []
        return q
    }
}
