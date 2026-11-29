// Gemeinsam für App und Live-Aktivität (Dynamic Island, Sperrbildschirm).
import ActivityKit
import AppIntents
import SwiftUI

// MARK: - Sprache

/// Deutsch, wenn die erste bevorzugte Sprache des Geräts Deutsch ist, sonst Englisch (wie die Web-Oberfläche).
let twGerman: Bool = (Locale.preferredLanguages.first ?? "de").lowercased().hasPrefix("de")

/// Sichtbarer Text in der Systemsprache: L("Deutsch", "English").
func L(_ de: String, _ en: String) -> String { twGerman ? de : en }

/// Name der App: auf Englisch „Plush“.
let twAppName = L("Teamwerk", "Plush")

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
        /// Aussehen der Plüsch-Figur (web/src/look.ts). Fehlt bei älteren Servern.
        var look: FigureLook?
    }

    struct Worker: Codable, Hashable {
        var id: String
        var name: String
        var color: String
        var step: String
        var shape: String?
        var look: FigureLook?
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

/// Aussehen wie in web/src/look.ts. Fehlende Teile = Standard (ovale Augen, kein Mund, nichts am Kopf, keine Bäckchen).
struct FigureLook: Codable, Hashable {
    var eyes: String?
    var mouth: String?
    var extra: String?
    var cheeks: Bool?
}

/// Die Agentenfigur wie in der App (Bot in web/src/ui.tsx, pluesch.css): Plüschkopf in kräftiger Farbe auf dunkler Kachel
/// mit Schein in der Fellfarbe, Kopf mit Umriss ganz zu sehen, dazu Augen, Bäckchen, Mund und was am Kopf sitzt.
/// Gezeichnet in den Einheiten der 40er-viewBox der Web-Figur, damit beide gleich aussehen. Fell als Verlauf statt SVG-Filter.
/// `shape` bleibt für ältere Stände der Web-App, wird aber nicht mehr gezeichnet.
struct AgentFigure: View {
    var color: String
    var shape: String?
    var look: FigureLook?
    var body: some View {
        GeometryReader { g in
            let w = min(g.size.width, g.size.height)
            let tile = RoundedRectangle(cornerRadius: w * 0.29, style: .continuous)
            Canvas { ctx, size in
                let k = size.width / 40
                func r(_ x: Double, _ y: Double, _ rw: Double, _ rh: Double) -> CGRect { CGRect(x: (x - rw) * k, y: (y - rh) * k, width: rw * 2 * k, height: rh * 2 * k) }
                func pt(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x * k, y: y * k) }
                let ink = Color(hex: "#1d1512"), white = Color(hex: "#f6f2ea")
                // Kachel mit Schein hinter dem Kopf
                ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Color(hex: "#0d0c0b")))
                ctx.fill(Path(ellipseIn: r(20, 15, 26, 21)), with: .radialGradient(Gradient(colors: [Color.mix(color, -0.55).opacity(0.85), Color(hex: "#0d0c0b").opacity(0)]), center: pt(20, 15), startRadius: 0, endRadius: 24 * k))
                // Kopf
                ctx.fill(Path(ellipseIn: r(20, 30.5, 21, 19.5)), with: .radialGradient(Gradient(colors: [.mix(color, 0.5), Color(hex: color), .mix(color, -0.45)]), center: pt(16.8, 14), startRadius: 0, endRadius: 30 * k))
                let l = look ?? FigureLook()
                if l.cheeks == true {
                    for x in [10.6, 29.4] { ctx.fill(Path(ellipseIn: r(x, 27.2, 2.7, 1.7)), with: .color(Color(hex: "#ff8fab").opacity(0.62))) }
                }
                let ey = 22.5
                let lw = max(1, 1.5 * k)
                switch l.eyes ?? "oval" {
                case "button":
                    for x in [15.2, 24.8] { ctx.fill(Path(ellipseIn: r(x, ey, 2.4, 2.4)), with: .color(ink)); ctx.fill(Path(ellipseIn: r(x + 0.85, ey - 0.9, 0.8, 0.8)), with: .color(.white)) }
                case "big":
                    for x in [15.2, 24.8] { ctx.fill(Path(ellipseIn: r(x, ey, 3.3, 3.9)), with: .color(white)); ctx.fill(Path(ellipseIn: r(x, ey + 0.7, 2.3, 2.3)), with: .color(ink)); ctx.fill(Path(ellipseIn: r(x + 0.9, ey - 0.3, 0.9, 0.9)), with: .color(.white)) }
                case "happy", "sleepy":
                    let up = (l.eyes == "happy")
                    var p = Path()
                    for x in [15.2, 24.8] { p.move(to: pt(x - 2.7, up ? ey + 1 : ey - 0.4)); p.addQuadCurve(to: pt(x + 2.7, up ? ey + 1 : ey - 0.4), control: pt(x, up ? ey - 2.4 : ey + 2.4)) }
                    ctx.stroke(p, with: .color(ink), style: StrokeStyle(lineWidth: lw, lineCap: .round))
                default:
                    for x in [15.4, 24.6] { ctx.fill(Path(ellipseIn: r(x, ey, 2.5, 3.7)), with: .color(white)) }
                }
                let mouth = Color(hex: "#2a1913")
                switch l.mouth ?? "none" {
                case "smile":
                    var p = Path(); p.move(to: pt(18.1, 27)); p.addQuadCurve(to: pt(21.9, 27), control: pt(20, 28.9))
                    ctx.stroke(p, with: .color(mouth), style: StrokeStyle(lineWidth: max(0.8, 1.15 * k), lineCap: .round))
                case "cat":
                    var p = Path(); p.move(to: pt(17.3, 26.8)); p.addQuadCurve(to: pt(20, 26.8), control: pt(18.65, 28.4)); p.addQuadCurve(to: pt(22.7, 26.8), control: pt(21.35, 28.4))
                    ctx.stroke(p, with: .color(mouth), style: StrokeStyle(lineWidth: max(0.8, 1.15 * k), lineCap: .round, lineJoin: .round))
                case "o":
                    ctx.fill(Path(ellipseIn: r(20, 27.6, 1.2, 1.5)), with: .color(mouth))
                default: break
                }
                switch l.extra ?? "none" {
                case "glasses":
                    var p = Path()
                    for x in [15.2, 24.8] { p.addEllipse(in: r(x, ey, 4, 4)) }
                    p.move(to: pt(19.2, ey - 0.6)); p.addQuadCurve(to: pt(20.8, ey - 0.6), control: pt(20, ey - 1.4))
                    ctx.stroke(p, with: .color(ink), lineWidth: max(0.8, k))
                case "bow":
                    var p = Path()
                    p.move(to: pt(29, 12.2)); p.addCurve(to: pt(23.7, 12.1), control1: pt(26, 8.6), control2: pt(23.4, 9.6)); p.addCurve(to: pt(29, 12.2), control1: pt(24, 14.7), control2: pt(26.6, 14.8))
                    p.move(to: pt(29, 12.2)); p.addCurve(to: pt(34.3, 12.1), control1: pt(32, 8.6), control2: pt(34.6, 9.6)); p.addCurve(to: pt(29, 12.2), control1: pt(34, 14.7), control2: pt(31.4, 14.8))
                    ctx.fill(p, with: .color(Color(hex: "#ff7aa2")))
                    ctx.fill(Path(ellipseIn: r(29, 12.2, 1.45, 1.45)), with: .color(Color(hex: "#e2557f")))
                case "beanie":
                    var p = Path(); p.move(to: pt(3.6, 15.6)); p.addCurve(to: pt(36.4, 15.6), control1: pt(4.4, 4), control2: pt(35.6, 4)); p.closeSubpath()
                    ctx.fill(p, with: .color(Color(hex: "#f1ebe1")))
                    ctx.fill(Path(roundedRect: CGRect(x: 2.6 * k, y: 13 * k, width: 34.8 * k, height: 4.2 * k), cornerRadius: 2.1 * k), with: .color(Color(hex: "#ddd2c2")))
                    ctx.fill(Path(ellipseIn: r(20, 3.8, 2.8, 2.8)), with: .color(Color(hex: "#fffaf2")))
                case "crown":
                    var p = Path()
                    for (i, q) in [(13.6, 12.6), (14.5, 6), (17.6, 9.4), (20, 4.6), (22.4, 9.4), (25.5, 6), (26.4, 12.6)].enumerated() { if i == 0 { p.move(to: pt(q.0, q.1)) } else { p.addLine(to: pt(q.0, q.1)) } }
                    p.closeSubpath()
                    ctx.fill(p, with: .color(Color(hex: "#f6c64a")))
                case "flower":
                    for a in stride(from: 0.0, to: 360.0, by: 72.0) { let t = (a - 90) * .pi / 180; ctx.fill(Path(ellipseIn: r(29.5 + 2.2 * cos(t), 12 + 2.2 * sin(t), 1.9, 1.9)), with: .color(Color(hex: "#fff6fa"))) }
                    ctx.fill(Path(ellipseIn: r(29.5, 12, 1.35, 1.35)), with: .color(Color(hex: "#f6c64a")))
                case "phones":
                    var p = Path(); p.move(to: pt(5.2, 20)); p.addCurve(to: pt(34.8, 20), control1: pt(5.2, 4.6), control2: pt(34.8, 4.6))
                    ctx.stroke(p, with: .color(Color(hex: "#2a2420")), style: StrokeStyle(lineWidth: 2.4 * k, lineCap: .round))
                    for x in [1.8, 32.6] { ctx.fill(Path(roundedRect: CGRect(x: x * k, y: 17 * k, width: 5.6 * k, height: 9 * k), cornerRadius: 2.4 * k), with: .color(Color(hex: "#2f2925"))) }
                default: break
                }
            }
            .frame(width: w, height: w)
            .clipShape(tile)
            .overlay(tile.strokeBorder(Color.white.opacity(0.07), lineWidth: 1))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .aspectRatio(1, contentMode: .fit)
    }
}
