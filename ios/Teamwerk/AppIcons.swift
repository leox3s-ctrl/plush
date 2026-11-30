import UIKit

/// Selectable app icons. The images are drawn by scripts/make-icon.swift; the names are also listed in project.yml
/// (ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES). The web app draws the preview in settings itself (settings.tsx).
@MainActor
enum AppIcons {
    /// id → name in the asset catalog (nil = main icon)
    static let all: [(id: String, label: String, asset: String?)] = [
        ("werkstueck", L("Plüsch", "Plush"), nil), // id stays the same so a saved choice still applies
        ("hell", L("Hell", "Light"), "AppIcon-Hell"),
        ("glut", L("Glut", "Ember"), "AppIcon-Glut"),
        ("team", "Team", "AppIcon-Team"),
    ]

    static var current: String {
        let name = UIApplication.shared.alternateIconName
        return all.first { $0.asset == name }?.id ?? "werkstueck"
    }

    static func set(_ id: String) async throws {
        guard let icon = all.first(where: { $0.id == id }) else { throw AppError(L("Dieses Symbol gibt es nicht.", "This icon doesn't exist.")) }
        guard UIApplication.shared.supportsAlternateIcons else { throw AppError(L("Dieses Gerät kann das App-Symbol nicht wechseln.", "This device can't change the app icon.")) }
        guard UIApplication.shared.alternateIconName != icon.asset else { return }
        try await UIApplication.shared.setAlternateIconName(icon.asset)
    }
}
