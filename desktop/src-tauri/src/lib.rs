//! Plush for the Mac: a thin client for your own Plush server.
//!
//! - Main window: loads `<server>/app`, i.e. exactly the web app with its sign-in.
//! - Menu bar: the `tray` window loads `<server>/app/tray` and stays open while hidden. It keeps the
//!   live connection, sets the number next to the icon and shows new requests as notifications.
//! - Own pages (folder `ui/`): connect, setup, settings, server unreachable.
//!
//! The agents run on the server. This app only stores the server address and two toggles.

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{
    image::Image,
    ipc::CapabilityBuilder,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
    AppHandle, LogicalSize, Manager, PhysicalPosition, RunEvent, State, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const TRAY_W: f64 = 392.0;
const TRAY_MIN_H: f64 = 120.0;
const TRAY_MAX_H: f64 = 720.0;
const TRAY_ID: &str = "teamwerk";

/// Logging only in debug builds (console when started from the terminal).
macro_rules! dlog {
    ($($t:tt)*) => { if cfg!(debug_assertions) { eprintln!("[teamwerk] {}", format!($($t)*)); } };
}

// ---------------------------------------------------------------- Language

/// German if the system's first preferred language is German, otherwise English (like the web app).
/// Unknown: German. Decided once per launch.
pub(crate) fn german() -> bool {
    static G: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *G.get_or_init(|| first_language().map(|l| l.trim().to_lowercase().starts_with("de")).unwrap_or(true))
}

/// macOS: System Settings → Language & Region (when launched from Finder there is no LANG).
#[cfg(target_os = "macos")]
fn first_language() -> Option<String> {
    objc2_foundation::NSLocale::preferredLanguages().firstObject().map(|s| s.to_string())
}

#[cfg(not(target_os = "macos"))]
fn first_language() -> Option<String> {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty() && v != "C" && v != "POSIX"))
}

/// Visible text in the system language: `l("Deutsch", "English")`.
pub(crate) fn l(de: &'static str, en: &'static str) -> &'static str {
    if german() { de } else { en }
}

/// The app's name: "Plush" in English.
pub(crate) fn app_name() -> &'static str {
    l("Plush", "Plush")
}

#[cfg(target_os = "macos")]
mod mac_notify;

/// What the server page in the menu bar window may call.
const TRAY_PERMISSIONS: &[&str] = &[
    "core:default",
    "allow-set-badge",
    "allow-set-online",
    "allow-notify",
    "allow-notify-clear",
    "allow-take-actions",
    "allow-open-main",
    "allow-open-settings",
    "allow-hide-tray",
    "allow-tray-resize",
    "allow-quit",
];

/// What the server page in the main window may call: the "Desktop-App" section in settings
/// (read status and server list, switch, remove, disconnect, the two toggles).
const MAIN_PERMISSIONS: &[&str] = &[
    // Agent tabs in the title bar: drag the window by the empty strip, double-click to zoom.
    "core:window:allow-start-dragging",
    "core:window:allow-internal-toggle-maximize",
    "allow-get-status",
    "allow-connect-server",
    "allow-forget-server",
    "allow-disconnect",
    "allow-save-prefs",
    "allow-open-settings",
];

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    /// Active server. None = disconnected.
    server: Option<String>,
    /// All servers the app has been connected to before (for switching).
    servers: Vec<String>,
    autostart: bool,
    keep_in_tray: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self { server: None, servers: Vec::new(), autostart: true, keep_in_tray: true }
    }
}

#[derive(Default)]
struct AppState {
    cfg: Mutex<Config>,
    /// Origin of the server the windows currently belong to. Navigation is only allowed there.
    origin: Mutex<Option<String>>,
    /// Origins the menu bar window already has permissions for.
    granted: Mutex<Vec<String>>,
    /// Bottom center of the menu bar icon at the last click (physical pixels).
    tray_anchor: Mutex<Option<PhysicalPosition<f64>>>,
    /// When the menu bar window last closed because it lost focus. The click on the icon that caused
    /// it shouldn't open it again right away.
    tray_hidden_at: Mutex<Option<Instant>>,
    /// Status lines in the app menu and the icon's menu: which server the app is connected to.
    host_items: Mutex<Vec<MenuItem<Wry>>>,
    /// "Disconnect" in the app menu, only enabled with a server.
    disconnect_item: Mutex<Option<MenuItem<Wry>>>,
    /// Connection status: None = connecting / disconnected, Some(true) = connected, Some(false) = unreachable.
    online: Mutex<Option<bool>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfo {
    url: String,
    auth: bool,
}

// ---------------------------------------------------------------- Settings

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("config.json"))
}

