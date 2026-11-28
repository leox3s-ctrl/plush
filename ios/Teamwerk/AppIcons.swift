import UIKit

/// Wählbare App-Symbole. Bilder zeichnet scripts/make-icon.swift, die Namen stehen auch in project.yml
/// (ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES). Die Vorschau in den Einstellungen zeichnet die Web-App selbst (settings.tsx).
@MainActor
enum AppIcons {
    /// id → Name im Asset-Katalog (nil = Haupt-Icon)
    static let all: [(id: String, label: String, asset: String?)] = [
        ("werkstueck", "Plüsch", nil), // id bleibt, damit gespeicherte Auswahl gilt
        ("hell", "Hell", "AppIcon-Hell"),
        ("glut", "Glut", "AppIcon-Glut"),
        ("team", "Team", "AppIcon-Team"),
    ]

    static var current: String {
        let name = UIApplication.shared.alternateIconName
        return all.first { $0.asset == name }?.id ?? "werkstueck"
    }

    static func set(_ id: String) async throws {
        guard let icon = all.first(where: { $0.id == id }) else { throw AppError("Dieses Symbol gibt es nicht.") }
        guard UIApplication.shared.supportsAlternateIcons else { throw AppError("Dieses Gerät kann das App-Symbol nicht wechseln.") }
        guard UIApplication.shared.alternateIconName != icon.asset else { return }
        try await UIApplication.shared.setAlternateIconName(icon.asset)
    }
}
