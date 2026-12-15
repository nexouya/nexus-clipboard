//! Window management.
//!
//! Two surfaces exist:
//! - **main** — the full application: history, collections, settings.
//! - **launcher** — a frameless, always-on-top quick-picker summoned by the
//!   global hotkey. It is created once and then shown/hidden, because creating
//!   a webview takes ~100 ms and the launcher must feel instant.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::app::state::AppState;
use crate::error::{Error, Result};

pub const MAIN: &str = "main";
pub const LAUNCHER: &str = "launcher";

/// Launcher dimensions. Wide enough for a preview pane, short enough to feel
/// like an overlay rather than a window.
const LAUNCHER_W: f64 = 780.0;
const LAUNCHER_H: f64 = 520.0;

/// WebView2 paints this underneath the page before its first frame. Applying
/// it to the native window too prevents a contrasting strip during DPI changes.
fn launcher_background(app: &AppHandle) -> tauri::window::Color {
    let settings = app.try_state::<std::sync::Arc<AppState>>()
        .map(|state| state.settings())
        .unwrap_or_default();
    let dark = match settings.theme {
        crate::config::Theme::Dark => true,
        crate::config::Theme::Light => false,
        crate::config::Theme::System => !matches!(
            app.get_webview_window(MAIN).and_then(|main| main.theme().ok()),
            Some(tauri::Theme::Light)
        ),
    };
    let [r, g, b] = super::launcher_surface::rgb(&settings.accent, dark);
    tauri::window::Color(r, g, b, 255)
}

/// Windows 11 can clip the outer corners without drawing a system-colored
/// outline. Earlier DWM versions may reject either attribute; the underlying
/// opaque, shadowless client must remain usable with square corners there.
#[cfg(windows)]
fn configure_launcher_frame(window: &tauri::WebviewWindow) {
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    };

    let Ok(hwnd) = window.hwnd() else { return };
    let border = DWMWA_COLOR_NONE;
    let corners = DWMWCP_ROUND;
    // SAFETY: hwnd is the live top-level launcher. Each synchronous DWM call
    // receives a pointer and size for the exact attribute type it expects.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            std::ptr::from_ref(&border).cast(),
            std::mem::size_of_val(&border) as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            std::ptr::from_ref(&corners).cast(),
            std::mem::size_of_val(&corners) as u32,
        );
    }
}

/// Create the launcher window up front, hidden.
pub fn create_launcher(app: &AppHandle) -> Result<()> {
    if app.get_webview_window(LAUNCHER).is_some() {
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(app, LAUNCHER, WebviewUrl::App("index.html?view=launcher".into()))
        .title("Nexus")
        .inner_size(LAUNCHER_W, LAUNCHER_H)
        .min_inner_size(560.0, 360.0)
        .resizable(false)
        .decorations(false)
        // Tao's undecorated shadow reserves native frame insets on both
        // sides and the bottom. CSS cannot paint this non-client area.
        .shadow(false)
        .transparent(false)
        .background_color(launcher_background(app))
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .visible(false)
        .build()?;

    #[cfg(windows)]
    configure_launcher_frame(&window);

    // Closing the launcher with Esc or the window chrome should hide it, not
    // destroy it — rebuilding costs the responsiveness we are protecting.
    let handle = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            hide_launcher(&handle);
        }
    });

    Ok(())
}

/// Show the launcher, remembering which window to paste back into.
pub fn show_launcher(app: &AppHandle) -> Result<()> {
    // Capture the target *before* our window takes focus.
    if let Some(state) = app.try_state::<std::sync::Arc<AppState>>() {
        let info = crate::infra::platform::foreground_window();
        state.remember_focus(info.hwnd);
    }

    create_launcher(app)?;
    let window = app
        .get_webview_window(LAUNCHER)
        .ok_or_else(|| Error::other("launcher window is missing"))?;

    // The hidden webview is reused even after a theme or palette switch.
    // On old WebView2 versions updating the fallback may be unsupported.
    #[cfg(windows)]
    if let Err(error) = window.set_background_color(Some(launcher_background(app))) {
        tracing::debug!(?error, "could not refresh picker underpaint");
    }
    position_launcher(app, &window)?;
    window.show()?;
    window.set_focus()?;
    // Tell the UI to reset its search box and selection.
    let _ = tauri::Emitter::emit(app, crate::ipc::events::HOTKEY, "launcher");

    Ok(())
}

/// Toggle: a second press of the hotkey dismisses the launcher.
pub fn toggle_launcher(app: &AppHandle) -> Result<()> {
    if let Some(window) = app.get_webview_window(LAUNCHER) {
        if window.is_visible().unwrap_or(false) {
            hide_launcher(app);
            return Ok(());
        }
    }
    show_launcher(app)
}

pub fn hide_launcher(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LAUNCHER) {
        let _ = window.hide();
    }
}

fn position_launcher(app: &AppHandle, window: &tauri::WebviewWindow) -> Result<()> {
    let follow_cursor = app
        .try_state::<std::sync::Arc<AppState>>()
        .map(|s| s.settings().launcher_follows_cursor)
        .unwrap_or(false);

    // Both cursor_position and monitor work areas are physical pixels. Use
    // the monitor under the pointer, not the launcher's previous display.
    let cursor = window.cursor_position().ok();
    let monitor = cursor.and_then(|p| window.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        window.center()?;
        return Ok(());
    };
    let area = monitor.work_area();
    let (x, y, width, height) = super::placement::launcher_bounds(
        (area.position.x, area.position.y, area.size.width, area.size.height),
        (LAUNCHER_W, LAUNCHER_H),
        monitor.scale_factor(),
        cursor.filter(|_| follow_cursor).map(|p| (p.x, p.y)),
    );
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    window.set_size(tauri::PhysicalSize::new(width, height))?;
    Ok(())
}

/// Bring the main window up, creating it if the user closed it earlier.
pub fn show_main(app: &AppHandle) -> Result<()> {
    if let Some(window) = app.get_webview_window(MAIN) {
        window.show()?;
        window.unminimize()?;
        window.set_focus()?;
        return Ok(());
    }

    WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Nexus Clipboard")
        .inner_size(1180.0, 760.0)
        .min_inner_size(880.0, 560.0)
        .center()
        .decorations(true)
        .build()?;

    Ok(())
}

/// Open the main window on a particular route (used by the tray menu).
pub fn show_main_at(app: &AppHandle, route: &str) -> Result<()> {
    show_main(app)?;
    let _ = tauri::Emitter::emit(app, "navigate", route);
    Ok(())
}