fn load_config(app: &AppHandle) -> Config {
    let mut cfg: Config = config_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Some(s) = cfg.server.clone() {
        remember(&mut cfg, &s);
    }
    cfg
}

/// Puts the server at the front of the saved server list, without duplicates.
fn remember(cfg: &mut Config, server: &str) {
    cfg.servers.retain(|x| x != server);
    cfg.servers.insert(0, server.to_string());
}

fn store_config(app: &AppHandle, cfg: &Config) -> Result<(), String> {
    let p = config_path(app).ok_or(l("Kein Ordner für die Einstellungen gefunden.", "No folder found for the settings."))?;
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("{} {e}", l("Einstellungen nicht gespeichert:", "Settings not saved:")))?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(p, json).map_err(|e| format!("{} {e}", l("Einstellungen nicht gespeichert:", "Settings not saved:")))
}

fn apply_autostart(app: &AppHandle, on: bool) {
    // Otherwise in dev mode (tauri dev) the debug binary would be registered as a login item.
    if tauri::is_dev() {
        return;
    }
    let al = app.autolaunch();
    let res = if on { al.enable() } else { al.disable() };
    if let Err(e) = res {
        eprintln!("Autostart: {e}");
    }
}

// ---------------------------------------------------------------- Server

fn is_loopback(u: &Url) -> bool {
    matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// Turns the input into the server's base address (scheme, host, port only).
fn normalize(input: &str) -> Result<Url, String> {
    let t = input.trim().trim_end_matches('/');
    if t.is_empty() {
        return Err(l("Gib die Adresse deines Plush-Servers ein.", "Enter the address of your Plush server.").into());
    }
    let with = if t.contains("://") { t.to_string() } else { format!("https://{t}") };
    let u = Url::parse(&with).map_err(|_| l("Das ist keine gültige Adresse.", "That's not a valid address.").to_string())?;
    match u.scheme() {
        "https" => {}
        "http" if is_loopback(&u) => {}
        "http" => return Err(l("Bitte https:// verwenden. Ohne Verschlüsselung geht nur localhost.", "Please use https://. Without encryption, only localhost works.").into()),
        _ => return Err(l("Die Adresse muss mit https:// beginnen.", "The address must start with https://.").into()),
    }
    Url::parse(&u.origin().ascii_serialization()).map_err(|_| l("Das ist keine gültige Adresse.", "That's not a valid address.").to_string())
}

fn origin_of(u: &Url) -> String {
    u.origin().ascii_serialization()
}

/// Checks whether Plush is running at the address and whether sign-in is enabled.
fn probe(base: &Url) -> Result<ServerInfo, String> {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).redirects(3).build();
    let unreachable = |e: ureq::Error| match e {
        ureq::Error::Status(c, _) => if german() { format!("Der Server antwortet mit Fehler {c}.") } else { format!("The server responded with error {c}.") },
        ureq::Error::Transport(_) => l("Der Server antwortet nicht. Läuft er, und stimmt die Adresse?", "The server isn't responding. Is it running, and is the address right?").to_string(),
    };
    let page = agent.get(base.join("app").unwrap().as_str()).call().map_err(unreachable)?;
    let body = page.into_string().unwrap_or_default();
    // Page title "Plush ..." (in English possibly "Plush ..." too).
    if !body.contains("<title>Plush") && !body.contains("<title>Teamwerk") {
        return Err(l("Unter dieser Adresse läuft kein Plush.", "There's no Plush running at this address.").into());
    }
    let auth = match agent.get(base.join("api/state").unwrap().as_str()).call() {
        Ok(_) => false,
        Err(ureq::Error::Status(401 | 403, _)) => true,
        Err(e) => return Err(unreachable(e)),
    };
    Ok(ServerInfo { url: base.as_str().trim_end_matches('/').to_string(), auth })
}

/// Address of one of the app's own pages (from the Vite server in dev mode).
fn local_url(app: &AppHandle, query: &str) -> Url {
    let dev = if tauri::is_dev() { app.config().build.dev_url.clone() } else { None };
    let base = dev.unwrap_or_else(|| Url::parse("tauri://localhost/").unwrap());
    let mut u = base.join("index.html").unwrap();
    u.set_query(Some(query));
    u
}

