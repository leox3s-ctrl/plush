// Gemeinsam für App und Live-Aktivität (Dynamic Island, Sperrbildschirm).
import ActivityKit
import AppIntents
import SwiftUI

struct TeamwerkAttributes: ActivityAttributes {
    /// Älteste offene Freigabe oder Frage.
    struct Top: Codable, Hashable {
        var id: String
        var agent: String
        var color: String
        /// „braucht dein Ja“, „hat eine Frage“ … (KIND in web/src/native-sync.ts)
        var kind: String
        var title: String
        /// Verb für den Ja-Knopf. Fehlt bei Fragen und wenn die Freigabe etwas löscht oder überschreibt: dann erst ansehen.
        var approve: String?
        var question: Bool
    }

    struct Worker: Codable, Hashable {
        var id: String
        var name: String
        var color: String
        var step: String
    }

    struct ContentState: Codable, Hashable {
        var online: Bool
        var open: Int
        var top: Top?
        var working: [Worker]
        /// Gerade in der Dynamic Island entschieden: „Wird gesendet …“, bis die Seite den neuen Stand schickt.
        var sending: String?
        var updatedAt: Date
    }

    var workspace: String
}

/// Ja oder Nein direkt aus der Live-Aktivität. Läuft im Prozess der App (LiveActivityIntent),
/// dort landet die Antwort in derselben Warteschlange wie die Knöpfe der Mitteilungen.
struct DecideIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Freigabe beantworten"
    static let isDiscoverable = false

    @Parameter(title: "Freigabe") var approvalId: String
    @Parameter(title: "Entscheidung") var decision: String

    init() {}
    init(approvalId: String, decision: String) {
        self.approvalId = approvalId
        self.decision = decision
    }

    func perform() async throws -> some IntentResult {
        #if TEAMWERK_APP
        await Actions.shared.decide(id: approvalId, decision: decision == "approve" ? "approve" : "deny", answer: nil, from: .activity)
        #endif
        return .result()
    }
}

// MARK: - Aussehen

extension Color {
    /// "#rrggbb" wie in web/src/styles.css. Unbekanntes wird Glut-Orange.
    init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else {
            self = Color(red: 0xec / 255, green: 0x5b / 255, blue: 0x2c / 255)
            return
        }
        self = Color(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }

    static let ember = Color(hex: "#ec5b2c")
    static let twBackground = Color(hex: "#121110")
    static let twCard = Color(hex: "#1a1918")
    static let twCard2 = Color(hex: "#211f1d")
    static let twMuted = Color(hex: "#a39d95")
}

/// Sechseck aus dem Favicon (40er Raster).
struct NutShape: Shape {
    func path(in r: CGRect) -> Path {
        let s = min(r.width, r.height) / 40
        let o = CGPoint(x: r.midX - 20 * s, y: r.midY - 20 * s)
        let pts: [(CGFloat, CGFloat)] = [(11, 4.5), (29, 4.5), (37.5, 20), (29, 35.5), (11, 35.5), (2.5, 20)]
        var p = Path()
        p.move(to: CGPoint(x: o.x + pts[0].0 * s, y: o.y + pts[0].1 * s))
        for q in pts.dropFirst() { p.addLine(to: CGPoint(x: o.x + q.0 * s, y: o.y + q.1 * s)) }
        p.closeSubpath()
        return p
    }
}

struct EyesShape: Shape {
    func path(in r: CGRect) -> Path {
        let s = min(r.width, r.height) / 40
        let o = CGPoint(x: r.midX - 20 * s, y: r.midY - 20 * s)
        var p = Path()
        for x in [13.5, 22.5] as [CGFloat] {
            p.addRoundedRect(in: CGRect(x: o.x + x * s, y: o.y + 14.5 * s, width: 4 * s, height: 9 * s), cornerSize: CGSize(width: 2 * s, height: 2 * s))
        }
        return p
    }
}

/// Die Agentenfigur in klein: Sechseck in Agentenfarbe mit zwei Augen.
struct HexBot: View {
    var color: Color = .ember
    var body: some View {
        ZStack {
            NutShape().fill(color)
            EyesShape().fill(Color(hex: "#17130f"))
        }
        .aspectRatio(1, contentMode: .fit)
    }
}
