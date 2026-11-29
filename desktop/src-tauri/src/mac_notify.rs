//! Native Mitteilungen mit Knöpfen (UNUserNotificationCenter).
//!
//! Das Mitteilungs-Plugin von Tauri kann auf dem Mac keine Knöpfe, deshalb geht das hier direkt über das
//! Framework. Es funktioniert nur in der gebauten App (.app-Bundle): Ohne Bundle wirft macOS beim Zugriff
//! auf das Mitteilungszentrum. Dann fällt `notify` in lib.rs auf das Plugin ohne Knöpfe zurück.
//!
//! Ablauf: Die Seite im Menüleisten-Fenster meldet eine neue Freigabe mit Knöpfen. Klickt man einen Knopf,
//! landet die Antwort in einer Warteschlange, und das Menüleisten-Fenster bekommt das Ereignis
//! `tw-desk-action`. Die Seite holt die Antworten mit `take_actions` ab und schickt sie mit ihrer eigenen
//! Anmeldung an den Server. Die App selbst kennt keine Zugangsdaten.

use block2::RcBlock;
use objc2::{define_class, msg_send, rc::Retained, runtime::Bool, sel, AllocAnyThread};
use objc2_foundation::{NSArray, NSBundle, NSError, NSObject, NSObjectProtocol, NSSet, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotification, UNNotificationAction,
    UNNotificationActionOptions, UNNotificationCategory, UNNotificationCategoryOptions,
    UNNotificationDefaultActionIdentifier, UNNotificationPresentationOptions, UNNotificationRequest,
    UNNotificationResponse, UNNotificationSound, UNTextInputNotificationAction, UNUserNotificationCenter,
    UNUserNotificationCenterDelegate,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    sync::{Mutex, OnceLock},
};
use tauri::{AppHandle, Manager};

/// Knöpfe einer Mitteilung, so wie die Seite sie schickt.
#[derive(Deserialize, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Buttons {
    /// Beschriftung des Ja-Knopfs (Verb der Freigabe, etwa „Freigeben“). Fehlt sie, gibt es keinen.
    pub approve: Option<String>,
    pub deny: bool,
    /// Antwortvorschläge einer Frage, je ein Knopf.
    pub options: Vec<String>,
    /// Freitext-Antwort direkt in der Mitteilung.
    pub reply: bool,
}

/// Ein geklickter Knopf, abgeholt von der Seite mit `take_actions`.
#[derive(Serialize, Clone)]
pub struct Action {
    pub id: String,
    pub decision: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<String>,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static QUEUE: Mutex<Vec<Action>> = Mutex::new(Vec::new());
/// Alle bisher angemeldeten Knopf-Kombinationen. macOS kennt nur die ganze Liste, also wächst sie mit.
static CATEGORIES: Mutex<BTreeMap<String, Buttons>> = Mutex::new(BTreeMap::new());

const MAX_OPTIONS: usize = 4;

/// Nur in einem .app-Bundle gibt es das Mitteilungszentrum.
pub fn available() -> bool {
    static OK: OnceLock<bool> = OnceLock::new();
    *OK.get_or_init(|| NSBundle::mainBundle().bundlePath().to_string().ends_with(".app"))
}

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "TeamwerkNotificationDelegate"]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        /// Auch zeigen, wenn Teamwerk gerade vorn ist.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(
            &self,
            _center: &UNUserNotificationCenter,
            _n: &UNNotification,
            done: &block2::DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            done.call((UNNotificationPresentationOptions::Banner
                | UNNotificationPresentationOptions::List
                | UNNotificationPresentationOptions::Sound,));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn did_receive(
            &self,
            _center: &UNUserNotificationCenter,
            r: &UNNotificationResponse,
            done: &block2::DynBlock<dyn Fn()>,
        ) {
            dlog!("Mitteilung beantwortet: {}", r.actionIdentifier());
            handle_response(r);
            done.call(());
        }
    }
);