fn is_local(app: &AppHandle, u: &Url) -> bool {
    if u.scheme() == "tauri" {
        return true;
    }
    tauri::is_dev() && app.config().build.dev_url.as_ref().map(origin_of).as_deref() == Some(origin_of(u).as_str())
}

fn enc(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

/// Connects to the configured server, or shows setup or "unreachable".
fn connect(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let server = app.state::<AppState>().cfg.lock().unwrap().server.clone();
        *app.state::<AppState>().online.lock().unwrap() = None;
        let Some(base) = server.as_deref().and_then(|s| normalize(s).ok()) else {
            show_host(&app, None);
            show_local(&app, "view=setup");
            return;
        };
        match probe(&base) {
            Ok(_) => open_server(&app, &base),
            Err(e) => {
                set_online(app.clone(), false);
                show_local(&app, &format!("view=offline&server={}&reason={}", enc(base.as_str().trim_end_matches('/')), enc(&e)));
            }
        }
    });
}

fn show_local(app: &AppHandle, query: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.navigate(local_url(app, query));
        let _ = w.show();
    }
}

/// Configured server without https:// (port only if one is given).
fn server_host(app: &AppHandle) -> Option<String> {
    let server = app.state::<AppState>().cfg.lock().unwrap().server.clone()?;
    let u = normalize(&server).ok()?;
    let host = u.host_str()?.to_string();
    Some(match u.port() { Some(p) => format!("{host}:{p}"), None => host })
}

/// Shows the server in the window title, the tooltip and the icon's menu. `online`: None = connecting.
fn show_host(app: &AppHandle, online: Option<bool>) {
    let host = server_host(app);
    let (title, tip, item) = match (&host, online) {
        (None, _) => (app_name().to_string(), app_name().to_string(), l("Kein Server eingetragen", "No server set").to_string()),
        (Some(h), Some(false)) if german() => (format!("Plush · getrennt · {h}"), format!("Plush · {h} nicht erreichbar"), format!("Getrennt von {h}")),
        (Some(h), Some(false)) => (format!("Plush · offline · {h}"), format!("Plush · can't reach {h}"), format!("Disconnected from {h}")),
        (Some(h), Some(true)) if german() => (format!("Plush · {h}"), format!("Plush · {h}"), format!("Verbunden mit {h}")),
        (Some(h), Some(true)) => (format!("Plush · {h}"), format!("Plush · {h}"), format!("Connected to {h}")),
        (Some(h), None) if german() => (format!("Plush · {h}"), format!("Plush · {h}"), format!("Verbinde mit {h} …")),
        (Some(h), None) => (format!("Plush · {h}"), format!("Plush · {h}"), format!("Connecting to {h} …")),
    };
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_title(&title);
    }
    if let Some(t) = app.tray_by_id(TRAY_ID) {
        let _ = t.set_tooltip(Some(&tip));
    }
    for i in app.state::<AppState>().host_items.lock().unwrap().iter() {
        let _ = i.set_text(&item);
    }
    if let Some(d) = app.state::<AppState>().disconnect_item.lock().unwrap().as_ref() {
        let _ = d.set_enabled(host.is_some());
    }
}

fn open_server(app: &AppHandle, base: &Url) {
    let origin = origin_of(base);
    *app.state::<AppState>().origin.lock().unwrap() = Some(origin.clone());
    // The server answered. If the live connection drops later, the menu bar window reports it.
    *app.state::<AppState>().online.lock().unwrap() = Some(true);
    show_host(app, Some(true));
    grant(app, &origin);
    if let Some(main) = app.get_webview_window("main") {
        let here = main.url().ok().map(|u| origin_of(&u));
        if here.as_deref() != Some(origin.as_str()) {
            let _ = main.navigate(base.join("app").unwrap());
        }
    }
    ensure_tray_window(app, base);
}

/// Grants the server page in the menu bar window permissions for its commands, for this origin only.
fn grant(app: &AppHandle, origin: &str) {
    let st = app.state::<AppState>();
    let mut granted = st.granted.lock().unwrap();
    if granted.iter().any(|o| o == origin) {
        return;
    }
    let mut cap = CapabilityBuilder::new(format!("server-{}", granted.len())).remote(format!("{origin}/*")).window("tray");
    for p in TRAY_PERMISSIONS {
        cap = cap.permission(*p);
    }
    // Main window: the "Desktop-App" section in the web app's settings.
    let mut main = CapabilityBuilder::new(format!("server-main-{}", granted.len())).remote(format!("{origin}/*")).window("main");
    for p in MAIN_PERMISSIONS {
        main = main.permission(*p);
    }
    match app.add_capability(cap).and_then(|_| app.add_capability(main)) {
        Ok(()) => granted.push(origin.to_string()),
        Err(e) => eprintln!("Rechte für {origin} nicht gesetzt: {e}"),
    }
}

