// Live-Aktivität: Dynamic Island und Sperrbildschirm. Den Stand schickt die Web-App über die App (LiveActivities.swift).
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@main
struct TeamwerkWidgets: WidgetBundle {
    var body: some Widget {
        TeamwerkLiveActivity()
    }
}

typealias TWState = TeamwerkAttributes.ContentState

/// Farbe vorne: wer gerade auf dich wartet, sonst wer arbeitet.
private func leadColor(_ s: TWState) -> Color {
    if let t = s.top { return Color(hex: t.color) }
    if let w = s.working.first { return Color(hex: w.color) }
    return .ember
}

/// Figur vorne: wer gerade auf dich wartet, sonst wer arbeitet, sonst die Koordination.
private struct LeadFigure: View {
    var s: TWState
    var body: some View {
        if let t = s.top { AgentFigure(color: t.color, shape: t.shape) }
        else if let w = s.working.first { AgentFigure(color: w.color, shape: w.shape) }
        else { AgentFigure(color: "#dcdcdc", shape: "star") }
    }
}

/// Tippen öffnet die passende Stelle der App.
private func link(_ s: TWState) -> URL {
    if s.top != nil { return URL(string: "teamwerk://inbox")! }
    if s.working.count == 1, let w = s.working.first { return URL(string: "teamwerk://a/\(w.id)")! }
    return URL(string: "teamwerk://open")!
}

private func summary(_ s: TWState) -> String {
    var parts: [String] = []
    if s.open > 0 { parts.append(s.open == 1 ? "1 Freigabe wartet" : "\(s.open) Freigaben warten") }
    if !s.working.isEmpty { parts.append(s.working.count == 1 ? "1 arbeitet" : "\(s.working.count) arbeiten") }
    return parts.isEmpty ? "Alles erledigt" : parts.joined(separator: " · ")
}

struct TeamwerkLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TeamwerkAttributes.self) { context in
            LockScreenView(workspace: context.attributes.workspace, s: context.state, stale: context.isStale)
                // Deckend wie die App (#080808), sonst scheint das Hintergrundbild farbig durch.
                .activityBackgroundTint(Color.twBackground)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(link(context.state))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    LeadFigure(s: s)
                        .frame(width: 34, height: 34)
                        .padding(.leading, 4)
                        .padding(.top, 2)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if s.open > 0 {
                        CountPill(n: s.open)
                            .padding(.trailing, 4)
                            .padding(.top, 4)
                    } else if !s.online || context.isStale {
                        Image(systemName: "wifi.slash")
                            .foregroundStyle(Color.twMuted)
                            .padding(.trailing, 6)
                            .padding(.top, 6)
                    }
                }
                DynamicIslandExpandedRegion(.center) {
                    Headline(s: s)
                        .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Detail(s: s, stale: context.isStale)
                        .padding(.horizontal, 4)
                        .padding(.bottom, 4)
                }
            } compactLeading: {
                LeadFigure(s: s)
                    .frame(width: 22, height: 22)
                    .padding(.leading, 2)
            } compactTrailing: {
                CompactTrailing(s: s)
            } minimal: {
                ZStack(alignment: .topTrailing) {
                    LeadFigure(s: s).frame(width: 22, height: 22)
                    if s.open > 0 {
                        Circle().fill(Color.glut).frame(width: 8, height: 8).offset(x: 3, y: -2)
                    }
                }
            }
            .widgetURL(link(s))
            .keylineTint(s.open > 0 ? Color.glut : .white)
        }
    }
}

// MARK: - Teile

struct CountPill: View {
    var n: Int
    var body: some View {
        HStack(spacing: 3) {
            Image(systemName: "hand.raised.fill").font(.system(size: 10, weight: .bold))
            Text("\(n)").font(.system(size: 13, weight: .bold, design: .rounded)).monospacedDigit()
        }
        .foregroundStyle(Color.glut)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(Capsule().fill(Color.glut.opacity(0.14)))
        .overlay(Capsule().strokeBorder(Color.glut.opacity(0.45), lineWidth: 1))
    }
}

struct CompactTrailing: View {
    var s: TWState
    var body: some View {
        if s.open > 0 {
            HStack(spacing: 2) {
                Image(systemName: "hand.raised.fill").font(.system(size: 11, weight: .bold))
                Text("\(s.open)").font(.system(size: 14, weight: .bold, design: .rounded)).monospacedDigit()
            }
            .foregroundStyle(Color.glut)
        } else if !s.working.isEmpty {
            HStack(spacing: 3) {
                Image(systemName: "ellipsis").font(.system(size: 11, weight: .heavy))
                if s.working.count > 1 { Text("\(s.working.count)").font(.system(size: 13, weight: .semibold, design: .rounded)) }
            }
            // Weiß = arbeitet (Glut-Regel), Orange bleibt für „wartet auf dich“.
            .foregroundStyle(.white)
        } else {
            Image(systemName: "checkmark").font(.system(size: 12, weight: .bold)).foregroundStyle(Color.twMuted)
        }
    }
}

struct Headline: View {
    var s: TWState
    var body: some View {
        Group {
            if let t = s.top {
                Text("\(Text(t.agent).bold()) \(t.kind)")
            } else if s.sending != nil {
                Text("Antwort wird gesendet …")
            } else if s.working.count == 1, let w = s.working.first {
                Text("\(Text(w.name).bold()) arbeitet")
            } else if !s.working.isEmpty {
                Text("\(s.working.count) Agenten arbeiten")
            } else {
                Text("Alles erledigt")
            }
        }
        .font(.system(size: 14))
        .lineLimit(1)
        .foregroundStyle(.white)
    }
}