/// Beim Start: Delegate setzen (auch für Klicks, die Teamwerk erst starten) und um Erlaubnis bitten.
pub fn init(app: &AppHandle) {
    if !available() {
        return;
    }
    let _ = APP.set(app.clone());
    let center = UNUserNotificationCenter::currentNotificationCenter();
    let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(), init] };
    center.setDelegate(Some(objc2::runtime::ProtocolObject::from_ref(&*delegate)));
    // Die Eigenschaft ist schwach: Der Delegate muss so lange leben wie die App.
    std::mem::forget(delegate);
    let opts = UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound | UNAuthorizationOptions::Badge;
    center.requestAuthorizationWithOptions_completionHandler(
        opts,
        &RcBlock::new(|granted: Bool, err: *mut NSError| {
            dlog!("Mitteilungen erlaubt: {}", granted.as_bool());
            if !granted.as_bool() {
                let why = unsafe { err.as_ref() }.map(|e| e.localizedDescription().to_string()).unwrap_or_default();
                eprintln!("Mitteilungen nicht erlaubt {why}");
            }
        }),
    );
}

fn category_key(b: &Buttons) -> Option<String> {
    if b.approve.is_none() && !b.deny && b.options.is_empty() && !b.reply {
        return None;
    }
    let mut k = String::from("tw");
    if let Some(a) = &b.approve {
        k.push_str("|a=");
        k.push_str(a);
    }
    if b.deny {
        k.push_str("|d");
    }
    for o in &b.options {
        k.push_str("|o=");
        k.push_str(o);
    }
    if b.reply {
        k.push_str("|r");
    }
    Some(k)
}

fn build_category(key: &str, b: &Buttons) -> Retained<UNNotificationCategory> {
    let mut actions: Vec<Retained<UNNotificationAction>> = Vec::new();
    let none = UNNotificationActionOptions::empty();
    if let Some(a) = &b.approve {
        actions.push(UNNotificationAction::actionWithIdentifier_title_options(&NSString::from_str("approve"), &NSString::from_str(a), none));
    }
    for o in &b.options {
        // Die Antwort steckt in der Kennung, damit sie auch nach einem Neustart noch ankommt.
        actions.push(UNNotificationAction::actionWithIdentifier_title_options(&NSString::from_str(&format!("opt:{o}")), &NSString::from_str(o), none));
    }
    if b.reply {
        let t: Retained<UNTextInputNotificationAction> = UNTextInputNotificationAction::actionWithIdentifier_title_options_textInputButtonTitle_textInputPlaceholder(
            &NSString::from_str("reply"),
            &NSString::from_str(if b.options.is_empty() { crate::l("Antworten", "Reply") } else { crate::l("Eigene Antwort …", "Your own answer …") }),
            none,
            &NSString::from_str(crate::l("Senden", "Send")),
            &NSString::from_str(crate::l("Deine Antwort …", "Your reply …")),
        );
        actions.push(Retained::into_super(t));
    }
    if b.deny {
        actions.push(UNNotificationAction::actionWithIdentifier_title_options(&NSString::from_str("deny"), &NSString::from_str(crate::l("Ablehnen", "Deny")), UNNotificationActionOptions::Destructive));
    }
    UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
        &NSString::from_str(key),
        &NSArray::from_retained_slice(&actions),
        &NSArray::new(),
        UNNotificationCategoryOptions::empty(),
    )
}