// ---------------------------------------------------------------- Navigation

/// Windows stay on our own server. Everything else (Google sign-in, links) opens in the browser.
fn allow_nav(app: &AppHandle, u: &Url) -> bool {
    if is_local(app, u) || matches!(u.scheme(), "about" | "data" | "blob") {
        return true;
    }
    let origin = app.state::<AppState>().origin.lock().unwrap().clone();
    if origin.as_deref() == Some(origin_of(u).as_str()) {
        return true;
    }
    open_external(app, u);
    false
}

fn open_external(app: &AppHandle, u: &Url) {
    if matches!(u.scheme(), "http" | "https" | "mailto" | "tel") {
        if let Err(e) = app.opener().open_url(u.as_str(), None::<&str>) {
            eprintln!("Link nicht geöffnet: {e}");
        }
    }
}

/// target=_blank and window.open: open in the browser. An empty popup (about:blank) is rejected,
/// then the app redirects the page itself, and allow_nav sends that to the browser.
fn new_window(app: &AppHandle, u: Url) -> NewWindowResponse<Wry> {
    open_external(app, &u);
    NewWindowResponse::Deny
}

// ---------------------------------------------------------------- Windows

/// Microphone for voice messages: the connected server may use it on every launch without a WebKit prompt.
/// macOS still asks once itself (NSMicrophoneUsageDescription in Info.plist). Camera etc. keep the default.
fn media_permission(app: &AppHandle, wv: &tauri::Webview<Wry>, kind: tauri::webview::PermissionKind) -> tauri::webview::PermissionResponse {
    use tauri::webview::{PermissionKind, PermissionResponse};
    if !matches!(kind, PermissionKind::Microphone) {
        return PermissionResponse::Default;
    }
    let origin = app.state::<AppState>().origin.lock().unwrap().clone();
    match (origin, wv.url()) {
        (Some(o), Ok(u)) if origin_of(&u) == o => PermissionResponse::Allow,
        _ => PermissionResponse::Deny,
    }
}

fn build_main(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let (h1, h2, h3, h4) = (app.clone(), app.clone(), app.clone(), app.clone());
    let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title(app_name())
        // Glass look: the window is transparent with the macOS sidebar material behind it, the title bar
        // is gone and the sidebar's top row takes its place (traffic lights centred in its 56 px).
        // The page sees __PLUSH_GLASS__ and only then lets its background through.
        .transparent(true)
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .effects(
            tauri::window::EffectsBuilder::new()
                .effect(tauri::window::Effect::UnderWindowBackground)
                .state(tauri::window::EffectState::FollowsWindowActiveState)
                .build(),
        )
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(18.0, 22.0))
        .initialization_script("window.__PLUSH_GLASS__ = 1;")
        .inner_size(1280.0, 840.0)
        .min_inner_size(820.0, 560.0)
        // Otherwise Tauri catches dragged-in files itself and the web app gets no drop (dragging files into the chat wouldn't work).
        .disable_drag_drop_handler()
        .on_navigation(move |u| allow_nav(&h1, u))
        .on_new_window(move |u, _| new_window(&h2, u))
        .on_permission_request(move |wv, kind| media_permission(&h4, &wv, kind))
        .build()?;
    let win = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::CloseRequested { api, .. } = e {
            let keep = h3.state::<AppState>().cfg.lock().unwrap().keep_in_tray;
            if keep {
                api.prevent_close();
                let _ = win.hide();
            } else {
                h3.exit(0);
            }
        }
    });
    Ok(w)
}

fn ensure_tray_window(app: &AppHandle, base: &Url) {
    let url = base.join("app/tray").unwrap();
    if let Some(w) = app.get_webview_window("tray") {
        if w.url().map(|u| origin_of(&u) != origin_of(&url)).unwrap_or(true) {
            let _ = w.navigate(url);
        }
        return;
    }
    let (h1, h2, h3) = (app.clone(), app.clone(), app.clone());
    let built = WebviewWindowBuilder::new(app, "tray", WebviewUrl::External(url))
        .title(app_name())
        .inner_size(TRAY_W, 480.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .visible(false)
        .focused(false)
        // The page has to keep running while hidden, otherwise approvals only arrive once it's opened.
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .on_navigation(move |u| allow_nav(&h1, u))
        .on_new_window(move |u, _| new_window(&h2, u))
        .build();
    match built {
        Ok(w) => w.on_window_event(move |e| {
            if let WindowEvent::Focused(false) = e {
                hide_tray_inner(&h3);
            }
        }),
        Err(e) => eprintln!("Menüleisten-Fenster nicht angelegt: {e}"),
    }
}

fn hide_tray_inner(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("tray") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            *app.state::<AppState>().tray_hidden_at.lock().unwrap() = Some(Instant::now());
        }
    }
}

