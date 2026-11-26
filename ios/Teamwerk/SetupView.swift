import SwiftUI

/// Erster Start oder nach „Trennen“: Server-Adresse eingeben, gespeicherte Server antippen.
struct SetupView: View {
    @EnvironmentObject private var model: AppModel
    @State private var address = ""
    @State private var busy: String?
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        ZStack {
            Color.twBackground.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 18) {
                    HexBot().frame(width: 76, height: 76).padding(.top, 72)
                    Text("Teamwerk").font(.system(size: 32, weight: .bold)).foregroundStyle(.white)
                    Text("Verbinde die App mit deinem Teamwerk-Server. Deine Agenten arbeiten dort weiter, die App ist dein Fenster dorthin.")
                        .font(.system(size: 15))
                        .foregroundStyle(Color.twMuted)
                        .multilineTextAlignment(.center)
                        .padding(.bottom, 10)

                    TextField("", text: $address, prompt: Text("teamwerk.firma.de").foregroundStyle(Color.twMuted.opacity(0.6)))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .submitLabel(.go)
                        .focused($focused)
                        .onSubmit { connect(address) }
                        .onChange(of: address) { error = nil }
                        .font(.system(size: 17, design: .monospaced))
                        .foregroundStyle(.white)
                        .padding(14)
                        .background(RoundedRectangle(cornerRadius: 12).fill(Color.twCard))
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.1)))

                    if let error {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .font(.system(size: 14))
                            .foregroundStyle(Color(hex: "#ff8a6b"))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    Button { connect(address) } label: {
                        Group {
                            if busy == address && busy != nil { ProgressView().tint(.black) } else { Text("Verbinden") }
                        }
                        .font(.system(size: 17, weight: .semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .background(RoundedRectangle(cornerRadius: 12).fill(Color.ember))
                        .foregroundStyle(.black)
                    }
                    .disabled(address.trimmingCharacters(in: .whitespaces).isEmpty || busy != nil)
                    .opacity(address.trimmingCharacters(in: .whitespaces).isEmpty ? 0.5 : 1)

                    if !model.servers.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Gespeicherte Server").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.twMuted)
                            ForEach(model.servers, id: \.self) { u in
                                HStack {
                                    Image(systemName: "server.rack").foregroundStyle(Color.twMuted)
                                    Text(u.port.map { "\(u.host ?? ""):\($0)" } ?? u.host ?? u.absoluteString).font(.system(size: 15, design: .monospaced)).foregroundStyle(.white).lineLimit(1)
                                    Spacer()
                                    if busy == u.absoluteString { ProgressView().tint(.white) }
                                    else { Image(systemName: "chevron.right").foregroundStyle(Color.twMuted) }
                                }
                                .padding(14)
                                .background(RoundedRectangle(cornerRadius: 12).fill(Color.twCard))
                                .contentShape(Rectangle())
                                .onTapGesture { connect(u.absoluteString) }
                                .contextMenu {
                                    Button(role: .destructive) { model.forget(u.absoluteString) } label: { Label("Entfernen", systemImage: "trash") }
                                }
                            }
                        }
                        .padding(.top, 18)
                    }
                }
                .padding(.horizontal, 24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
        }
        .preferredColorScheme(.dark)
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
            Color.twBackground.opacity(0.94).ignoresSafeArea()
            VStack(spacing: 14) {
                HexBot(color: Color(hex: "#64748a")).frame(width: 56, height: 56)
                Text(message)
                    .font(.system(size: 15))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                if let host = model.server?.host {
                    Text(host).font(.system(size: 13, design: .monospaced)).foregroundStyle(Color.twMuted)
                }
                HStack(spacing: 10) {
                    Button("Jetzt versuchen") { model.web.reload() }
                        .buttonStyle(.borderedProminent)
                        .tint(.ember)
                    Button("Server ändern") { model.disconnect() }
                        .buttonStyle(.bordered)
                        .tint(.white)
                }
                .padding(.top, 6)
            }
            .padding(32)
        }
        // Kein preferredColorScheme hier: Das würde auch das Farbschema der Seite darunter umstellen.
    }
}
