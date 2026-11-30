//! Native web views inside browser panes (Code-d2o.3).
//!
//! A browser pane used to be an iframe, and most real sites (sign-in pages,
//! GitHub, Google, many dashboards) forbid being framed, so the pane showed
//! blank and sent the user to a window. A native child web view is a real
//! browser surface: framing rules do not apply, plain http dev servers load,
//! and cookies persist between launches in one shared data store.
//!
//! The page draws the pane's frame and tells us where the hole is; the view is
//! laid over the main web view at those coordinates (logical points). Because
//! a native view always sits above the page, the page hides it whenever it
//! would cover something (a dialog, the palette, another tab).
//!
//! Security: the views load only http/https addresses. The capability file
//! grants no `remote.urls`, so a remote origin (anything but the app's own
//! page) gets no IPC, whichever window it sits in.
use std::sync::Mutex;
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};

use crate::browser::web_url;

/// One shared, persistent data store for every pane, so a sign-in in one pane
/// holds in the others and across launches. Fixed bytes: it names the store.
const DATA_STORE: [u8; 16] = *b"beads-browser-v1";

/// Labels of the views this app created. Only these may be moved or closed.
static VIEWS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Pane ids become view labels. Labels allow `a-zA-Z0-9-/:_`; anything else is replaced.
pub(crate) fn view_label(pane_id: &str) -> String {
    let clean: String = pane_id.chars().take(80).map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    format!("bview-{clean}")
}

#[derive(serde::Deserialize, Clone, Copy, Debug)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Bounds {
    /// Sizes the page measured, clamped: a collapsed or off-screen pane must not produce a 0×0 or negative view.
    fn clamped(self) -> Bounds {
        let finite = |v: f64| if v.is_finite() { v } else { 0.0 };
        Bounds { x: finite(self.x).max(0.0), y: finite(self.y).max(0.0), width: finite(self.width).max(1.0), height: finite(self.height).max(1.0) }
    }
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Navigated {
    pane_id: String,
    url: String,
}

fn known(label: &str) -> bool {
    VIEWS.lock().map(|views| views.iter().any(|v| v == label)).unwrap_or(false)
}

fn view(app: &tauri::AppHandle, pane_id: &str) -> Result<tauri::Webview, String> {
    let label = view_label(pane_id);
    if !known(&label) {
        return Err("No browser view for this pane".into());
    }
    app.get_webview(&label).ok_or_else(|| "The browser view is gone".to_string())
}

/// Create the pane's view at `bounds`, or move an existing one there and load `url`.
#[tauri::command]
pub async fn browser_view_open(app: tauri::AppHandle, pane_id: String, url: String, bounds: Bounds) -> Result<(), String> {
    let target = web_url(&url)?;
    let bounds = bounds.clamped();
    let label = view_label(&pane_id);
    if let Some(existing) = app.get_webview(&label) {
        if known(&label) {
            existing.set_position(LogicalPosition::new(bounds.x, bounds.y)).map_err(|e| e.to_string())?;
            existing.set_size(LogicalSize::new(bounds.width, bounds.height)).map_err(|e| e.to_string())?;
            existing.show().map_err(|e| e.to_string())?;
            if existing.url().map(|current| current != target).unwrap_or(true) {
                existing.navigate(target).map_err(|e| e.to_string())?;
            }
            return Ok(());
        }
    }
    let window = app.get_window("main").ok_or("No main window")?;
    let emitter = app.clone();
    let pane = pane_id.clone();
    let builder = WebviewBuilder::new(&label, WebviewUrl::External(target))
        .data_store_identifier(DATA_STORE)
        // Keep the address bar in step with links the user follows; only web addresses may load.
        .on_navigation(move |next| {
            let allowed = matches!(next.scheme(), "http" | "https" | "about" | "blob" | "data");
            if allowed && matches!(next.scheme(), "http" | "https") {
                let _ = emitter.emit("browser-view-navigated", Navigated { pane_id: pane.clone(), url: next.to_string() });
            }
            allowed
        });
    window
        .add_child(builder, LogicalPosition::new(bounds.x, bounds.y), LogicalSize::new(bounds.width, bounds.height))
        .map_err(|e| e.to_string())?;
    if let Ok(mut views) = VIEWS.lock() {
        views.push(label);
    }
    Ok(())
}

/// Move and resize the view to follow its pane.
#[tauri::command]
pub async fn browser_view_bounds(app: tauri::AppHandle, pane_id: String, bounds: Bounds) -> Result<(), String> {
    let view = view(&app, &pane_id)?;
    let bounds = bounds.clamped();
    view.set_position(LogicalPosition::new(bounds.x, bounds.y)).map_err(|e| e.to_string())?;
    view.set_size(LogicalSize::new(bounds.width, bounds.height)).map_err(|e| e.to_string())
}

/// Show or hide the view (hidden while its pane is not on screen or something covers it).
#[tauri::command]
pub async fn browser_view_visible(app: tauri::AppHandle, pane_id: String, visible: bool) -> Result<(), String> {
    let view = view(&app, &pane_id)?;
    if visible { view.show() } else { view.hide() }.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn browser_view_reload(app: tauri::AppHandle, pane_id: String) -> Result<(), String> {
    view(&app, &pane_id)?.reload().map_err(|e| e.to_string())
}

/// Back / forward through the view's own history.
#[tauri::command]
pub async fn browser_view_history(app: tauri::AppHandle, pane_id: String, forward: bool) -> Result<(), String> {
    let script = if forward { "history.forward()" } else { "history.back()" };
    view(&app, &pane_id)?.eval(script).map_err(|e| e.to_string())
}

/// Close the pane's view (pane closed or switched back to the frame).
#[tauri::command]
pub async fn browser_view_close(app: tauri::AppHandle, pane_id: String) -> Result<(), String> {
    let label = view_label(&pane_id);
    if !known(&label) {
        return Ok(());
    }
    if let Ok(mut views) = VIEWS.lock() {
        views.retain(|v| v != &label);
    }
    match app.get_webview(&label) {
        Some(view) => view.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::{view_label, Bounds};

    #[test]
    fn labels_are_safe_and_distinct() {
        assert_eq!(view_label("pane-1"), "bview-pane-1");
        assert_eq!(view_label("a b/c:d"), "bview-a_b_c_d");
        assert_ne!(view_label("x1"), view_label("x2"));
        assert!(view_label(&"z".repeat(500)).len() <= 86);
    }

    #[test]
    fn bounds_never_collapse_or_go_negative() {
        let b = Bounds { x: -4.0, y: f64::NAN, width: 0.0, height: -10.0 }.clamped();
        assert_eq!((b.x, b.y, b.width, b.height), (0.0, 0.0, 1.0, 1.0));
        let ok = Bounds { x: 10.5, y: 20.0, width: 300.0, height: 200.0 }.clamped();
        assert_eq!((ok.x, ok.y, ok.width, ok.height), (10.5, 20.0, 300.0, 200.0));
    }
}
