// Our own commands get permissions (allow-...). Without this list the server page in the menu bar window couldn't call any of them.
const COMMANDS: &[&str] = &[
    "get_config", "check_server", "get_status","connect_server","disconnect","forget_server","save_prefs", "retry_connect", "close_settings",
    "set_badge", "set_online", "notify","notify_clear","take_actions", "open_main", "open_settings", "hide_tray", "tray_resize", "quit",
];

fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("tauri-build fehlgeschlagen");
}