fn toggle_tray(app: &AppHandle) {
    let Some(w) = app.get_webview_window("tray") else {
        // Not connected yet: the main window then shows setup or an error.
        show_main(app, None);
        return;
    };
    if w.is_visible().unwrap_or(false) {
        hide_tray_inner(app);
        return;
    }
    let just_hidden = app.state::<AppState>().tray_hidden_at.lock().unwrap().map(|t| t.elapsed() < Duration::from_millis(300));
    if just_hidden == Some(true) {
        return;
    }
    place_tray(app, &w);
    let _ = w.show();
    let _ = w.set_focus();
}

/// Open the menu bar window (not toggle), e.g. after clicking a notification.
pub(crate) fn show_tray(app: &AppHandle) {
    let Some(w) = app.get_webview_window("tray") else {
        show_main(app, Some("inbox".into()));
        return;
    };
    place_tray(app, &w);
    let _ = w.show();
    let _ = w.set_focus();
}

/// Below the menu bar icon, without sticking out past the right edge of the screen.
fn place_tray(app: &AppHandle, w: &WebviewWindow) {
    let scale = w.scale_factor().unwrap_or(2.0);
    let width = w.outer_size().map(|s| s.width as f64).unwrap_or(TRAY_W * scale);
    let anchor = *app.state::<AppState>().tray_anchor.lock().unwrap();
    let monitor = anchor
        .and_then(|a| w.monitor_from_point(a.x, a.y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten());
    let (mx, my, mw) = monitor
        .map(|m| (m.position().x as f64, m.position().y as f64, m.size().width as f64))
        .unwrap_or((0.0, 0.0, 1440.0 * scale));
    let (x, y) = match anchor {
        Some(a) => (a.x - width / 2.0, a.y + 6.0 * scale),
        None => (mx + mw - width - 12.0 * scale, my + 34.0 * scale),
    };
    let x = x.min(mx + mw - width - 8.0 * scale).max(mx + 8.0 * scale);
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

fn show_main(app: &AppHandle, route: Option<String>) {
    hide_tray_inner(app);
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    if let Some(r) = route {
        // App routes: inbox, runs, a/<id> ... Only harmless characters, since this runs as a script.
        let on_server = w.url().ok().map(|u| !is_local(app, &u)).unwrap_or(false);
        if on_server && r.chars().all(|c| c.is_ascii_alphanumeric() || "/_-".contains(c)) {
            let _ = w.eval(format!("location.hash = '#/{r}'"));
        }
    }
}

fn open_settings_window(app: &AppHandle) {
    hide_tray_inner(app);
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let (h1, h2) = (app.clone(), app.clone());
    let res = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
        .title(l("Plush · Einstellungen", "Plush · Settings"))
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(15, 15, 16, 255))
        .inner_size(480.0, 720.0)
        .resizable(false)
        .initialization_script("window.__TW_VIEW__ = 'settings';")
        .on_navigation(move |u| allow_nav(&h1, u))
        .on_new_window(move |u, _| new_window(&h2, u))
        .build();
    if let Err(e) = res {
        eprintln!("Einstellungen nicht geöffnet: {e}");
    }
}

/// Top menu bar: Plush menu with connection status and settings (⌘,), plus Edit
/// (copy and paste in fields), View and Window.
fn build_app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let host = MenuItem::with_id(app, "app-host", l("Nicht verbunden", "Not connected"), true, None::<&str>)?;
    app.state::<AppState>().host_items.lock().unwrap().push(host.clone());
    let disconnect = MenuItem::with_id(app, "app-disconnect", l("Trennen", "Disconnect"), false, None::<&str>)?;
    *app.state::<AppState>().disconnect_item.lock().unwrap() = Some(disconnect.clone());
    let teamwerk = Submenu::with_items(
        app,
        app_name(),
        true,
        &[
            &PredefinedMenuItem::about(app, Some(l("Über Plush", "About Plush")), None)?,
            &PredefinedMenuItem::separator(app)?,
            &host,
            &disconnect,
            &MenuItem::with_id(app, "app-settings", l("Einstellungen …", "Settings …"), true, Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some(l("Dienste", "Services")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(l("Plush ausblenden", "Hide Plush")))?,
            &PredefinedMenuItem::hide_others(app, Some(l("Andere ausblenden", "Hide Others")))?,
            &PredefinedMenuItem::show_all(app, Some(l("Alle einblenden", "Show All")))?,
            &PredefinedMenuItem::separator(app)?,
            // Custom item: the predefined Quit would get stuck on "stay in the menu bar".
            &MenuItem::with_id(app, "app-quit", l("Plush beenden", "Quit Plush"), true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        l("Bearbeiten", "Edit"),
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(l("Widerrufen", "Undo")))?,
            &PredefinedMenuItem::redo(app, Some(l("Wiederholen", "Redo")))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(l("Ausschneiden", "Cut")))?,
            &PredefinedMenuItem::copy(app, Some(l("Kopieren", "Copy")))?,
            &PredefinedMenuItem::paste(app, Some(l("Einfügen", "Paste")))?,
            &PredefinedMenuItem::select_all(app, Some(l("Alles auswählen", "Select All")))?,
        ],
    )?;
    let view = Submenu::with_items(app, l("Ansicht", "View"), true, &[&PredefinedMenuItem::fullscreen(app, Some(l("Vollbild", "Enter Full Screen")))?])?;
    let window = Submenu::with_items(
        app,
        l("Fenster", "Window"),
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(l("Im Dock ablegen", "Minimize")))?,
            &PredefinedMenuItem::close_window(app, Some(l("Fenster schließen", "Close Window")))?,
        ],
    )?;
    Menu::with_items(app, &[&teamwerk, &edit, &view, &window])
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    // Status line; clicking it opens the connections in settings.
    let host = MenuItem::with_id(app, "host", l("Nicht verbunden", "Not connected"), true, None::<&str>)?;
    app.state::<AppState>().host_items.lock().unwrap().push(host.clone());
    let menu = Menu::with_items(
        app,
        &[
            &host,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "open", l("Plush öffnen", "Open Plush"), true, None::<&str>)?,
            &MenuItem::with_id(app, "settings", l("Einstellungen …", "Settings …"), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", l("Plush beenden", "Quit Plush"), true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(Image::from_bytes(include_bytes!("../icons/tray@2x.png"))?)
        .icon_as_template(true)
        .tooltip(app_name())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "open" => show_main(app, None),
            "settings" | "host" => open_settings_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = ev {
                let app = tray.app_handle();
                let scale = app.get_webview_window("main").and_then(|w| w.scale_factor().ok()).unwrap_or(2.0);
                let p = rect.position.to_physical::<f64>(scale);
                let s = rect.size.to_physical::<f64>(scale);
                *app.state::<AppState>().tray_anchor.lock().unwrap() = Some(PhysicalPosition::new(p.x + s.width / 2.0, p.y + s.height));
                toggle_tray(app);
            }
        })
        .build(app)?;
    Ok(())
}