/// Mitteilung zeigen. `id` ist die Freigabe-ID (damit sie sich später wieder entfernen lässt).
pub fn show(id: &str, title: &str, body: &str, buttons: Option<Buttons>) {
    let center = UNUserNotificationCenter::currentNotificationCenter();
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(title));
    content.setBody(&NSString::from_str(body));
    content.setSound(Some(&UNNotificationSound::defaultSound()));
    content.setThreadIdentifier(&NSString::from_str("teamwerk"));

    let mut fresh = false;
    if let Some(mut b) = buttons {
        b.options.truncate(MAX_OPTIONS);
        b.options.retain(|o| !o.trim().is_empty());
        if let Some(key) = category_key(&b) {
            let mut cats = CATEGORIES.lock().unwrap();
            if !cats.contains_key(&key) {
                cats.insert(key.clone(), b);
                let all: Vec<_> = cats.iter().map(|(k, v)| build_category(k, v)).collect();
                center.setNotificationCategories(&NSSet::from_retained_slice(&all));
                fresh = true;
            }
            content.setCategoryIdentifier(&NSString::from_str(&key));
        }
    }

    let req = UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str(id), &content, None);
    let add = move |center: &UNUserNotificationCenter, req: &UNNotificationRequest| {
        center.addNotificationRequest_withCompletionHandler(
            req,
            Some(&RcBlock::new(|err: *mut NSError| {
                match unsafe { err.as_ref() } {
                    Some(e) => eprintln!("Mitteilung nicht gezeigt: {}", e.localizedDescription()),
                    None => dlog!("Mitteilung zugestellt"),
                }
            })),
        );
    };
    if fresh {
        // Neue Knöpfe erst anmelden lassen, sonst kommt die erste Mitteilung manchmal ohne.
        let c2 = center.clone();
        center.getNotificationCategoriesWithCompletionHandler(&RcBlock::new(move |_| add(&c2, &req)));
    } else {
        add(&center, &req);
    }
}

/// Mitteilungen zu Freigaben entfernen, die inzwischen erledigt sind (etwa im Hauptfenster).
pub fn clear(ids: &[String]) {
    if ids.is_empty() {
        return;
    }
    let ids: Vec<Retained<NSString>> = ids.iter().map(|s| NSString::from_str(s)).collect();
    let arr = NSArray::from_retained_slice(&ids);
    let center = UNUserNotificationCenter::currentNotificationCenter();
    center.removeDeliveredNotificationsWithIdentifiers(&arr);
    center.removePendingNotificationRequestsWithIdentifiers(&arr);
}

/// Beim Trennen: alle Mitteilungen dieses Servers weg.
pub fn clear_all() {
    let center = UNUserNotificationCenter::currentNotificationCenter();
    center.removeAllDeliveredNotifications();
    center.removeAllPendingNotificationRequests();
    QUEUE.lock().unwrap().clear();
}

pub fn take() -> Vec<Action> {
    let q = std::mem::take(&mut *QUEUE.lock().unwrap());
    dlog!("take_actions: {}", q.len());
    q
}

fn handle_response(r: &UNNotificationResponse) {
    let Some(app) = APP.get() else { return };
    let id = r.notification().request().identifier().to_string();
    let action = r.actionIdentifier().to_string();
    let default = unsafe { UNNotificationDefaultActionIdentifier }.to_string();

    let picked = match action.as_str() {
        "approve" => Some(("approve", None)),
        "deny" => Some(("deny", None)),
        "reply" => {
            // UNTextInputNotificationResponse: nur dann gibt es userText.
            let has: bool = unsafe { msg_send![r, respondsToSelector: sel!(userText)] };
            let text = if has { unsafe { msg_send![r, userText] } } else { None::<Retained<NSString>> };
            let text = text.map(|t| t.to_string()).filter(|t| !t.trim().is_empty());
            text.map(|t| ("approve", Some(t)))
        }
        a if a.starts_with("opt:") => Some(("approve", Some(a[4..].to_string()))),
        _ => None,
    };

    if let Some((decision, answer)) = picked {
        dlog!("Mitteilung: {decision} für {id}");
        QUEUE.lock().unwrap().push(Action { id, decision, answer });
        if let Some(w) = app.get_webview_window("tray") {
            let _ = w.eval("dispatchEvent(new Event('tw-desk-action'))");
        }
    } else if action == default {
        // Klick auf die Mitteilung selbst: Menüleisten-Fenster mit der Karte öffnen.
        let h = app.clone();
        let _ = app.run_on_main_thread(move || crate::show_tray(&h));
    }
}
