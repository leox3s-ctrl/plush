import ActivityKit
import Foundation

/// Starts, updates and ends the Live Activity (Dynamic Island, lock screen) with the state from the web app.
/// Without push from the server it only updates while the app is running. After that it shows the last state with a timestamp.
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

    /// Just decided in the Dynamic Island: show "Wird gesendet ..." (sending) right away, not only once the page answers.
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
            // E.g. in the background: starting only works while the app is in front. Try again on the next update.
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
