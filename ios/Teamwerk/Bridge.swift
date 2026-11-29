import UIKit
import UserNotifications

/// Befehle der Web-App (web/src/desktop.ts). Dieselben Namen wie in der Mac-App, damit web/src/native-sync.ts für beide gilt.
@MainActor
enum Bridge {
    static func handle(_ cmd: String, _ a: [String: Any]) async throws -> Any? {
        let m = AppModel.shared
        switch cmd {
        case "set_badge":
            try? await UNUserNotificationCenter.current().setBadgeCount(a["count"] as? Int ?? 0)
            Task { await Notifier.shared.ensureAuthorized() }
            return nil
        case "notify":
            await Notifier.shared.post(a)
            return nil
        case "notify_clear":
            Notifier.shared.clear(a["ids"] as? [String] ?? [])
            return nil
        case "take_actions":
            return Actions.shared.take()
        case "set_online":
            m.online = a["online"] as? Bool
            return nil
        case "activity":
            LiveActivities.shared.update(a)
            return nil
        case "chrome":
            m.setChrome(top: a["top"] as? String, bottom: a["bottom"] as? String)
            return nil
        case "haptic":
            // Kurzes Antippen, z. B. wenn eine Nachricht weit genug zum Antworten gewischt ist (web/src/chat.tsx).
            let g = UIImpactFeedbackGenerator(style: (a["style"] as? String) == "light" ? .light : .medium)
            g.impactOccurred()
            return nil
        case "open_main":
            if let r = a["route"] as? String { m.web.navigate(r) }
            return nil

        // Einstellungen → iPhone-App (web/src/settings.tsx, DesktopSection)
        case "get_status":
            return [
                "server": m.server?.absoluteString as Any? ?? NSNull(),
                "servers": m.servers.map(\.absoluteString),
                "online": m.online as Any? ?? NSNull(),
                "icon": AppIcons.current,
                "icons": AppIcons.all.map { ["id": $0.id, "label": $0.label] },
            ] as [String: Any]
        case "set_icon":
            try await AppIcons.set(a["id"] as? String ?? "")
            return nil
        case "connect_server":
            let u = try await m.connect(a["url"] as? String ?? "")
            return ["url": u.absoluteString]
        case "forget_server":
            m.forget(a["url"] as? String ?? "")
            return nil
        case "disconnect":
            m.disconnect()
            return nil

        default:
            throw AppError(L("Das kann die iPhone-App nicht: \(cmd)", "The iPhone app can't do that: \(cmd)"))
        }
    }
}
