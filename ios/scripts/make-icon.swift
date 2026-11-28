// Zeichnet die iPhone-App-Icons (1024 px, deckend) mit der Agentenfigur aus der App (Bot „nut“ in web/src/ui.tsx):
// Rand, Verlauf, Glanz und Augen. Verlaufsfarben wie in web/src/styles.css (--c-hi, --c-lo, --c-rim-hi, --c-rim-lo),
// also color-mix in oklab mit Weiß bzw. Schwarz.
//
// Aufruf: swift scripts/make-icon.swift            (alle Varianten ins Asset-Katalog)
//         swift scripts/make-icon.swift glut x.png  (eine Variante)
// Varianten: hell, glut, team (das Haupt-Icon rendert desktop/scripts/render-app-icon.py). Die Auswahl in der App steht in Teamwerk/AppIcons.swift.
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let size = 1024
let cs = CGColorSpace(name: CGColorSpace.sRGB)!

// MARK: Farben

struct RGB { var r, g, b: Double }
func hex(_ h: UInt32) -> RGB { RGB(r: Double((h >> 16) & 255) / 255, g: Double((h >> 8) & 255) / 255, b: Double(h & 255) / 255) }
func cg(_ c: RGB, _ a: CGFloat = 1) -> CGColor { CGColor(srgbRed: c.r, green: c.g, blue: c.b, alpha: a) }

private func toLinear(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
private func toGamma(_ v: Double) -> Double { v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055 }
private func oklab(_ c: RGB) -> (Double, Double, Double) {
    let r = toLinear(c.r), g = toLinear(c.g), b = toLinear(c.b)
    let l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    let m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    let s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)
}
private func fromOklab(_ L: Double, _ A: Double, _ B: Double) -> RGB {
    let l = pow(L + 0.3963377774 * A + 0.2158037573 * B, 3)
    let m = pow(L - 0.1055613458 * A - 0.0638541728 * B, 3)
    let s = pow(L - 0.0894841775 * A - 1.2914855480 * B, 3)
    let clamp = { (v: Double) in min(1, max(0, toGamma(v))) }
    return RGB(r: clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
               g: clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
               b: clamp(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s))
}
/// color-mix(in oklab, c, other p%)
func mix(_ c: RGB, _ other: RGB, _ p: Double) -> RGB {
    let a = oklab(c), b = oklab(other), t = p / 100
    return fromOklab(a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t, a.2 + (b.2 - a.2) * t)
}
let white = RGB(r: 1, g: 1, b: 1), black = RGB(r: 0, g: 0, b: 0)
let ember = hex(0xec5b2c), violet = hex(0x7d5cf2), mint = hex(0x1faa78), eye = hex(0x17130f)

func gradient(_ stops: [(CGFloat, CGColor)]) -> CGGradient {
    CGGradient(colorsSpace: cs, colors: stops.map(\.1) as CFArray, locations: stops.map(\.0))!
}

// MARK: Formen (40er Raster wie in ui.tsx)

let nut: [CGPoint] = [(11, 4.5), (29, 4.5), (37.5, 20), (29, 35.5), (11, 35.5), (2.5, 20)].map { CGPoint(x: $0.0, y: $0.1) }
func nutPath() -> CGPath {
    let p = CGMutablePath()
    p.addLines(between: nut)
    p.closeSubpath()
    return p
}
func eyes(_ ctx: CGContext, _ color: CGColor, dy: CGFloat = 0) {
    ctx.setFillColor(color)
    for x in [13.5, 22.5] as [CGFloat] {
        ctx.addPath(CGPath(roundedRect: CGRect(x: x, y: 14.5 + dy, width: 4, height: 9), cornerWidth: 2, cornerHeight: 2, transform: nil))
    }
    ctx.fillPath()
}

