import ActivityKit
import Foundation

/// Startet, aktualisiert und beendet die Live-Aktivität (Dynamic Island, Sperrbildschirm) mit dem Stand aus der Web-App.
/// Ohne Push vom Server aktualisiert sie sich nur, solange die App läuft. Danach zeigt sie den letzten Stand mit Uhrzeit.
@MainActor
final class LiveActivities {
    static let shared = LiveActivities()

    private struct Payload: Decodable {
        var workspace: String
        var online: Bool
        var open: Int
        var top: TeamwerkAttributes.Top?
        var working: [TeamwerkAttributes.Worker]
    }

    private var workspace = ""
    private var last: TeamwerkAttributes.ContentState?

    func update(_ a: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: a),
              let p = try? JSONDecoder().decode(Payload.self, from: data) else { return }
        workspace = p.workspace
        apply(.init(online: p.online, open: p.open, top: p.top, working: p.working, sending: nil, updatedAt: .now))
    }

    /// Gerade in der Dynamic Island entschieden: gleich „Wird gesendet …“ zeigen, nicht erst wenn die Seite antwortet.
    func markSending(id: String) {
        guard var s = last, let t = s.top, t.id == id else { return }
        s.sending = t.title
        s.top = nil
        s.open = max(0, s.open - 1)
        s.updatedAt = .now
        apply(s)
    }

    private func apply(_ state: TeamwerkAttributes.ContentState) {
        last = state
        let all = Activity<TeamwerkAttributes>.activities
        if state.open == 0 && state.working.isEmpty && state.sending == nil {
            endAll()
            return
        }
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(10 * 60))
        if let act = all.first(where: { $0.attributes.workspace == workspace && $0.activityState == .active }) {
            for other in all where other.id != act.id { Task { await other.end(nil, dismissalPolicy: .immediate) } }
            Task { await act.update(content) }
            return
        }
        for other in all { Task { await other.end(nil, dismissalPolicy: .immediate) } }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        do {
            _ = try Activity.request(attributes: TeamwerkAttributes(workspace: workspace), content: content, pushType: nil)
        } catch {
            // Etwa im Hintergrund: Starten geht nur, wenn die App vorne ist. Beim nächsten Stand neuer Versuch.
            print("Live-Aktivität nicht gestartet:", error)
        }
    }

    func endAll() {
        last = nil
        for act in Activity<TeamwerkAttributes>.activities {
            Task { await act.end(nil, dismissalPolicy: .immediate) }
        }
    }
}
