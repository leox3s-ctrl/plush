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
        /// Form der Agentenfigur wie in der App: star (Koordination), nut, washer, block. Fehlt bei älteren Servern.
        var shape: String?
    }

    struct Worker: Codable, Hashable {
        var id: String
        var name: String
        var color: String
        var step: String
        var shape: String?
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

    /// Fell der Koordination (pluesch.css, face-ember).
    static let ember = Color(hex: "#e2733f")
    /// g2-Look wie web/src/g2.css: eine Akzentfarbe für „wartet auf dich“ und den Hauptknopf, Weiß heißt „arbeitet“.
    static let glut = Color(hex: "#e6a26c")
    static let twAccentInk = Color(hex: "#1b120a")
    static let twBackground = Color(hex: "#0f0f10")
    static let twCard = Color(hex: "#18181a")
    static let twCard2 = Color(hex: "#212124")
    static let twLine = Color.white.opacity(0.08)
    static let twText = Color(hex: "#ececed")
    static let twMuted = Color(hex: "#9b9ba1")
    static let twDim = Color(hex: "#7a7a80")
    static let twBad = Color(hex: "#de7b70")
}

/// Knopf wie .g2-btn in der App: flach, ohne Lichtkante. Hauptknopf hell gefüllt, sonst dunkle Fläche mit feinem Rand.
struct TwButtonStyle: ButtonStyle {
    var primary = true
    var radius: CGFloat = 12
    func makeBody(configuration: Configuration) -> some View {
        TwButtonBody(configuration: configuration, primary: primary, radius: radius)
    }
}

private struct TwButtonBody: View {
    let configuration: ButtonStyle.Configuration
    let primary: Bool
    let radius: CGFloat
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        configuration.label
            .foregroundStyle(primary ? Color.twBackground : Color.twText)
            .background(shape.fill(primary ? Color.twText : Color.twCard2))
            .overlay(shape.strokeBorder(primary ? Color.clear : Color.twLine, lineWidth: 1))
            .opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.4)
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

/// Zeichen von Teamwerk wie .g2-mark: helles Quadrat mit rundem Loch und einem Punkt in der Akzentfarbe.
struct TwMark: View {
    var body: some View {
        GeometryReader { g in
            let w = min(g.size.width, g.size.height)
            ZStack {
                RoundedRectangle(cornerRadius: w * 0.32, style: .continuous).fill(Color.twText)
                Circle().fill(Color.twBackground).padding(w * 0.27)
                Circle().fill(Color.glut).frame(width: w * 0.23, height: w * 0.23).position(x: w * 0.71, y: w * 0.29)
            }
            .frame(width: w, height: w)
        }
        .aspectRatio(1, contentMode: .fit)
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

/// Formen der Agentenfiguren aus web/src/ui.tsx (40er Raster): Unterlegscheibe, Block, Stern der Koordination.
struct WasherShape: Shape {
    func path(in r: CGRect) -> Path {
        let s = min(r.width, r.height) / 40
        return Path(ellipseIn: CGRect(x: r.midX - 16.5 * s, y: r.midY - 16.5 * s, width: 33 * s, height: 33 * s))
    }
}

struct PolyShape: Shape {
    let pts: [(CGFloat, CGFloat)]
    func path(in r: CGRect) -> Path {
        let s = min(r.width, r.height) / 40
        let o = CGPoint(x: r.midX - 20 * s, y: r.midY - 20 * s)
        var p = Path()
        p.move(to: CGPoint(x: o.x + pts[0].0 * s, y: o.y + pts[0].1 * s))
        for q in pts.dropFirst() { p.addLine(to: CGPoint(x: o.x + q.0 * s, y: o.y + q.1 * s)) }
        p.closeSubpath()
        return p
    }
    static let block = PolyShape(pts: [(11, 3.5), (29, 3.5), (36.5, 11), (36.5, 29), (29, 36.5), (11, 36.5), (3.5, 29), (3.5, 11)])
    static let star = PolyShape(pts: [(20, 1.4), (25.4, 6.9), (33.2, 6.8), (33.1, 14.6), (38.6, 20), (33.1, 25.4), (33.2, 33.2), (25.4, 33.1), (20, 38.6), (14.6, 33.1), (6.8, 33.2), (6.9, 25.4), (1.4, 20), (6.9, 14.6), (6.8, 6.8), (14.6, 6.9)])
}

extension Color {
    /// Wie color-mix in styles.css: Anteil Weiß (positiv) oder Schwarz (negativ) beimischen.
    static func mix(_ hex: String, _ amount: Double) -> Color {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        let v = UInt32(s, radix: 16) ?? 0xec5b2c
        let rgb = [Double((v >> 16) & 255), Double((v >> 8) & 255), Double(v & 255)].map { $0 / 255 }
        let t = amount >= 0 ? 1.0 : 0.0, a = abs(amount)
        let m = rgb.map { $0 + (t - $0) * a }
        return Color(red: m[0], green: m[1], blue: m[2])
    }
}

/// Die Agentenfigur wie in der App (Bot in web/src/ui.tsx, pluesch.css): Fell in kräftiger Farbe auf dunkler Kachel,
/// unten angeschnitten, zwei weiße Augen, kein Mund. `shape` bleibt für ältere Stände der Web-App, wird aber nicht mehr gezeichnet.
struct AgentFigure: View {
    var color: String
    var shape: String?
    var body: some View {
        GeometryReader { g in
            let w = min(g.size.width, g.size.height)
            let tile = RoundedRectangle(cornerRadius: w * 0.29, style: .continuous)
            ZStack(alignment: .topLeading) {
                tile.fill(Color(hex: "#0d0c0b"))
                Ellipse()
                    .fill(RadialGradient(colors: [.mix(color, 0.5), Color(hex: color), .mix(color, -0.45)], center: UnitPoint(x: 0.42, y: 0.28), startRadius: 0, endRadius: w * 0.75))
                    .frame(width: w * 0.84, height: w * 1.18)
                    .offset(x: w * 0.08, y: w * 0.22)
                Ellipse().fill(Color(hex: "#f6f2ea")).frame(width: w * 0.14, height: w * 0.2).offset(x: w * 0.33, y: w * 0.42)
                Ellipse().fill(Color(hex: "#f6f2ea")).frame(width: w * 0.14, height: w * 0.2).offset(x: w * 0.55, y: w * 0.42)
            }
            .frame(width: w, height: w)
            .clipShape(tile)
            .overlay(tile.strokeBorder(Color.white.opacity(0.07), lineWidth: 1))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .aspectRatio(1, contentMode: .fit)
    }
}
