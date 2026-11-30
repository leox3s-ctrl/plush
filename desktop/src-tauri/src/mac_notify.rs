//! Native notifications with buttons (UNUserNotificationCenter).
//!
//! Tauri's notification plugin can't do buttons on the Mac, so this goes straight through the
//! framework. It only works in the built app (.app bundle): without a bundle macOS throws when accessing
//! the notification center. In that case `notify` in lib.rs falls back to the plugin without buttons.
//!
//! Flow: the page in the menu bar window reports a new approval with buttons. When you click a button,
//! the answer goes into a queue, and the menu bar window gets the event
//! `tw-desk-action`. The page fetches the answers with `take_actions` and sends them to the server with
//! its own sign-in. The app itself never knows any credentials.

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

/// A notification's buttons, as the page sends them.
#[derive(Deserialize, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Buttons {
    /// Label of the yes button (the approval's verb, e.g. "Freigeben"). If missing, there is no yes button.
    pub approve: Option<String>,
    pub deny: bool,
    /// Suggested answers to a question, one button each.
    pub options: Vec<String>,
    /// Free-text reply right in the notification.
    pub reply: bool,
}

/// A clicked button, fetched by the page with `take_actions`.
#[derive(Serialize, Clone)]
pub struct Action {
    pub id: String,
    pub decision: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<String>,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static QUEUE: Mutex<Vec<Action>> = Mutex::new(Vec::new());
/// All button combinations registered so far. macOS only takes the whole list, so it keeps growing.
static CATEGORIES: Mutex<BTreeMap<String, Buttons>> = Mutex::new(BTreeMap::new());

const MAX_OPTIONS: usize = 4;

/// The notification center only exists inside an .app bundle.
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
        /// Show it even when Plush is in front.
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

/// On launch: set the delegate (also for clicks that launch Plush) and ask for permission.
pub fn init(app: &AppHandle) {
    if !available() {
        return;
    }
    let _ = APP.set(app.clone());
    let center = UNUserNotificationCenter::currentNotificationCenter();
    let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(), init] };
    center.setDelegate(Some(objc2::runtime::ProtocolObject::from_ref(&*delegate)));
    // The property is weak: the delegate has to live as long as the app.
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
        // The answer is encoded in the identifier so it still arrives after a restart.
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

/// Show a notification. `id` is the approval ID (so it can be removed later).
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
        // Let new buttons register first, otherwise the first notification sometimes arrives without them.
        let c2 = center.clone();
        center.getNotificationCategoriesWithCompletionHandler(&RcBlock::new(move |_| add(&c2, &req)));
    } else {
        add(&center, &req);
    }
}

/// Remove notifications for approvals that have been handled in the meantime (e.g. in the main window).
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

/// On disconnect: clear all notifications from this server.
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
            // UNTextInputNotificationResponse: only then is there a userText.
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
        // Click on the notification itself: open the menu bar window with the card.
        let h = app.clone();
        let _ = app.run_on_main_thread(move || crate::show_tray(&h));
    }
}
