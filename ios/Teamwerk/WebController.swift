import SwiftUI
import WebKit

/// Die WebView mit der normalen Web-App unter <server>/app. Lebt so lange wie die App, damit Anmeldung und Live-Verbindung bleiben.
///
/// Sicherheit wie in der Mac-App: Befehle der Brücke (window.webkit.messageHandlers.teamwerk) nimmt die App nur vom Hauptframe
/// der eingetragenen Server-Adresse an. Andere Adressen öffnen sich in Safari, nie in der App.
@MainActor
final class WebController: NSObject {
    let view: WKWebView
    private(set) var base: URL?
    private var retry: Task<Void, Never>?

    override init() {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.applicationNameForUserAgent = "TeamwerkiOS/" + (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0")
        cfg.websiteDataStore = .default()
        let ucc = WKUserContentController()
        cfg.userContentController = ucc
        view = WKWebView(frame: .zero, configuration: cfg)
        super.init()
        ucc.addScriptMessageHandler(BridgeHandler(owner: self), contentWorld: .page, name: "teamwerk")
        ucc.addUserScript(WKUserScript(source: Self.chromeScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        ucc.addUserScript(WKUserScript(source: Self.viewportScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        view.navigationDelegate = self
        view.uiDelegate = self
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.scrollView.contentInsetAdjustmentBehavior = .never
        // Wie eine App: die Seite als Ganzes federt nicht nach, rutscht nicht seitlich und lässt sich nicht zoomen.
        // Gescrollt wird in der Web-App selbst (Chat, Seiten), dort bleibt das normale Nachfedern.
        view.scrollView.bounces = false
        view.scrollView.alwaysBounceHorizontal = false
        view.scrollView.showsHorizontalScrollIndicator = false
        view.scrollView.bouncesZoom = false
        // Vom linken Rand wischen öffnet in der Web-App die Seitenleiste (App.tsx), nicht „Zurück“.
        view.allowsBackForwardNavigationGestures = false
        view.allowsLinkPreview = false
        #if DEBUG
        view.isInspectable = true
        #endif
    }

    /// pair: Einmal-Code aus dem QR-Code am PC. Die Seite löst ihn ein und meldet sich damit an (web/src/auth.ts).
    func load(_ server: URL, pair: String? = nil) {
        retry?.cancel()
        base = server
        var c = URLComponents(url: server.appendingPathComponent("app"), resolvingAgainstBaseURL: false)
        if let pair { c?.queryItems = [URLQueryItem(name: "pair", value: pair)] }
        view.load(URLRequest(url: c?.url ?? server.appendingPathComponent("app")))
    }

    func unload() {
        retry?.cancel()
        base = nil
        view.stopLoading()
        view.loadHTMLString("", baseURL: nil)
    }

    func reload() {
        guard let base else { return }
        if view.url.map(isServer) == true { view.reload() } else { load(base) }
    }

    /// Route der Web-App setzen, etwa "inbox" oder "a/<id>".
    func navigate(_ route: String) {
        let ok = route.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) || "/_-".unicodeScalars.contains($0) }
        guard ok else { return }
        view.evaluateJavaScript("location.hash = '#/\(route)'", completionHandler: nil)
    }

    /// Neue Antworten liegen in der Warteschlange: Die Seite holt sie mit take_actions ab und schickt sie mit ihrer Anmeldung.
    func dispatchActions() {
        view.evaluateJavaScript("dispatchEvent(new Event('tw-desk-action'))", completionHandler: nil)
    }

    // MARK: Adressen

    private static func defaultPort(_ scheme: String?) -> Int { scheme == "http" ? 80 : 443 }

    func isServer(_ url: URL) -> Bool {
        guard let base else { return false }
        return url.scheme?.lowercased() == base.scheme && url.host?.lowercased() == base.host?.lowercased()
            && (url.port ?? Self.defaultPort(url.scheme)) == (base.port ?? Self.defaultPort(base.scheme))
    }

    func isServer(_ o: WKSecurityOrigin) -> Bool {
        guard let base else { return false }
        let port = o.port == 0 ? Self.defaultPort(o.protocol) : o.port
        return o.protocol.lowercased() == base.scheme && o.host.lowercased() == base.host?.lowercased()
            && port == (base.port ?? Self.defaultPort(base.scheme))
    }

    private func openOutside(_ url: URL) {
        guard ["http", "https", "mailto", "tel"].contains(url.scheme?.lowercased() ?? "") else { return }
        UIApplication.shared.open(url)
    }

    private func failed(_ error: Error) {
        let e = error as NSError
        // Abgebrochen (neue Navigation) oder von uns umgeleitet: kein Fehler.
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
        AppModel.shared.loadError = e.domain == NSURLErrorDomain && e.code == NSURLErrorNotConnectedToInternet
            ? L("Kein Internet. Neuer Versuch läuft …", "No internet. Retrying …")
            : L("Der Server ist nicht erreichbar. Neuer Versuch läuft …", "Can't reach the server. Retrying …")
        retry?.cancel()
        retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(5))
            guard !Task.isCancelled, let self, let base = self.base else { return }
            self.load(base)
        }
    }

    /// Kein Zoom, auch nicht beim Antippen eines Textfelds (das verschiebt sonst die ganze Seite).
    private static let viewportScript = """
    (function () {
      var m = document.querySelector('meta[name=viewport]');
      if (!m) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
      m.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';
    })();
    """

    /// Meldet die Hintergrundfarbe ganz oben und ganz unten auf der Seite, damit Statusleiste und Home-Leiste passen.
    private static let chromeScript = """
    (function () {
      var h = window.webkit && webkit.messageHandlers && webkit.messageHandlers.teamwerk;
      if (!h) return;
      var last = '';
      function solid(c) { return c && c !== 'transparent' && !/rgba\\([^)]*,\\s*0\\)$/.test(c); }
      function bg(el) {
        for (; el && el !== document.documentElement; el = el.parentElement) {
          var c = getComputedStyle(el).backgroundColor;
          if (solid(c)) return c;
        }
        return getComputedStyle(document.body).backgroundColor;
      }
      function at(y) { return bg(document.elementFromPoint(innerWidth / 2, y)); }
      // Jede Prüfung zwingt die Seite, alle Stile neu zu berechnen. Deshalb nie, solange ein Finger liegt oder eine
      // Animation läuft (Zurückwischen, Seitenwechsel): Das ruckelt sonst genau dann. Gleich danach in Ruhe nachsehen.
      var touching = false, calmAt = 0;
      function busy() { return touching || Date.now() < calmAt || document.documentElement.hasAttribute('data-nav') || !!document.querySelector('.m-top.dragging'); }
      function send() {
        if (document.hidden || !document.body) return;
        if (busy()) return;
        var t = at(1), b = at(innerHeight - 1), k = t + '|' + b;
        if (k === last) return;
        last = k;
        h.postMessage({ cmd: 'chrome', args: { top: t, bottom: b } }).catch(function () {});
      }
      function later(ms) { calmAt = Math.max(calmAt, Date.now() + ms); setTimeout(send, ms + 20); }
      addEventListener('touchstart', function () { touching = true; }, { passive: true });
      addEventListener('touchend', function () { touching = false; later(600); }, { passive: true });
      addEventListener('touchcancel', function () { touching = false; later(600); }, { passive: true });
      addEventListener('hashchange', function () { later(600); });
      setInterval(send, 3000);
      send();
    })();
    """
}

// MARK: - Navigation

extension WebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let scheme = url.scheme?.lowercased() ?? ""
        if ["about", "blob", "data"].contains(scheme) || isServer(url) { return decisionHandler(.allow) }
        // Eingebettete Inhalte (z. B. Vorschauen) dürfen laden, Seitenwechsel nach außen gehen in Safari.
        if let frame = action.targetFrame, !frame.isMainFrame { return decisionHandler(.allow) }
        openOutside(url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.url.map(isServer) == true { AppModel.shared.loadError = nil }
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        Self.hideKeyboardBar(in: webView)
    }

