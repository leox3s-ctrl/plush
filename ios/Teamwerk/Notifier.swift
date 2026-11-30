import UIKit
import UserNotifications

/// Notifications with buttons like in the Mac app (desktop/src-tauri/src/mac_notify.rs):
/// approvals with their verb and "Ablehnen" (reject), questions with suggested answers and a reply field.
/// If an approval deletes or overwrites something, the page sends no verb: then there is only "Ablehnen".
/// Yes and reply require an unlocked iPhone.
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Notifier()

    private let center = UNUserNotificationCenter.current()
    /// One category per open request, because the buttons are labeled differently for each request.
    private var categories: [String: UNNotificationCategory] = [:]
    private var asked = false

    /// Ask once per launch as soon as the page is signed in (first set_badge), not only at the first notification:
    /// otherwise that notification would get lost if the prompt comes up while the app is in the background.
    @MainActor
    func ensureAuthorized() async {
        guard !asked else { return }
        asked = true
        _ = try? await center.requestAuthorization(options: [.alert, .badge, .sound])
    }

    @MainActor
    func post(_ a: [String: Any]) async {
        await ensureAuthorized()
        let content = UNMutableNotificationContent()
        content.title = a["title"] as? String ?? twAppName
        content.body = a["body"] as? String ?? ""
        content.sound = .default
        content.threadIdentifier = "teamwerk"
        let approval = a["id"] as? String
        let id = approval ?? UUID().uuidString
        if let approval {
            content.userInfo = ["approval": approval]
            if let b = a["buttons"] as? [String: Any] {
                let cat = category(for: approval, buttons: b)
                categories[cat.identifier] = cat
                center.setNotificationCategories(Set(categories.values))
                // The notification only shows its buttons once iOS knows the category.
                _ = await center.notificationCategories()
                content.categoryIdentifier = cat.identifier
            }
        }
        try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    @MainActor
    func postPlain(title: String, body: String) async {
        await post(["title": title, "body": body])
    }

    private func category(for id: String, buttons b: [String: Any]) -> UNNotificationCategory {
        var actions: [UNNotificationAction] = []
        if let verb = b["approve"] as? String, !verb.isEmpty {
            actions.append(UNNotificationAction(identifier: "approve", title: verb, options: [.authenticationRequired]))
        }
        for o in ((b["options"] as? [String]) ?? []).prefix(3) {
            actions.append(UNNotificationAction(identifier: "opt:" + o, title: o, options: [.authenticationRequired]))
        }
        if b["reply"] as? Bool == true {
            actions.append(UNTextInputNotificationAction(identifier: "reply", title: L("Antworten", "Reply"), options: [.authenticationRequired], textInputButtonTitle: L("Senden", "Send"), textInputPlaceholder: L("Deine Antwort", "Your reply")))
        }
        if b["deny"] as? Bool == true {
            actions.append(UNNotificationAction(identifier: "deny", title: L("Ablehnen", "Deny"), options: [.destructive]))
        }
        return UNNotificationCategory(identifier: "tw." + id, actions: actions, intentIdentifiers: [], options: [])
    }

    /// Handled elsewhere: remove the notification.
    func clear(_ ids: [String]) {
        guard !ids.isEmpty else { return }
        center.removeDeliveredNotifications(withIdentifiers: ids)
        center.removePendingNotificationRequests(withIdentifiers: ids)
        for id in ids { categories.removeValue(forKey: "tw." + id) }
        center.setNotificationCategories(Set(categories.values))
    }

    func clearAll() {
        center.removeAllDeliveredNotifications()
        categories = [:]
        center.setNotificationCategories([])
        center.setBadgeCount(0)
    }

    // MARK: UNUserNotificationCenterDelegate

    /// Show a banner even when the app is open, like on the Mac.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let approval = response.notification.request.content.userInfo["approval"] as? String
        let action = response.actionIdentifier
        var picked: (String, String?)?
        switch action {
        case "approve": picked = ("approve", nil)
        case "deny": picked = ("deny", nil)
        case "reply":
            let text = (response as? UNTextInputNotificationResponse)?.userText.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !text.isEmpty { picked = ("approve", text) }
        case let a where a.hasPrefix("opt:"):
            picked = ("approve", String(a.dropFirst(4)))
        default: break
        }
        Task { @MainActor in
            if let approval, let (decision, answer) = picked {
                await Actions.shared.decide(id: approval, decision: decision, answer: answer, from: .notification)
            } else if action == UNNotificationDefaultActionIdentifier, approval != nil {
                AppModel.shared.web.navigate("inbox")
            }
            completionHandler()
        }
    }
}
