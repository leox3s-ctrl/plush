import SwiftUI
import VisionKit

/// Scan the QR code on the computer (Settings → connect phone). Only recognizes Plush links (teamwerk://connect?...)
/// and returns the first one. Without a camera (simulator, no permission) it shows a hint pointing to the Camera app.
struct QRScanSheet: View {
    var onCode: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var wrong = false

    var body: some View {
        NavigationStack {
            ZStack {
                Color.twBackground.ignoresSafeArea()
                if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                    QRScanner { text in
                        if AppModel.pairLink(text) != nil { dismiss(); onCode(text) } else { wrong = true }
                    }
                    .ignoresSafeArea(edges: .bottom)
                    VStack {
                        Spacer()
                        Text(wrong ? L("Das ist kein QR-Code von Plush.", "That's not a Plush QR code.") : L("Am PC: Einstellungen → Handy verbinden", "On your computer: Settings → Connect phone"))
                            .font(.system(size: 15, weight: .medium))
                            .foregroundStyle(wrong ? Color.glut : Color.twText)
                            .padding(.horizontal, 16)
                            .frame(height: 44)
                            .background(Capsule().fill(Color.twBackground.opacity(0.85)))
                            .padding(.bottom, 40)
                    }
                } else {
                    VStack(spacing: 12) {
                        Image(systemName: "camera").font(.system(size: 30)).foregroundStyle(Color.twMuted)
                        Text(L("Die Kamera ist hier nicht verfügbar.", "The camera isn't available here."))
                            .font(.system(size: 16, weight: .semibold)).foregroundStyle(Color.twText)
                        Text(L("Öffne die Kamera-App und halte sie auf den QR-Code am PC. Plush öffnet sich dann von selbst. Oder erlaube Plush in den Einstellungen den Zugriff auf die Kamera.", "Open the Camera app and point it at the QR code on your computer. Plush then opens by itself. Or allow Plush to use the camera in Settings."))
                            .font(.system(size: 14)).foregroundStyle(Color.twMuted).multilineTextAlignment(.center)
                    }
                    .padding(32)
                }
            }
            .navigationTitle(L("QR-Code scannen", "Scan QR code"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(L("Abbrechen", "Cancel")) { dismiss() } } }
            .toolbarBackground(Color.twBackground, for: .navigationBar)
        }
        .preferredColorScheme(.dark)
    }
}

private struct QRScanner: UIViewControllerRepresentable {
    var found: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced, recognizesMultipleItems: false, isHighFrameRateTrackingEnabled: false, isHighlightingEnabled: true)
        vc.delegate = context.coordinator
        try? vc.startScanning()
        return vc
    }

    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {}

    static func dismantleUIViewController(_ vc: DataScannerViewController, coordinator: Coordinator) { vc.stopScanning() }

    func makeCoordinator() -> Coordinator { Coordinator(found: found) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let found: (String) -> Void
        private var done = false
        init(found: @escaping (String) -> Void) { self.found = found }

        func dataScanner(_ s: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) { take(items) }
        func dataScanner(_ s: DataScannerViewController, didTapOn item: RecognizedItem) { take([item]) }

        private func take(_ items: [RecognizedItem]) {
            guard !done else { return }
            for case let .barcode(b) in items {
                guard let text = b.payloadStringValue else { continue }
                if AppModel.pairLink(text) != nil { done = true }
                UINotificationFeedbackGenerator().notificationOccurred(done ? .success : .warning)
                found(text)
                return
            }
        }
    }
}