    /// Die Leiste „˄ ˅ ✓“ über der Tastatur gibt es nur im Browser. Dafür bekommt die Inhaltsansicht der WebView
    /// eine Unterklasse ohne inputAccessoryView (bekannter Weg, nutzt nur öffentliche Laufzeit-Funktionen).
    private static func hideKeyboardBar(in webView: WKWebView) {
        guard let content = webView.scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }) else { return }
        let base: AnyClass = type(of: content)
        let name = "TW_" + NSStringFromClass(base)
        if NSStringFromClass(base).hasPrefix("TW_") { return }
        var cls: AnyClass? = NSClassFromString(name)
        if cls == nil, let made = objc_allocateClassPair(base, name, 0) {
            let block: @convention(block) (AnyObject) -> AnyObject? = { _ in nil }
            let imp = imp_implementationWithBlock(block)
            let sel = #selector(getter: UIResponder.inputAccessoryView)
            if let m = class_getInstanceMethod(UIResponder.self, sel) {
                class_addMethod(made, sel, imp, method_getTypeEncoding(m))
            }
            objc_registerClassPair(made)
            cls = made
        }
        if let cls { object_setClass(content, cls) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reload()
    }
}

// MARK: - Fenster, Dialoge, Mikrofon

extension WebController: WKUIDelegate {
    /// target=_blank und window.open: eigene Seiten hier, alles andere in Safari.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if isServer(url) { webView.load(action.request) } else { openOutside(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(isServer(origin) ? .grant : .deny)
    }

    // Ohne diese Methoden tut alert() nichts und confirm() liefert immer „nein“.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a) { completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: L("Abbrechen", "Cancel"), style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: L("Abbrechen", "Cancel"), style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text ?? "") })
        present(a) { completionHandler(nil) }
    }

    private func present(_ alert: UIAlertController, otherwise: () -> Void) {
        var top = view.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        guard let top else { return otherwise() }
        top.present(alert, animated: true)
    }
}

// MARK: - Brücke

/// Eigenes Objekt, damit der WKUserContentController die WebController-Instanz nicht festhält.
private final class BridgeHandler: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: WebController?
    init(owner: WebController) { self.owner = owner }

    @MainActor
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        guard let owner, message.frameInfo.isMainFrame, owner.isServer(message.frameInfo.securityOrigin) else {
            return replyHandler(nil, L("Diese Seite darf die App nicht steuern.", "This page isn't allowed to control the app."))
        }
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else {
            return replyHandler(nil, L("Ungültiger Aufruf.", "Invalid call."))
        }
        let args = body["args"] as? [String: Any] ?? [:]
        Task { @MainActor in
            do { replyHandler(try await Bridge.handle(cmd, args), nil) }
            catch { replyHandler(nil, error.localizedDescription) }
        }
    }
}

// MARK: - SwiftUI

struct WebViewHost: UIViewRepresentable {
    let web: WebController

    func makeUIView(context: Context) -> UIView {
        let box = UIView()
        box.backgroundColor = .clear
        web.view.removeFromSuperview()
        web.view.frame = box.bounds
        web.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(web.view)
        return box
    }

    func updateUIView(_ uiView: UIView, context: Context) {}
}
