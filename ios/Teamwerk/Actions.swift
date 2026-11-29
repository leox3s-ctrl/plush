import UIKit

/// Antworten aus Mitteilungen und aus der Dynamic Island. Die App kennt keine Zugangsdaten:
/// Sie sammelt die Antworten, die Seite holt sie mit take_actions ab und schickt sie mit ihrer Anmeldung (web/src/native-sync.ts).
/// Die Warteschlange liegt in UserDefaults, damit nichts verloren geht, wenn iOS die App zwischendurch beendet.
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

        // Im Hintergrund etwas Zeit holen, damit die Seite die Antwort abschicken kann.
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        task = app.beginBackgroundTask(withName: "Teamwerk-Antwort") {
            app.endBackgroundTask(task)
            task = .invalid
        }
        AppModel.shared.web.dispatchActions()
        var taken = false
        for _ in 0..<40 {
            if !queue.contains(where: { $0["id"] == id }) { taken = true; break }
            try? await Task.sleep(for: .milliseconds(500))
            // Lädt die Seite gerade erst, kommt das Ereignis vielleicht zu früh: noch einmal anstoßen.
            AppModel.shared.web.dispatchActions()
        }
        if taken {
            // Der Seite Zeit für die Anfrage an den Server lassen.
            try? await Task.sleep(for: .seconds(3))
        } else if app.applicationState != .active {
            await Notifier.shared.postPlain(title: L("Antwort noch nicht gesendet", "Reply not sent yet"), body: L("Öffne Teamwerk, dann geht sie raus.", "Open Plush to send it."))
        }
        if task != .invalid { app.endBackgroundTask(task) }
    }

    func take() -> [[String: String]] {
        let q = queue
        queue = []
        return q
    }
}
