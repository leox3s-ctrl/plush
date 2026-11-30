# Plush for iPhone

A thin client (SwiftUI) for a running Plush server, like the Mac app in `desktop/`. The agents stay on the server; the app is just a window onto it.

- **UI:** a WKWebView with `<server>/app`, i.e. the regular web app with its sign-in. Behind the status bar and home indicator the app uses the page's colors (sampled at the top and bottom), so the web app needs no safe-area adjustments.
- **Setup** (`SetupView.swift`): enter a server address or tap a saved server. Switching, disconnecting and removing servers also works in the web app under Settings → iPhone app (the same section as "Desktop app" on the Mac).
- **Notifications with buttons** (`Notifier.swift`): approvals with their verb and "Reject", questions with suggested answers and a reply field. If an approval deletes or overwrites something, there is only "Reject". Yes and reply require an unlocked iPhone. The number of open approvals shows on the app icon.
- **Dynamic Island and lock screen** (`Widget/`, `LiveActivities.swift`): a Live Activity with the oldest open approval (approve/reject right in the island), otherwise who is working on what. It ends when nothing is open and nobody is working.
- **Answers:** the app never knows any credentials. Buttons from notifications and the island go into a queue (`Actions.swift`); the page fetches them with `take_actions` and sends them with its own sign-in (`web/src/native-sync.ts`, the same path as on the Mac).
- External links open in Safari.
- **App feel:** the WebView doesn't zoom, doesn't bounce as a whole, shows no browser bar above the keyboard, and swiping from the left edge opens the sidebar instead of going "back" (`WebController.swift`). The web app's phone layout is collected in `web/src/mobile.css`, which is loaded as the last stylesheet.

## Limits without push

Without push from the server, the app only knows things while it's running. iOS freezes it shortly after it moves to the background. After that no new notifications arrive, and the Live Activity shows the last state with a timestamp. The next time you open the app, it catches up on what it missed right away. Real background notifications and an island that updates itself need APNs: a paid Apple Developer account and push sending on the server (not built yet).

## Security

The app only accepts bridge commands (`window.webkit.messageHandlers.teamwerk`, list in `Bridge.swift`) from the main frame of the configured server address. It never opens other addresses inside the app. Server addresses must use https; unencrypted is only allowed for localhost.

## Building

Requirements: Xcode 26 or newer, [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`). The Xcode project is generated from `project.yml` and isn't checked into the repo.

```bash
cd ios
xcodegen generate
open Teamwerk.xcodeproj
```

In Xcode, pick your team under *Signing & Capabilities* for both targets (Teamwerk, TeamwerkActivity) and run on the iPhone. With a free Apple account the app runs for 7 days; after that, reinstall it.

Simulator only, without signing:

```bash
xcodebuild -project Teamwerk.xcodeproj -scheme Teamwerk -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
```

The server needs a version that includes `web/src/native-sync.ts`. Otherwise the web app still runs inside the app, but without notifications, the icon badge and the Dynamic Island.

Testing locally: in the simulator the Mac is reachable at `127.0.0.1`, e.g. `127.0.0.1:5173` for a Vite server. Without a scheme the app uses http for localhost/127.0.0.1 and https otherwise.

## App icon

The main icon is "Plüsch" (coordinator, support and lead research as plush figures, rendered by `python3 desktop/scripts/render-app-icon.py`). "Hell", "Glut" and "Team" are also available, switchable in the web app under Settings → iPhone app (`set_icon` in `Bridge.swift`, list in `AppIcons.swift`, names also in `project.yml`). `swift scripts/make-icon.swift` redraws the other icons into the asset catalog; a single variant with `swift scripts/make-icon.swift glut x.png`.