// ---------------------------------------------------------------- Commands

#[tauri::command]
fn get_config(state: State<AppState>) -> Config {
    state.cfg.lock().unwrap().clone()
}

#[tauri::command]
async fn check_server(url: String) -> Result<ServerInfo, String> {
    let base = normalize(&url)?;
    tauri::async_runtime::spawn_blocking(move || probe(&base)).await.map_err(|e| e.to_string())?
}

/// Status and settings for the app's own pages.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    #[serde(flatten)]
    cfg: Config,
    online: Option<bool>,
}

#[tauri::command]
fn get_status(state: State<AppState>) -> Status {
    Status { cfg: state.cfg.lock().unwrap().clone(), online: *state.online.lock().unwrap() }
}

/// Check, save and connect to a server (new or from the list).
///
/// The app's own pages (setup, settings window) switch directly. The server page (web app settings,
/// "Desktop-App") may only switch after a native confirmation: otherwise an XSS on the server would be
/// enough to move the app permanently to a foreign origin (with bridge rights and microphone).
#[tauri::command]
async fn connect_server(app: AppHandle, webview: tauri::Webview<Wry>, url: String) -> Result<ServerInfo, String> {
    let base = normalize(&url)?;
    let from_local = webview.url().map(|u| is_local(&app, &u)).unwrap_or(false);
    let current = app.state::<AppState>().cfg.lock().unwrap().server.as_deref().and_then(|s| normalize(s).ok());
    if !from_local && current.as_ref() != Some(&base) {
        let host = match (base.host_str(), base.port()) {
            (Some(h), Some(p)) => format!("{h}:{p}"),
            (Some(h), None) => h.to_string(),
            _ => base.as_str().to_string(),
        };
        let a = app.clone();
        let ok = tauri::async_runtime::spawn_blocking(move || confirm_switch(&a, &host)).await.map_err(|e| e.to_string())?;
        if !ok {
            return Err(l("Abgebrochen.", "Cancelled.").into());
        }
    }
    let info = tauri::async_runtime::spawn_blocking(move || probe(&base)).await.map_err(|e| e.to_string())??;
    {
        let st = app.state::<AppState>();
        let mut cfg = st.cfg.lock().unwrap();
        cfg.server = Some(info.url.clone());
        let u = info.url.clone();
        remember(&mut cfg, &u);
        store_config(&app, &cfg)?;
    }
    connect(&app);
    Ok(info)
}

