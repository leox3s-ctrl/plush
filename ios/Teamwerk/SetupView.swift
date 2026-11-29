import SwiftUI

/// Erster Start oder nach „Trennen“: QR-Code am PC scannen, Server-Adresse eingeben oder gespeicherte Server antippen.
struct SetupView: View {
    @EnvironmentObject private var model: AppModel
    @State private var address = ""
    @State private var busy: String?
    @State private var error: String?
    @State private var scan = false
    @FocusState private var focused: Bool

    var body: some View {
        ZStack {
            Color.twBackground.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 0) {
                    TwMark().frame(width: 52, height: 52)
                        .padding(.top, 84)
                        .padding(.bottom, 28)
                    Text(twAppName)
                        .font(.system(size: 32, weight: .semibold))
                        .tracking(-1)
                        .foregroundStyle(Color.twText)
                        .padding(.bottom, 10)
                    Text(L("Verbinde die App mit deinem Teamwerk-Server. Deine Agenten arbeiten dort weiter, die App ist dein Fenster dorthin.", "Connect the app to your Plush server. Your agents keep working there, the app is your window to it."))
                        .font(.system(size: 15, weight: .medium))
                        .tracking(-0.2)
                        .lineSpacing(2)
                        .foregroundStyle(Color.twMuted)
                        .multilineTextAlignment(.center)
                        .padding(.bottom, 32)

                    // Am schnellsten: QR-Code am PC (Einstellungen → Handy verbinden). Bringt Adresse und Anmeldung mit.
                    Button { scan = true } label: {
                        Label(L("QR-Code am PC scannen", "Scan QR code on your computer"), systemImage: "qrcode.viewfinder")
                            .font(.system(size: 16, weight: .semibold))
                            .frame(maxWidth: .infinity)
                            .frame(height: 50)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(TwButtonStyle())
                    .disabled(busy != nil)
                    Text(L("Am PC in Teamwerk: Einstellungen → Handy verbinden", "On your computer in Plush: Settings → Connect phone"))
                        .font(.system(size: 13))
                        .foregroundStyle(Color.twMuted)
                        .padding(.top, 8)
                        .padding(.bottom, 28)

                    HStack(spacing: 12) {
                        Rectangle().fill(Color.twLine).frame(height: 1)
                        Text(L("oder", "or")).font(.system(size: 13)).foregroundStyle(Color.twDim)
                        Rectangle().fill(Color.twLine).frame(height: 1)
                    }
                    .padding(.bottom, 20)

                    VStack(alignment: .leading, spacing: 8) {
                        Text(L("Server-Adresse", "Server address")).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.twMuted)
                        TextField("", text: $address, prompt: Text(L("teamwerk.firma.de", "teamwerk.example.com")).foregroundStyle(Color.twDim.opacity(0.7)))
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .textContentType(.URL)
                            .submitLabel(.go)
                            .focused($focused)
                            .onSubmit { connect(address) }
                            .onChange(of: address) { error = nil; model.pairError = nil }
                            .font(.system(size: 16, weight: .medium))
                            .foregroundStyle(Color.twText)
                            .padding(.horizontal, 14)
                            .frame(height: 48)
                            .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.twCard))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(focused ? Color.white.opacity(0.16) : Color.twLine, lineWidth: 1))
                            .animation(.easeOut(duration: 0.15), value: focused)
                    }
                    .padding(.bottom, 12)

                    if let error = error ?? model.pairError {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(Color.twBad)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.bottom, 12)
                    }

                    Button { connect(address) } label: {
                        Group {
                            if busy == address && busy != nil { ProgressView().tint(Color.twBackground) } else { Text(L("Verbinden", "Connect")) }
                        }
                        .font(.system(size: 16, weight: .medium))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(TwButtonStyle(primary: false))
                    .disabled(address.trimmingCharacters(in: .whitespaces).isEmpty || busy != nil)

                    if !model.servers.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(L("Gespeicherte Server", "Saved servers")).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.twMuted)
                            ForEach(model.servers, id: \.self) { u in
                                HStack(spacing: 12) {
                                    Image(systemName: "server.rack").font(.system(size: 14)).foregroundStyle(Color.twDim)
                                    Text(u.port.map { "\(u.host ?? ""):\($0)" } ?? u.host ?? u.absoluteString)
                                        .font(.system(size: 15, weight: .medium)).foregroundStyle(Color.twText).lineLimit(1)
                                    Spacer()
                                    if busy == u.absoluteString { ProgressView().tint(.white) }
                                    else { Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.twDim) }
                                }
                                .padding(.horizontal, 14)
                                .frame(height: 50)
                                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.twCard))
                                .contentShape(Rectangle())
                                .onTapGesture { connect(u.absoluteString) }
                                .contextMenu {
                                    Button(role: .destructive) { model.forget(u.absoluteString) } label: { Label(L("Entfernen", "Remove"), systemImage: "trash") }
                                }
                            }
                        }
                        .padding(.top, 34)
                    }
                }
                .padding(.horizontal, 24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .preferredColorScheme(.dark)
        .sheet(isPresented: $scan) {
            QRScanSheet { text in
                error = nil
                if let u = URL(string: text) { model.pair(u) }
            }
        }
    }

    private func connect(_ input: String) {
        guard busy == nil, !input.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        busy = input
        error = nil
        focused = false
        Task {
            do { try await model.connect(input) } catch { self.error = error.localizedDescription }
            busy = nil
        }
    }
}

/// Server nicht erreichbar: Hinweis über der Seite, neuer Versuch läuft von selbst.
struct OfflineView: View {
    @EnvironmentObject private var model: AppModel
    let message: String

    var body: some View {
        ZStack {
            Color.twBackground.opacity(0.96).ignoresSafeArea()
            VStack(spacing: 14) {
                AgentFigure(color: "#8d96a3").frame(width: 52, height: 52).opacity(0.85)
                Text(message)
                    .font(.system(size: 16, weight: .medium))
                    .tracking(-0.2)
                    .foregroundStyle(Color.twText)
                    .multilineTextAlignment(.center)
                if let host = model.server?.host {
                    Text(host).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.twMuted)
                }
                HStack(spacing: 10) {
                    Button { model.web.reload() } label: {
                        Text(L("Jetzt versuchen", "Try now")).font(.system(size: 15, weight: .medium)).padding(.horizontal, 16).frame(height: 42)
                    }
                    .buttonStyle(TwButtonStyle())
                    Button { model.disconnect() } label: {
                        Text(L("Server ändern", "Change server")).font(.system(size: 15, weight: .medium)).padding(.horizontal, 16).frame(height: 42)
                    }
                    .buttonStyle(TwButtonStyle(primary: false))
                }
                .padding(.top, 8)
            }
            .padding(32)
        }
        // Kein preferredColorScheme hier: Das würde auch das Farbschema der Seite darunter umstellen.
    }
}