/// Unterer Teil: die Freigabe mit Knöpfen, sonst wer woran arbeitet.
struct Detail: View {
    var s: TWState
    var stale: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let t = s.top {
                Text(t.title)
                    .font(.system(size: 13))
                    .foregroundStyle(Color.twMuted)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Decide(top: t)
            } else if let sent = s.sending {
                Label(sent, systemImage: "paperplane.fill")
                    .font(.system(size: 13))
                    .foregroundStyle(Color.twMuted)
                    .lineLimit(2)
            } else {
                ForEach(s.working.prefix(2), id: \.id) { w in
                    WorkerRow(w: w)
                }
            }
            if stale || !s.online {
                (Text(s.online ? "Stand " : "Getrennt · Stand ") + Text(s.updatedAt, style: .time))
                    .font(.system(size: 11))
                    .foregroundStyle(Color.twMuted.opacity(0.8))
            }
        }
    }
}

/// Knopf im Glut-Look wie .btn in der App: dunkle Fläche, heller Rand, Licht an der Unterkante (Orange = Ja, Weiß = Nein).
struct GlutLabel: View {
    var text: String
    var icon: String? = nil
    var tone: Color = .glut
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        HStack(spacing: 6) {
            if let icon { Image(systemName: icon).font(.system(size: 12, weight: .semibold)) }
            Text(text).lineLimit(1)
        }
        .font(.system(size: 14, weight: .medium))
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity)
        .frame(height: 38)
        .background(shape.fill(Color.twCard2))
        .overlay(shape.strokeBorder(Color.twLine, lineWidth: 1))
        .overlay(shape.strokeBorder(RadialGradient(colors: [tone, tone.opacity(0)], center: .bottom, startRadius: 0, endRadius: 90), lineWidth: 1))
    }
}

struct Decide: View {
    var top: TeamwerkAttributes.Top
    var body: some View {
        HStack(spacing: 8) {
            if let verb = top.approve {
                Button(intent: DecideIntent(approvalId: top.id, decision: "approve")) { GlutLabel(text: verb) }
                    .buttonStyle(.plain)
                Button(intent: DecideIntent(approvalId: top.id, decision: "deny")) { GlutLabel(text: "Ablehnen", tone: .white.opacity(0.35)) }
                    .buttonStyle(.plain)
            } else {
                Link(destination: URL(string: "teamwerk://inbox")!) {
                    GlutLabel(text: top.question ? "In der App antworten" : "Erst ansehen", icon: top.question ? "text.bubble" : "eye")
                }
            }
        }
    }
}

struct WorkerRow: View {
    var w: TeamwerkAttributes.Worker
    var body: some View {
        HStack(spacing: 8) {
            AgentFigure(color: w.color, shape: w.shape).frame(width: 18, height: 18)
            Text(w.name).font(.system(size: 13, weight: .semibold)).foregroundStyle(.white)
            Text(w.step).font(.system(size: 13)).foregroundStyle(Color.twMuted).lineLimit(1)
        }
    }
}

struct LockScreenView: View {
    var workspace: String
    var s: TWState
    var stale: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                LeadFigure(s: s).frame(width: 30, height: 30)
                VStack(alignment: .leading, spacing: 1) {
                    Text(workspace).font(.system(size: 15, weight: .medium)).tracking(-0.2).foregroundStyle(.white).lineLimit(1)
                    Text(summary(s)).font(.system(size: 12)).foregroundStyle(Color.twMuted).lineLimit(1)
                }
                Spacer(minLength: 0)
                if s.open > 0 { CountPill(n: s.open) }
            }
            if let t = s.top {
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(Text(t.agent).fontWeight(.semibold)) \(t.kind)").font(.system(size: 14.5)).foregroundStyle(.white).lineLimit(1)
                    Text(t.title).font(.system(size: 13)).foregroundStyle(Color.twMuted).lineLimit(2)
                }
                Decide(top: t)
            } else if let sent = s.sending {
                Label(sent, systemImage: "paperplane.fill").font(.system(size: 13)).foregroundStyle(Color.twMuted).lineLimit(2)
            } else {
                ForEach(s.working.prefix(3), id: \.id) { w in WorkerRow(w: w) }
            }
            if stale || !s.online {
                (Text(s.online ? "Stand " : "Getrennt · Stand ") + Text(s.updatedAt, style: .time))
                    .font(.system(size: 11))
                    .foregroundStyle(Color.twMuted.opacity(0.8))
            }
        }
        .padding(16)
    }
}

// MARK: - Vorschau

#Preview("Insel", as: .dynamicIsland(.expanded), using: TeamwerkAttributes(workspace: "Mandatswerk")) {
    TeamwerkLiveActivity()
} contentStates: {
    TWState(online: true, open: 2, top: .init(id: "a1", agent: "Mara", color: "#7d5cf2", kind: "braucht dein Ja", title: "E-Mail an Kunde Müller senden: Angebot Q1", approve: "Senden", question: false, shape: "washer"), working: [], sending: nil, updatedAt: .now)
    TWState(online: true, open: 0, top: nil, working: [.init(id: "w1", name: "Nora", color: "#1faa78", step: "Durchsucht LinkedIn nach Kandidaten", shape: "block")], sending: nil, updatedAt: .now)
}
