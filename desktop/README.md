# Plush for the Mac

A thin client (Tauri 2) for a running Plush server. The agents stay on the server; the app is just a window onto it.

- **Main window:** loads `<server>/app`, i.e. the regular web app with its sign-in.
- **Menu bar:** clicking the icon (or ⌥⌘T) opens `<server>/app/tray` (`web/src/tray.tsx`): who is working right now, the newest open approval as a real card, and a quick task for the team lead. The window stays open while hidden, keeps the live connection, puts the number of open approvals next to the menu bar icon and on the Dock icon, and sends a notification for new requests.
- **Own pages** (`ui/`): setup, settings (right-click the icon), and "server unreachable" with automatic retry.
- **Notifications with buttons:** approvals show their verb (e.g. "Send") and "Reject" right in the notification; questions show their suggested answers and a reply field. The menu bar window sends the answer to the server with its own sign-in; the app never knows any credentials. If an approval deletes or overwrites something, the notification only offers "Reject": approving happens only after you've looked at it. When an approval is handled elsewhere, its notification disappears. The buttons only exist in the built app (`src-tauri/src/mac_notify.rs`); in dev mode notifications come without buttons. With banners, the buttons appear on hover. To keep them on screen: System Settings → Notifications → Plush → style "Alerts".
- **Connections** (in Plush under Settings → Desktop app; without a server, via the Plush menu → Settings ⌘,): status (connected, connecting, unreachable), disconnect, saved servers to switch to or remove, add a new server. The connected server is also shown in the window title, the tooltip and the menu bar window below the workspace name.
- Closing hides the window (can be turned off). Launch at login on the Mac (can be turned off, built app only).
- External links and Google sign-in open in the default browser. That works because the server stores the tokens itself.

The only thing stored locally is `~/Library/Application Support/app.teamwerk.desktop/config.json` (active server, list of saved servers, two toggles).

## Security

The server page may only call the app's commands from the menu bar window and only for the configured address (set the number, notify, open/close windows). The main window may only do what the "Desktop app" section in settings needs: read status and server list, switch or remove servers, disconnect, and the two toggles (`MAIN_PERMISSIONS`). So a server page can at most send the app to another Plush server, not to arbitrary pages. See `TRAY_PERMISSIONS` in `src-tauri/src/lib.rs` and `src-tauri/build.rs`. The app doesn't open other addresses in its windows.

## Building

Requirements: Rust (rustup), Xcode Command Line Tools, `npm install` in the parent folder (Plush) and here.

```bash
npm install
npm run dev      # development, own pages with hot reload
npm run build    # Plush.app and .dmg under src-tauri/target/release/bundle/
npm run icons    # redraw the icons (scripts/make-icons.py)
```

The server needs a version that includes `web/src/tray.tsx` (`/app/tray`). Otherwise the menu bar window shows the whole app.

If Plush is already running, a second launch with `--tray` opens the menu bar window and with `--settings` opens settings (e.g. from Shortcuts or Raycast: `/Applications/Plush.app/Contents/MacOS/teamwerk-desktop --settings`).

## Distributing

Without an Apple Developer account the app is only ad hoc signed (`signingIdentity: "-"`, needed for notifications): on another Mac, right-click → Open on first launch. To hand it out to customers: sign with a Developer ID and notarize (set `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` at build time). Notifications need permission in System Settings the first time.