/// Plastische Figur bei (x, y) im 100er Raster, Maßstab s (1 = 40 Einheiten breit).
func bot(_ ctx: CGContext, _ c: RGB, x: CGFloat, y: CGFloat, s: CGFloat) {
    let hi = mix(c, white, 34), lo = mix(c, black, 26), rimHi = mix(c, white, 12), rimLo = mix(c, black, 58)
    ctx.saveGState()
    ctx.translateBy(x: x, y: y)
    ctx.scaleBy(x: s, y: s)
    // Schatten
    ctx.setFillColor(cg(black, 0.28))
    ctx.fillEllipse(in: CGRect(x: 7.5, y: 36, width: 25, height: 4.4))
    // Rand: Kontur unter der Fläche (paint-order: stroke), Fläche mit senkrechtem Verlauf
    ctx.addPath(nutPath())
    ctx.setStrokeColor(cg(rimLo))
    ctx.setLineWidth(3.5)
    ctx.setLineJoin(.round)
    ctx.strokePath()
    ctx.saveGState()
    ctx.addPath(nutPath())
    ctx.clip()
    ctx.drawLinearGradient(gradient([(0, cg(rimHi)), (1, cg(rimLo))]), start: CGPoint(x: 0, y: 4.5), end: CGPoint(x: 0, y: 35.5), options: [])
    ctx.restoreGState()
    // Gesicht: translate(20 19.4) scale(.82) translate(-20 -20), Verlauf und Glanz oben links
    ctx.saveGState()
    ctx.concatenate(CGAffineTransform(translationX: 20, y: 19.4).scaledBy(x: 0.82, y: 0.82).translatedBy(x: -20, y: -20))
    ctx.addPath(nutPath())
    ctx.clip()
    ctx.drawLinearGradient(gradient([(0, cg(hi)), (0.55, cg(c)), (1, cg(lo))]), start: CGPoint(x: 7.75, y: 4.5), end: CGPoint(x: 32.25, y: 35.5), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    ctx.translateBy(x: 13, y: 10.08)
    ctx.scaleBy(x: 1, y: 31.0 / 35.0)
    ctx.drawRadialGradient(gradient([(0, cg(white, 0.55)), (1, cg(white, 0))]), startCenter: .zero, startRadius: 0, endCenter: .zero, endRadius: 19.25, options: [])
    ctx.restoreGState()
    // Augen mit Glanzlicht darunter
    eyes(ctx, cg(white, 0.28), dy: 0.7)
    eyes(ctx, cg(eye))
    ctx.restoreGState()
}

/// Flache Figur (für „Glut“).
func flatBot(_ ctx: CGContext, fill: RGB, eye: RGB, x: CGFloat, y: CGFloat, s: CGFloat) {
    ctx.saveGState()
    ctx.translateBy(x: x, y: y)
    ctx.scaleBy(x: s, y: s)
    ctx.addPath(nutPath())
    ctx.setFillColor(cg(fill))
    ctx.fillPath()
    eyes(ctx, cg(eye))
    ctx.restoreGState()
}

func background(_ ctx: CGContext, _ top: UInt32, _ bottom: UInt32) {
    ctx.drawLinearGradient(gradient([(0, cg(hex(top))), (1, cg(hex(bottom)))]), start: .zero, end: CGPoint(x: 0, y: 100), options: [])
}

// MARK: Varianten

let variants: [String: (asset: String, draw: (CGContext) -> Void)] = [
    // Das Haupt-Icon (AppIcon, „Plüsch“) kommt seit 28.11.2026 aus desktop/scripts/render-app-icon.py (Fell braucht einen SVG-Filter).
    "hell": ("AppIcon-Hell", { ctx in background(ctx, 0xfbfaf7, 0xece7df); bot(ctx, ember, x: 15, y: 14, s: 1.75) }),
    "glut": ("AppIcon-Glut", { ctx in background(ctx, 0xf2703f, 0xd9461b); flatBot(ctx, fill: hex(0x1b1714), eye: ember, x: 18, y: 18, s: 1.6) }),
    "team": ("AppIcon-Team", { ctx in
        background(ctx, 0x2a2522, 0x141210)
        bot(ctx, violet, x: 9, y: 15, s: 0.95)
        bot(ctx, mint, x: 53, y: 15, s: 0.95)
        bot(ctx, ember, x: 24, y: 33, s: 1.3)
    }),
]

func render(_ name: String, to path: String) {
    guard let v = variants[name] else { fatalError("Unbekannte Variante: \(name)") }
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    // Koordinaten wie im SVG: y nach unten, 100er Raster.
    ctx.translateBy(x: 0, y: CGFloat(size))
    ctx.scaleBy(x: CGFloat(size) / 100, y: -CGFloat(size) / 100)
    v.draw(ctx)
    let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
    CGImageDestinationFinalize(dest)
    print("geschrieben: \(path)")
}

let args = Array(CommandLine.arguments.dropFirst())
if args.count == 2 {
    render(args[0], to: args[1])
} else {
    // Alle Varianten ins Asset-Katalog, je eine .appiconset mit Contents.json.
    let base = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Teamwerk/Assets.xcassets")
    for (name, v) in variants {
        let dir = base.appendingPathComponent("\(v.asset).appiconset")
        try! FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        render(name, to: dir.appendingPathComponent("icon.png").path)
        let json = #"{ "images" : [ { "filename" : "icon.png", "idiom" : "universal", "platform" : "ios", "size" : "1024x1024" } ], "info" : { "author" : "xcode", "version" : 1 } }"#
        try! json.write(to: dir.appendingPathComponent("Contents.json"), atomically: true, encoding: .utf8)
    }
}