/// Native question before the server page switches the app to another server. Blocking: not on the main thread.
fn confirm_switch(app: &AppHandle, host: &str) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let (title, text) = if german() {
        (format!("Mit {host} verbinden?"), format!("Die Seite möchte die App auf den Server {host} umstellen. Nur bestätigen, wenn du das gerade selbst ausgelöst hast."))
    } else {
        (format!("Connect to {host}?"), format!("The page wants to switch the app to the server {host}. Only confirm if you just did this yourself."))
    };
    let mut d = app
        .dialog()
        .message(text)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(l("Verbinden", "Connect").into(), l("Abbrechen", "Cancel").into()));
    if let Some(w) = app.get_webview_window("main") {
        d = d.parent(&w);
    }
    d.blocking_show()
}

/// Disconnect: the server stays in the list, the app shows setup again.
#[tauri::command]
fn disconnect(app: AppHandle) -> Result<(), String> {
    disconnect_inner(&app)
}

fn disconnect_inner(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<AppState>();
    {
        let mut cfg = st.cfg.lock().unwrap();
        cfg.server = None;
        store_config(app, &cfg)?;
    }
    *st.origin.lock().unwrap() = None;
    *st.online.lock().unwrap() = None;
    if let Some(w) = app.get_webview_window("tray") {
        let _ = w.destroy();
    }
    set_badge(app.clone(), 0);
    #[cfg(target_os = "macos")]
    if mac_notify::available() {
        mac_notify::clear_all();
    }
    show_host(app, None);
    show_local(app, "view=setup");
    Ok(())
}

/// Remove a server from the list. If it's the active one, disconnect first.
#[tauri::command]
fn forget_server(app: AppHandle, url: String) -> Result<(), String> {
    let active = app.state::<AppState>().cfg.lock().unwrap().server.as_deref() == Some(url.as_str());
    if active {
        disconnect_inner(&app)?;
    }
    let st = app.state::<AppState>();
    let mut cfg = st.cfg.lock().unwrap();
    cfg.servers.retain(|x| x != &url);
    store_config(&app, &cfg)
}

/// The two toggles, without reconnecting.
#[tauri::command]
fn save_prefs(app: AppHandle, autostart: bool, keep_in_tray: bool) -> Result<(), String> {
    let st = app.state::<AppState>();
    let mut cfg = st.cfg.lock().unwrap();
    cfg.autostart = autostart;
    cfg.keep_in_tray = keep_in_tray;
    store_config(&app, &cfg)?;
    apply_autostart(&app, autostart);
    Ok(())
}

#[tauri::command]
fn retry_connect(app: AppHandle) {
    connect(&app);
}

#[tauri::command]
fn close_settings(app: AppHandle) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.close();
    }
}

#[tauri::command]
fn set_badge(app: AppHandle, count: u32) {
    dlog!("set_badge {count}");
    let label = (count > 0).then(|| count.to_string());
    if let Some(t) = app.tray_by_id(TRAY_ID) {
        let _ = t.set_title(label.as_deref());
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count((count > 0).then_some(count as i64));
    }
}

#[tauri::command]
fn set_online(app: AppHandle, online: bool) {
    dlog!("set_online {online}");
    // If something still arrives from the menu bar window of a server we just disconnected, don't show it.
    if app.state::<AppState>().origin.lock().unwrap().is_none() {
        return;
    }
    *app.state::<AppState>().online.lock().unwrap() = Some(online);
    show_host(&app, Some(online));
}

