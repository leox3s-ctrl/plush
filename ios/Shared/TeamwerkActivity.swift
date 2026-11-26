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
    /// "#rrggbb" wie in web/src/styles.css. Unbekanntes wird Logo-Orange.
    init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else {
            self = Color(red: 0xec / 255, green: 0x5b / 255, blue: 0x2c / 255)
            return
        }
        self = Color(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }

    /// Logo-Orange (Favicon, App-Symbol).
    static let ember = Color(hex: "#ec5b2c")
    /// Glut-Look wie web/src/glut.css: Orange heißt „wartet auf dich“, Weiß heißt „arbeitet“.
    static let glut = Color(hex: "#fc964c")
    static let twBackground = Color(hex: "#080808")
    static let twCard = Color(hex: "#0d0d0d")
    static let twCard2 = Color(hex: "#141414")
    static let twLine = Color.white.opacity(0.1)
    static let twMuted = Color(hex: "#999999")
    static let twDim = Color(hex: "#808080")
    static let twBad = Color(hex: "#ff6b6b")
}

/// Dunkler Knopf mit oranger Lichtkante unten, wie .btn in web/src/glut.css. Beim Drücken wandert das Licht nach oben links.
struct GlutButtonStyle: ButtonStyle {
    var tone: Color = .glut
    var radius: CGFloat = 10
    func makeBody(configuration: Configuration) -> some View {
        GlutButtonBody(configuration: configuration, tone: tone, radius: radius)
    }
}

private struct GlutButtonBody: View {
    let configuration: ButtonStyle.Configuration
    let tone: Color
    let radius: CGFloat
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        configuration.label
            .foregroundStyle(.white)
            .background(shape.fill(Color.twCard2))
            .overlay(shape.strokeBorder(Color.twLine, lineWidth: 1))
            .overlay(
                GeometryReader { g in
                    shape.strokeBorder(
                        RadialGradient(colors: [tone, tone.opacity(0)],
                                       center: configuration.isPressed ? UnitPoint(x: 0.12, y: 0.18) : UnitPoint(x: 0.5, y: 1),
                                       startRadius: 0, endRadius: g.size.width * 0.45),
                        lineWidth: 1)
                }
                .opacity(enabled ? 1 : 0.35)
            )
            .opacity(enabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.timingCurve(0.2, 0.7, 0.3, 1, duration: 0.6), value: configuration.isPressed)
    }
}

/// Punktraster als Hintergrund, wie auf den Glut-Seiten.
struct DotGrid: View {
    var spacing: CGFloat = 22
    var body: some View {
        Canvas { ctx, size in
            var x: CGFloat = spacing / 2
            while x < size.width {
                var y: CGFloat = spacing / 2
                while y < size.height {
                    ctx.fill(Path(ellipseIn: CGRect(x: x - 0.75, y: y - 0.75, width: 1.5, height: 1.5)), with: .color(.white.opacity(0.07)))
                    y += spacing
                }
                x += spacing
            }
        }
        .allowsHitTesting(false)
    }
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
