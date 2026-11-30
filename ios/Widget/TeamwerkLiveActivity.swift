// Live Activity: Dynamic Island and lock screen. The web app sends the state through the app (LiveActivities.swift).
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

/// Leading color: whoever is waiting for you, otherwise whoever is working.
private func leadColor(_ s: TWState) -> Color {
    if let t = s.top { return Color(hex: t.color) }
    if let w = s.working.first { return Color(hex: w.color) }
    return .ember
}

/// Leading figure: whoever is waiting for you, otherwise whoever is working, otherwise the coordinator.
private struct LeadFigure: View {
    var s: TWState
    var body: some View {
        if let t = s.top { AgentFigure(color: t.color, shape: t.shape, look: t.look) }
        else if let w = s.working.first { AgentFigure(color: w.color, shape: w.shape, look: w.look) }
        else { AgentFigure(color: "#e2733f") }
    }
}

/// Tapping opens the matching place in the app.
private func link(_ s: TWState) -> URL {
    if s.top != nil { return URL(string: "teamwerk://inbox")! }
    if s.working.count == 1, let w = s.working.first { return URL(string: "teamwerk://a/\(w.id)")! }
    return URL(string: "teamwerk://open")!
}

private func summary(_ s: TWState) -> String {
    var parts: [String] = []
    if s.open > 0 { parts.append(s.open == 1 ? L("1 Freigabe wartet", "1 approval waiting") : L("\(s.open) Freigaben warten", "\(s.open) approvals waiting")) }
    if !s.working.isEmpty { parts.append(s.working.count == 1 ? L("1 arbeitet", "1 working") : L("\(s.working.count) arbeiten", "\(s.working.count) working")) }
    return parts.isEmpty ? L("Alles erledigt", "All done") : parts.joined(separator: " · ")
}

struct TeamwerkLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TeamwerkAttributes.self) { context in
            LockScreenView(workspace: context.attributes.workspace, s: context.state, stale: context.isStale)
                // Opaque like the app (#0f0f10), otherwise the wallpaper shows through in color.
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

// MARK: - Parts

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
            // White = working; the accent color is kept for "waiting for you" (as in the app).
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
                Text(L("Antwort wird gesendet …", "Sending reply …"))
            } else if s.working.count == 1, let w = s.working.first {
                twGerman ? Text("\(Text(w.name).bold()) arbeitet") : Text("\(Text(w.name).bold()) is working")
            } else if !s.working.isEmpty {
                Text(L("\(s.working.count) Agenten arbeiten", "\(s.working.count) agents working"))
            } else {
                Text(L("Alles erledigt", "All done"))
            }
        }
        .font(.system(size: 14))
        .lineLimit(1)
        .foregroundStyle(.white)
    }
}

/// Bottom part: the approval with buttons, otherwise who is working on what.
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
                (Text(s.online ? L("Stand ", "As of ") : L("Getrennt · Stand ", "Offline · as of ")) + Text(s.updatedAt, style: .time))
                    .font(.system(size: 11))
                    .foregroundStyle(Color.twMuted.opacity(0.8))
            }
        }
    }
}

/// Button like in the app's approval card (g2): yes in the accent color, no as a dark surface with a thin border.
struct DecideLabel: View {
    var text: String
    var icon: String? = nil
    var primary = true
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 11, style: .continuous)
        HStack(spacing: 6) {
            if let icon { Image(systemName: icon).font(.system(size: 12, weight: .semibold)) }
            Text(text).lineLimit(1)
        }
        .font(.system(size: 14, weight: primary ? .semibold : .medium))
        .foregroundStyle(primary ? Color.twAccentInk : Color.twText)
        .frame(maxWidth: .infinity)
        .frame(height: 38)
        .background(shape.fill(primary ? Color.glut : Color.twCard2))
        .overlay(shape.strokeBorder(primary ? Color.clear : Color.twLine, lineWidth: 1))
    }
}

struct Decide: View {
    var top: TeamwerkAttributes.Top
    var body: some View {
        HStack(spacing: 8) {
            if let verb = top.approve {
                Button(intent: DecideIntent(approvalId: top.id, decision: "deny")) { DecideLabel(text: L("Ablehnen", "Deny"), primary: false) }
                    .buttonStyle(.plain)
                Button(intent: DecideIntent(approvalId: top.id, decision: "approve")) { DecideLabel(text: verb) }
                    .buttonStyle(.plain)
            } else {
                Link(destination: URL(string: "teamwerk://inbox")!) {
                    DecideLabel(text: top.question ? L("In der App antworten", "Answer in the app") : L("Erst ansehen", "Review first"), icon: top.question ? "text.bubble" : "eye", primary: false)
                }
            }
        }
    }
}

struct WorkerRow: View {
    var w: TeamwerkAttributes.Worker
    var body: some View {
        HStack(spacing: 8) {
            AgentFigure(color: w.color, shape: w.shape, look: w.look).frame(width: 18, height: 18)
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
                (Text(s.online ? L("Stand ", "As of ") : L("Getrennt · Stand ", "Offline · as of ")) + Text(s.updatedAt, style: .time))
                    .font(.system(size: 11))
                    .foregroundStyle(Color.twMuted.opacity(0.8))
            }
        }
        .padding(16)
    }
}

// MARK: - Preview

#Preview("Insel", as: .dynamicIsland(.expanded), using: TeamwerkAttributes(workspace: "Mandatswerk")) {
    TeamwerkLiveActivity()
} contentStates: {
    TWState(online: true, open: 2, top: .init(id: "a1", agent: "Mara", color: "#7d5cf2", kind: "braucht dein Ja", title: "E-Mail an Kunde Müller senden: Angebot Q1", approve: "Senden", question: false, shape: "washer"), working: [], sending: nil, updatedAt: .now)
    TWState(online: true, open: 0, top: nil, working: [.init(id: "w1", name: "Nora", color: "#1faa78", step: "Durchsucht LinkedIn nach Kandidaten", shape: "block")], sending: nil, updatedAt: .now)
}
