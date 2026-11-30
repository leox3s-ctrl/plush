import SwiftUI

struct AppError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

/// Server connection and whatever the surrounding UI needs.
/// Only UserDefaults is used for storage: the active server and the list of saved servers. The app never knows credentials;
/// the sign-in lives in the WebView's storage, like in a browser.
@MainActor
final class AppModel: ObservableObject {
    static let shared = AppModel()

    @Published private(set) var server: URL?
    @Published private(set) var servers: [URL]
    /// The page's live connection (set_online). nil = not known yet.
    @Published var online: Bool?
    /// Page doesn't load (server gone, no network).
    @Published var loadError: String?
    @Published var chrome = Chrome()
    /// Error while connecting via QR code (shown in setup or as a notice above the page).
    @Published var pairError: String?

    let web = WebController()

    struct Chrome: Equatable {
        var top = Color.twBackground
        var bottom = Color.twBackground
    }

    private init() {
        let d = UserDefaults.standard
        server = d.string(forKey: "server").flatMap(URL.init(string:))
        servers = (d.stringArray(forKey: "servers") ?? []).compactMap(URL.init(string:))
        if let server { web.load(server) }
    }

    private func save() {
        let d = UserDefaults.standard
        d.set(server?.absoluteString, forKey: "server")
        d.set(servers.map(\.absoluteString), forKey: "servers")
    }

    // MARK: Address check

    /// Like normalize() in desktop/src-tauri/src/lib.rs: https only, unencrypted only for localhost. The result is the origin without a path.
    nonisolated static func normalize(_ input: String) throws -> URL {
        var t = input.trimmingCharacters(in: .whitespacesAndNewlines)
        while t.hasSuffix("/") { t.removeLast() }
        guard !t.isEmpty else { throw AppError(L("Gib die Adresse deines Plush-Servers ein.", "Enter the address of your Plush server.")) }
        let loopbackHosts = ["localhost", "127.0.0.1", "[::1]"]
        if !t.contains("://") {
            let host = t.split(separator: "/").first.map { String($0).split(separator: ":").first.map(String.init) ?? "" } ?? ""
            t = (loopbackHosts.contains(host.lowercased()) ? "http://" : "https://") + t
        }
        guard let c = URLComponents(string: t), let scheme = c.scheme?.lowercased(), let host = c.host, !host.isEmpty else {
            throw AppError(L("Das ist keine gültige Adresse.", "That's not a valid address."))
        }
        let loopback = ["localhost", "127.0.0.1", "::1"].contains(host.lowercased())
        switch scheme {
        case "https": break
        case "http" where loopback: break
        case "http": throw AppError(L("Bitte https:// verwenden. Ohne Verschlüsselung geht nur localhost.", "Please use https://. Without encryption, only localhost works."))
        default: throw AppError(L("Die Adresse muss mit https:// beginnen.", "The address must start with https://."))
        }
        var o = URLComponents()
        o.scheme = scheme
        o.host = host
        o.port = c.port
        guard let url = o.url else { throw AppError(L("Das ist keine gültige Adresse.", "That's not a valid address.")) }
        return url
    }

    /// Is Plush running at this address? Like probe() in the Mac app.
    nonisolated static func probe(_ base: URL) async throws {
        var req = URLRequest(url: base.appendingPathComponent("app"), timeoutInterval: 8)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        let data: Data, resp: URLResponse
        do { (data, resp) = try await URLSession.shared.data(for: req) }
        catch { throw AppError(L("Der Server antwortet nicht. Läuft er, und stimmt die Adresse?", "The server isn't responding. Is it running, and is the address right?")) }
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw AppError(L("Der Server antwortet mit Fehler \(code).", "The server responded with error \(code).")) }
        // Page title "Plush ..." (in English possibly "Plush ..." too).
        let html = String(decoding: data, as: UTF8.self)
        guard html.contains("<title>Plush") || html.contains("<title>Teamwerk") else {
            throw AppError(L("Unter dieser Adresse läuft kein Plush.", "There's no Plush running at this address."))
        }
    }

    // MARK: Connect

    @discardableResult
    func connect(_ input: String, pair: String? = nil) async throws -> URL {
        let base = try Self.normalize(input)
        try await Self.probe(base)
        if base != server { LiveActivities.shared.endAll() }
        server = base
        if !servers.contains(base) { servers.insert(base, at: 0) }
        save()
        loadError = nil
        online = nil
        chrome = Chrome()
        pairError = nil
        web.load(base, pair: pair)
        return base
    }

    /// Back to setup. The sign-in to the server stays in the WebView's storage.
    func disconnect() {
        server = nil
        online = nil
        loadError = nil
        save()
        LiveActivities.shared.endAll()
        Notifier.shared.clearAll()
        web.unload()
    }

    func forget(_ input: String) {
        guard let u = try? Self.normalize(input) else { return }
        servers.removeAll { $0 == u }
        save()
    }

    /// Colors from the page ("rgb(...)"), for the areas behind the status bar and home indicator.
    func setChrome(top: String?, bottom: String?) {
        var c = chrome
        if let t = top.flatMap(Self.cssColor) { c.top = t }
        if let b = bottom.flatMap(Self.cssColor) { c.bottom = b }
        if c != chrome { chrome = c }
    }

    nonisolated static func cssColor(_ s: String) -> Color? {
        let nums = s.split(whereSeparator: { !"0123456789.".contains($0) }).compactMap { Double($0) }
        guard nums.count >= 3 else { return nil }
        return Color(red: nums[0] / 255, green: nums[1] / 255, blue: nums[2] / 255)
    }

    // MARK: Links into the app

    /// teamwerk://<route> opens that route of the web app, e.g. teamwerk://inbox, teamwerk://a/<agent>, teamwerk://settings/desktop.
    /// teamwerk://open just opens the app (Live Activity without a specific target).
    func open(url: URL) {
        guard url.scheme == "teamwerk" else { return }
        if url.host == "connect" { pair(url); return }
        guard server != nil, let host = url.host, host != "open" else { return }
        web.navigate(([host] + url.pathComponents.filter { $0 != "/" }).joined(separator: "/"))
    }

    // MARK: QR code from the computer

    /// Is this a Plush QR code? teamwerk://connect?server=<address>&code=<one-time code>
    nonisolated static func pairLink(_ text: String) -> (server: String, code: String?)? {
        guard let c = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)), c.scheme == "teamwerk", c.host == "connect",
              let server = c.queryItems?.first(where: { $0.name == "server" })?.value, !server.isEmpty else { return nil }
        let code = c.queryItems?.first(where: { $0.name == "code" })?.value
        return (server, code.flatMap { $0.range(of: "^[A-Za-z0-9._-]{16,120}$", options: .regularExpression) != nil ? $0 : nil })
    }

    /// From the Camera app (link) or the scanner in setup: take over the server and sign in with the code.
    func pair(_ url: URL) {
        guard let p = Self.pairLink(url.absoluteString) else { pairError = L("Das ist kein QR-Code von Plush.", "That's not a Plush QR code."); return }
        Task {
            do { try await connect(p.server, pair: p.code) }
            catch { pairError = error.localizedDescription }
        }
    }
}