/// Notification. With `id` and `buttons` (approval) it gets buttons like approve, reject or reply
/// in the built app. In dev mode there is no bundle, so it goes through the plugin without buttons.
#[tauri::command]
#[allow(unused_variables)]
fn notify(app: AppHandle, title: String, body: String, id: Option<String>, buttons: Option<serde_json::Value>) {
    dlog!("notify {title}");
    #[cfg(target_os = "macos")]
    if mac_notify::available() {
        let id = id.unwrap_or_else(|| format!("tw-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)));
        let buttons = buttons.and_then(|b| serde_json::from_value::<mac_notify::Buttons>(b).ok());
        mac_notify::show(&id, &title, &body, buttons);
        return;
    }
    if let Err(e) = app.notification().builder().title(title).body(body).show() {
        eprintln!("Mitteilung nicht gezeigt: {e}");
    }
}

/// Remove notifications for approvals that were handled elsewhere.
#[tauri::command]
#[allow(unused_variables)]
fn notify_clear(ids: Vec<String>) {
    #[cfg(target_os = "macos")]
    if mac_notify::available() {
        mac_notify::clear(&ids);
    }
}

/// Clicked notification buttons. The page sends them to the server with its own sign-in.
#[tauri::command]
fn take_actions() -> serde_json::Value {
    #[cfg(target_os = "macos")]
    return serde_json::to_value(mac_notify::take()).unwrap_or_default();
    #[cfg(not(target_os = "macos"))]
    serde_json::Value::Array(vec![])
}

#[tauri::command]
fn open_main(app: AppHandle, route: Option<String>) {
    show_main(&app, route);
}

#[tauri::command]
fn open_settings(app: AppHandle) {
    open_settings_window(&app);
}

#[tauri::command]
fn hide_tray(app: AppHandle) {
    hide_tray_inner(&app);
}

#[tauri::command]
fn tray_resize(app: AppHandle, height: f64) {
    dlog!("tray_resize {height}");
    if let Some(w) = app.get_webview_window("tray") {
        let _ = w.set_size(LogicalSize::new(TRAY_W, height.clamp(TRAY_MIN_H, TRAY_MAX_H)));
    }
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

// ---------------------------------------------------------------- Startup

pub fn run() {
    tauri::Builder::default()
        // Second launch: bring the running Plush to the front instead of opening another one.
        // With --tray (open -a Plush --args --tray) the menu bar window opens, e.g. for Shortcuts.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|a| a == "--tray") {
                toggle_tray(app)
            } else if args.iter().any(|a| a == "--settings") {
                open_settings_window(app)
            } else {
                show_main(app, None)
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        // Only used from Rust (confirm_switch); the pages get no dialog permissions.
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, ev| {
                    if ev.state() == ShortcutState::Pressed {
                        toggle_tray(app);
                    }
                })
                .build(),
        )
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_config, get_status, check_server, connect_server, disconnect, forget_server, save_prefs, retry_connect, close_settings,
            set_badge, set_online, notify, notify_clear, take_actions, open_main, open_settings, hide_tray, tray_resize, quit
        ])
        .setup(|app| {
            let h = app.handle().clone();
            *h.state::<AppState>().cfg.lock().unwrap() = load_config(&h);
            build_main(&h)?;
            build_tray(&h)?;
            let menu = build_app_menu(&h)?;
            h.set_menu(menu)?;
            h.on_menu_event(|app, ev| match ev.id().as_ref() {
                "app-host" | "app-settings" => open_settings_window(app),
                "app-disconnect" => {
                    if let Err(e) = disconnect_inner(app) {
                        eprintln!("Trennen: {e}");
                    }
                }
                "app-quit" => app.exit(0),
                _ => {}
            });
            #[cfg(target_os = "macos")]
            mac_notify::init(&h);
            // ⌥⌘T opens the menu bar window from anywhere.
            if let Err(e) = h.global_shortcut().register(Shortcut::new(Some(Modifiers::ALT | Modifiers::SUPER), Code::KeyT)) {
                eprintln!("Kurzbefehl ⌥⌘T nicht registriert: {e}");
            }
            connect(&h);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Plush konnte nicht starten")
        .run(|app, ev| match ev {
            // Click on the Dock icon while the window is hidden.
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_main(app, None),
            // Closing all windows doesn't quit: Plush stays in the menu bar.
            RunEvent::ExitRequested { api, code, .. } if code.is_none() => api.prevent_exit(),
            _ => {}
        });
}
