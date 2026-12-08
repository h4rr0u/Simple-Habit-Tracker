//! Windows desktop shell for Habit Tracker.
//!
//! The native window only becomes visible once the bundled Node server answers
//! the private readiness probe (or the dev server finished loading); otherwise
//! the local `index.html` shows a startup error with an "open log" action.
//!
//! Lifecycle rules:
//! - the sidecar is spawned in a worker thread and probed every 200ms for 30s;
//! - a generation counter serializes every start/stop so stale workers, stale
//!   capability registrations and duplicate sidecars cannot take effect;
//! - shutdown sends `shutdown` on stdin, waits for `Terminated` for a bounded
//!   time and falls back to `force_stop`; the exit handler never holds the lock
//!   while waiting for UI state.

mod sidecar;

use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, OnceLock, mpsc},
    thread,
    time::{Duration, Instant},
};

use tauri::{
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WindowEvent,
    ipc::CapabilityBuilder,
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    tray::{TrayIconBuilder, TrayIconId},
    webview::{NewWindowResponse, PageLoadEvent},
};

/// Tray icon id and window label used everywhere.
const TRAY_ID: &str = "main";
const WINDOW_LABEL: &str = "main";
const PORT_FILE: &str = ".desktop-port";
const READY_TIMEOUT: Duration = Duration::from_secs(30);
const READY_POLL: Duration = Duration::from_millis(200);
/// Must stay just above the sidecar's own `KILL_GRACE_MS` (5s, see
/// `desktop/server.mjs`): the Rust shell only hard-kills after Node had its full
/// graceful window, so a slow-but-successful cleanup is never truncated.
const SHUTDOWN_GRACE: Duration = Duration::from_millis(6_000);
const DEV_PORT: u16 = 3000;

/// UI language; the tray copy lives natively, so the embedded locale files are
/// the single source for `desktop.tray.*` / `desktop.startup.*` strings.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Language {
    Ru,
    En,
}

const LOCALE_RU: &str = include_str!("../../src/locales/ru.json");
const LOCALE_EN: &str = include_str!("../../src/locales/en.json");

fn parse_locale(source: &'static str) -> serde_json::Value {
    serde_json::from_str(source).expect("embedded locale is valid JSON")
}

impl Language {
    fn from_code(code: &str) -> Option<Self> {
        match code {
            "ru" => Some(Self::Ru),
            "en" => Some(Self::En),
            _ => None,
        }
    }

    /// BCP 47 tag used for the local diagnostic page's `<html lang>`.
    fn code(self) -> &'static str {
        match self {
            Self::Ru => "ru",
            Self::En => "en",
        }
    }

    fn locale(self) -> &'static serde_json::Value {
        static RU: OnceLock<serde_json::Value> = OnceLock::new();
        static EN: OnceLock<serde_json::Value> = OnceLock::new();
        match self {
            Self::Ru => RU.get_or_init(|| parse_locale(LOCALE_RU)),
            Self::En => EN.get_or_init(|| parse_locale(LOCALE_EN)),
        }
    }

    /// Looks up a flat locale key, panicking on drift so it fails loudly in dev.
    fn label(self, key: &str) -> &'static str {
        self.locale()
            .get(key)
            .and_then(serde_json::Value::as_str)
            .unwrap_or_else(|| panic!("missing locale key: {key}"))
    }

    fn tray_open(self) -> &'static str {
        self.label("desktop.tray.open")
    }

    fn tray_restart(self) -> &'static str {
        self.label("desktop.tray.restart")
    }

    fn tray_open_data(self) -> &'static str {
        self.label("desktop.tray.openData")
    }

    fn tray_exit(self) -> &'static str {
        self.label("desktop.tray.exit")
    }

    fn bot_error(self) -> &'static str {
        self.label("desktop.tray.botError")
    }

    fn startup_title(self) -> &'static str {
        self.label("desktop.startup.title")
    }

    fn startup_description(self) -> &'static str {
        self.label("desktop.startup.description")
    }

    fn startup_open_log(self) -> &'static str {
        self.label("desktop.startup.openLog")
    }
}

/// Serialized shell state shared with worker and drain threads.
struct Inner {
    /// Bumped on every start/stop; stale callbacks compare and bail out.
    generation: u64,
    sidecar: Option<sidecar::Sidecar>,
    port: Option<u16>,
    /// Fires once the drain thread saw `Terminated` for the current sidecar.
    terminated: Option<mpsc::Receiver<()>>,
    language: Language,
    data_dir: PathBuf,
    log_file: PathBuf,
    /// Set while the local error page is the one that should be displayed.
    startup_error: Option<String>,
}

impl Inner {
    fn new(data_dir: PathBuf) -> Self {
        let log_file = data_dir.join("logs").join("app.log");
        Self {
            generation: 0,
            sidecar: None,
            port: None,
            terminated: None,
            language: Language::Ru,
            data_dir,
            log_file,
            startup_error: None,
        }
    }
}

/// Managed state wrapper so worker threads can share the same mutex.
struct Shell {
    inner: Arc<Mutex<Inner>>,
}

fn lock(inner: &Arc<Mutex<Inner>>) -> MutexGuard<'_, Inner> {
    inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn shell_inner(app: &AppHandle) -> Arc<Mutex<Inner>> {
    app.state::<Shell>().inner.clone()
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    Ok(app.path().config_dir()?.join("HabitTracker"))
}

/* ------------------------------- port file ------------------------------ */

/// Preferred port from the previous successful launch, if well formed.
fn read_previous_port(data_dir: &Path) -> Option<u16> {
    let text = std::fs::read_to_string(data_dir.join(PORT_FILE)).ok()?;
    let port: u16 = text.trim().parse().ok()?;
    (port != 0).then_some(port)
}

/// Best-effort record of the port that actually became ready.
fn write_port_file(data_dir: &Path, port: u16) {
    let _ = std::fs::create_dir_all(data_dir);
    let _ = std::fs::write(data_dir.join(PORT_FILE), port.to_string());
}

/* ------------------------------ window URLs ----------------------------- */

/// URL of an embedded shell asset, matching the Tauri app origin per platform.
fn local_page_url(page: &str) -> tauri::Url {
    #[cfg(windows)]
    let base = "http://tauri.localhost/";
    #[cfg(not(windows))]
    let base = "tauri://localhost/";
    format!("{base}{page}")
        .parse()
        .expect("valid local page url")
}

fn is_local_url(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "http" | "https" => url
            .host_str()
            .is_some_and(|host| host.eq_ignore_ascii_case("tauri.localhost")),
        _ => false,
    }
}

fn is_loopback(host: &str) -> bool {
    host.eq_ignore_ascii_case("127.0.0.1") || host.eq_ignore_ascii_case("localhost")
}

/// `true` when the URL is the currently allowed server (or dev) origin.
fn is_allowed_web_url(url: &tauri::Url, port: Option<u16>) -> bool {
    if url.scheme() != "http" && url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if !is_loopback(host) {
        return false;
    }
    match port {
        Some(port) => url.port() == Some(port),
        None => false,
    }
}

/// Opens an external HTTP(S) URL in the user's browser, off the UI thread.
fn open_external(app: &AppHandle, url: tauri::Url) {
    use tauri_plugin_opener::OpenerExt;
    let app = app.clone();
    thread::spawn(move || {
        let _ = app.opener().open_url(url.to_string(), None::<String>);
    });
}

fn open_path(app: &AppHandle, path: &Path) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<String>)
        .map_err(|error| error.to_string())
}

/* ---------------------------- window creation --------------------------- */

fn dev_url(app: &AppHandle) -> tauri::Url {
    app.config().build.dev_url.clone().unwrap_or_else(|| {
        format!("http://127.0.0.1:{DEV_PORT}")
            .parse()
            .expect("valid dev url")
    })
}

/// Builds the hidden main window from config so navigation and page-load
/// handlers exist before the first document is loaded.
fn build_main_window(
    app: &AppHandle,
    inner: &Arc<Mutex<Inner>>,
) -> Result<tauri::WebviewWindow, Box<dyn std::error::Error>> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == WINDOW_LABEL)
        .cloned()
        .ok_or("main window configuration is missing")?;
    config.visible = false;
    if tauri::is_dev() {
        config.url = WebviewUrl::External(dev_url(app));
    }

    let nav_app = app.clone();
    let nav_inner = inner.clone();
    let new_window_app = app.clone();
    let page_inner = inner.clone();

    let window = tauri::WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(move |url| {
            if is_local_url(url) {
                return true;
            }
            let allowed = is_allowed_web_url(url, lock(&nav_inner).port)
                || (tauri::is_dev() && is_allowed_web_url(url, Some(DEV_PORT)));
            if allowed {
                return true;
            }
            let loopback = url.host_str().is_some_and(is_loopback);
            if !loopback && (url.scheme() == "http" || url.scheme() == "https") {
                open_external(&nav_app, url.clone());
            }
            false
        })
        .on_new_window(move |url, _features| {
            if url.scheme() == "http" || url.scheme() == "https" {
                if !url.host_str().is_some_and(is_loopback) {
                    open_external(&new_window_app, url);
                }
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            let url = payload.url().clone();
            let startup_error = if is_local_url(&url) {
                lock(&page_inner).startup_error.clone()
            } else {
                None
            };
            if let Some(payload) = startup_error {
                let _ = window.eval(format!(
                    "window.__habitStartupError && window.__habitStartupError({payload});"
                ));
                let _ = window.show();
                let _ = window.set_focus();
                return;
            }
            let show = {
                let state = lock(&page_inner);
                is_allowed_web_url(&url, state.port)
                    || (tauri::is_dev() && is_allowed_web_url(&url, Some(DEV_PORT)))
            };
            if show {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .build()?;

    let hide_on_close = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            // Windows-native close hides to the tray instead of quitting.
            api.prevent_close();
            let _ = hide_on_close.hide();
        }
    });

    Ok(window)
}

/// Last-resort visible window used when the configured main window cannot be
/// created (bad config, missing webview, resource problem). Shows the local
/// diagnostic page so the failure is never silent.
fn build_fallback_window(
    app: &AppHandle,
    inner: &Arc<Mutex<Inner>>,
) -> Result<tauri::WebviewWindow, Box<dyn std::error::Error>> {
    let page_inner = inner.clone();
    let window = tauri::WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App(PathBuf::from("index.html")),
    )
    .title("Habit Tracker")
    .inner_size(720.0, 480.0)
    .visible(false)
    .on_page_load(move |window, payload| {
        if payload.event() != PageLoadEvent::Finished {
            return;
        }
        if let Some(payload) = lock(&page_inner).startup_error.clone() {
            let _ = window.eval(format!(
                "window.__habitStartupError && window.__habitStartupError({payload});"
            ));
            let _ = window.show();
            let _ = window.set_focus();
        }
    })
    .build()?;
    let hide_on_close = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = hide_on_close.hide();
        }
    });
    Ok(window)
}

/* -------------------------------- tray ---------------------------------- */

fn tray_menu(app: &AppHandle, language: Language) -> tauri::Result<Menu<tauri::Wry>> {
    let open = MenuItem::with_id(app, "tray-open", language.tray_open(), true, None::<&str>)?;
    let restart = MenuItem::with_id(
        app,
        "tray-restart",
        language.tray_restart(),
        true,
        None::<&str>,
    )?;
    let open_data = MenuItem::with_id(
        app,
        "tray-open-data",
        language.tray_open_data(),
        true,
        None::<&str>,
    )?;
    let exit = MenuItem::with_id(app, "tray-exit", language.tray_exit(), true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    Menu::with_items(app, &[&open, &restart, &open_data, &separator, &exit])
}

fn build_tray(
    app: &AppHandle,
    language: Language,
) -> tauri::Result<tauri::tray::TrayIcon<tauri::Wry>> {
    let menu = tray_menu(app, language)?;
    let mut builder: TrayIconBuilder<tauri::Wry> = TrayIconBuilder::with_id(TRAY_ID);
    builder = builder
        .menu(&menu)
        .tooltip("Habit Tracker")
        .show_menu_on_left_click(true)
        .on_menu_event(handle_tray_menu);
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)
}

fn apply_language(app: &AppHandle, language: Language) {
    let Some(tray) = app.tray_by_id(&TrayIconId::new(TRAY_ID)) else {
        return;
    };
    if let Ok(menu) = tray_menu(app, language) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn handle_tray_menu(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "tray-open" => show_main(app),
        "tray-restart" => restart_app(app),
        "tray-open-data" => {
            let inner = shell_inner(app);
            let dir = lock(&inner).data_dir.clone();
            let _ = open_path(app, &dir);
        }
        "tray-exit" => app.exit(0),
        _ => {}
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/* ------------------------------ lifecycle ------------------------------- */

fn startup_error_payload(language: Language) -> String {
    serde_json::json!({
        "lang": language.code(),
        "title": language.startup_title(),
        "description": language.startup_description(),
        "openLog": language.startup_open_log(),
    })
    .to_string()
}

/// Registers the exact-origin ACL for the current server port.
///
/// Capabilities stay for the process, so the identifier is generation-scoped
/// and the commands also re-validate the live webview URL.
fn add_web_capability(app: &AppHandle, port: u16, generation: u64) {
    let capability = CapabilityBuilder::new(format!("web-{port}-{generation}"))
        .window(WINDOW_LABEL)
        .local(false)
        .remote(format!("http://127.0.0.1:{port}"))
        .permission("core:default")
        .permission("allow-desktop-autostart")
        .permission("allow-desktop-restart")
        .permission("allow-desktop-language")
        .permission("updater:default")
        .permission("process:allow-restart");
    if let Err(error) = app.add_capability(capability) {
        log::error!("failed to register web capability: {error}");
    }
}

fn enter_error_state(app: &AppHandle, inner: &Arc<Mutex<Inner>>, generation: u64) {
    let (payload, log_file) = {
        let mut state = lock(inner);
        if state.generation != generation {
            return;
        }
        state.port = None;
        let payload = startup_error_payload(state.language);
        state.startup_error = Some(payload.clone());
        (payload, state.log_file.clone())
    };
    log::error!("desktop startup failed; see {}", log_file.display());
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.navigate(local_page_url("index.html"));
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit("desktop-startup-failed", payload);
}

fn report_bot_error(app: &AppHandle, inner: &Arc<Mutex<Inner>>, generation: u64) {
    let language = {
        let state = lock(inner);
        if state.generation != generation {
            return;
        }
        state.language
    };
    log::error!("[sidecar] {}", language.bot_error());
    let _ = app.emit("desktop-bot-error", language.bot_error());
    if let Some(tray) = app.tray_by_id(&TrayIconId::new(TRAY_ID)) {
        let _ = tray.set_tooltip(Some(language.bot_error()));
    }
}

/// Drains command events for one sidecar generation.
fn spawn_drain(
    app: AppHandle,
    inner: Arc<Mutex<Inner>>,
    generation: u64,
    terminated: mpsc::Sender<()>,
    mut rx: tauri::async_runtime::Receiver<tauri_plugin_shell::process::CommandEvent>,
) {
    thread::spawn(move || {
        use tauri_plugin_shell::process::CommandEvent;
        while let Some(event) = rx.blocking_recv() {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    if line.trim() == "HABIT_EVENT bot_error" {
                        report_bot_error(&app, &inner, generation);
                    }
                }
                CommandEvent::Stderr(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    let line = line.trim();
                    if !line.is_empty() {
                        log::warn!("[sidecar] {line}");
                    }
                }
                CommandEvent::Error(message) => log::error!("[sidecar] {message}"),
                CommandEvent::Terminated(payload) => {
                    let _ = terminated.send(());
                    let unexpected = {
                        let mut state = lock(&inner);
                        if state.generation != generation {
                            false
                        } else {
                            let was_running = state.sidecar.take().is_some();
                            state.port = None;
                            was_running
                        }
                    };
                    if unexpected {
                        log::error!("[sidecar] exited unexpectedly (code {:?})", payload.code);
                        enter_error_state(&app, &inner, generation);
                    }
                    break;
                }
                _ => {}
            }
        }
    });
}

/// Spawns the sidecar and blocks until it is ready or the timeout expires.
fn run_startup(
    app: AppHandle,
    inner: Arc<Mutex<Inner>>,
    generation: u64,
    resource_dir: PathBuf,
    data_dir: PathBuf,
    preferred_port: Option<u16>,
) {
    thread::spawn(move || {
        let spawned = sidecar::spawn(&app, &resource_dir, &data_dir, preferred_port);
        let (sidecar, rx) = match spawned {
            Ok(pair) => pair,
            Err(error) => {
                log::error!("failed to spawn desktop server: {error}");
                enter_error_state(&app, &inner, generation);
                return;
            }
        };

        let port = sidecar.port;
        log::info!(
            "desktop server listening on 127.0.0.1:{port} (pid {})",
            sidecar.pid()
        );
        let (terminated_tx, terminated_rx) = mpsc::channel();
        {
            let mut state = lock(&inner);
            if state.generation != generation || state.sidecar.is_some() {
                drop(state);
                sidecar.force_stop();
                return;
            }
            state.port = Some(port);
            state.sidecar = Some(sidecar);
            state.terminated = Some(terminated_rx);
        }

        spawn_drain(app.clone(), inner.clone(), generation, terminated_tx, rx);

        let deadline = Instant::now() + READY_TIMEOUT;
        let ready = loop {
            let probe = {
                let state = lock(&inner);
                if state.generation != generation {
                    return;
                }
                state.sidecar.as_ref().is_some_and(sidecar::Sidecar::ready)
            };
            if probe {
                break true;
            }
            if Instant::now() >= deadline {
                break false;
            }
            thread::sleep(READY_POLL);
        };

        if !ready {
            enter_error_state(&app, &inner, generation);
            return;
        }

        let still_current = {
            let mut state = lock(&inner);
            if state.generation == generation {
                state.startup_error = None;
                true
            } else {
                false
            }
        };
        if !still_current {
            return;
        }

        add_web_capability(&app, port, generation);
        write_port_file(&data_dir, port);

        if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
            let _ = window.hide();
            if let Ok(url) = format!("http://127.0.0.1:{port}/").parse() {
                let _ = window.navigate(url);
            }
        }
    });
}

/// Starts (or restarts) the server for a new generation.
fn start_server(app: &AppHandle, inner: &Arc<Mutex<Inner>>) {
    let (generation, data_dir) = {
        let mut state = lock(inner);
        if state.sidecar.is_some() {
            return;
        }
        state.generation = state.generation.wrapping_add(1);
        state.port = None;
        state.startup_error = None;
        (state.generation, state.data_dir.clone())
    };
    let preferred = read_previous_port(&data_dir);
    let resource_dir = match app.path().resource_dir() {
        Ok(dir) => dir,
        Err(error) => {
            log::error!("failed to resolve resource dir: {error}");
            enter_error_state(app, inner, generation);
            return;
        }
    };
    run_startup(
        app.clone(),
        inner.clone(),
        generation,
        resource_dir,
        data_dir,
        preferred,
    );
}

/// Stops the sidecar: stdin shutdown, bounded wait for `Terminated`, then a
/// hard stop. Never holds the lock while waiting.
fn stop_sidecar(inner: &Arc<Mutex<Inner>>) {
    let (sidecar, terminated) = {
        let mut state = lock(inner);
        state.generation = state.generation.wrapping_add(1);
        state.port = None;
        state.startup_error = None;
        (state.sidecar.take(), state.terminated.take())
    };
    let Some(mut sidecar) = sidecar else {
        return;
    };
    sidecar.request_shutdown();
    let graceful = match terminated {
        Some(terminated) => matches!(
            terminated.recv_timeout(SHUTDOWN_GRACE),
            Ok(()) | Err(mpsc::RecvTimeoutError::Disconnected)
        ),
        None => false,
    };
    if !graceful {
        sidecar.force_stop();
    }
}

fn restart_app_async(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        stop_sidecar(&shell_inner(&app));
        app.restart();
    });
}

/// Same restart path used by the tray and `desktop_restart`.
fn restart_app(app: &AppHandle) {
    restart_app_async(app);
}

/* ------------------------------- commands ------------------------------- */

/// Re-validates the caller's live URL because capabilities added for an older
/// port stay registered for the whole process.
fn require_web_origin(
    window: &tauri::WebviewWindow,
    inner: &Arc<Mutex<Inner>>,
) -> Result<(), String> {
    let url = window.url().map_err(|error| error.to_string())?;
    let port = lock(inner).port;
    let allowed = is_allowed_web_url(&url, port)
        || (tauri::is_dev() && is_allowed_web_url(&url, Some(DEV_PORT)));
    if allowed {
        Ok(())
    } else {
        Err(format!("command not allowed for origin {url}"))
    }
}

#[tauri::command]
async fn desktop_autostart(
    app: AppHandle,
    window: tauri::WebviewWindow,
    enabled: Option<bool>,
) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    require_web_origin(&window, &shell_inner(&app))?;
    let manager = app.autolaunch();
    if let Some(enabled) = enabled {
        if enabled {
            manager.enable().map_err(|error| error.to_string())?;
        } else {
            manager.disable().map_err(|error| error.to_string())?;
        }
    }
    manager.is_enabled().map_err(|error| error.to_string())
}

#[tauri::command]
fn desktop_restart(app: AppHandle, window: tauri::WebviewWindow) -> Result<bool, String> {
    require_web_origin(&window, &shell_inner(&app))?;
    restart_app(&app);
    Ok(true)
}

#[tauri::command]
fn desktop_language(
    app: AppHandle,
    window: tauri::WebviewWindow,
    language: String,
) -> Result<(), String> {
    require_web_origin(&window, &shell_inner(&app))?;
    let parsed = Language::from_code(&language)
        .ok_or_else(|| format!("unsupported language: {language}"))?;
    let inner = shell_inner(&app);
    lock(&inner).language = parsed;
    apply_language(&app, parsed);
    Ok(())
}

#[tauri::command]
fn desktop_open_log(app: AppHandle) -> Result<(), String> {
    let inner = shell_inner(&app);
    let log_file = lock(&inner).log_file.clone();
    if !log_file.exists() {
        if let Some(parent) = log_file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(&log_file, b"");
    }
    open_path(&app, &log_file)
}

/* --------------------------------- run ---------------------------------- */

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // First plugin: a second launch hands off before any webview exists.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_main(app);
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("HabitTrackerDesktop")
                .build(),
        )
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            desktop_autostart,
            desktop_restart,
            desktop_language,
            desktop_open_log
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            // A broken data dir must not abort startup: fall back to a temp dir
            // so the diagnostic window can still explain what went wrong.
            let dir = data_dir(&handle).unwrap_or_else(|error| {
                log::error!("failed to resolve data dir: {error}");
                std::env::temp_dir().join("HabitTracker")
            });
            let inner = Arc::new(Mutex::new(Inner::new(dir)));
            app.manage(Shell {
                inner: inner.clone(),
            });

            if tauri::is_dev() {
                // Dev: the Next dev server is the allowed origin; no Node sidecar.
                add_web_capability(&handle, DEV_PORT, 0);
            }

            // Window and tray failures degrade to the local error page instead
            // of panicking inside setup, which would leave no UI at all.
            if let Err(error) = build_main_window(&handle, &inner) {
                log::error!("failed to create main window: {error}");
                if let Err(fallback_error) = build_fallback_window(&handle, &inner) {
                    log::error!("failed to create fallback window: {fallback_error}");
                }
                let generation = lock(&inner).generation;
                enter_error_state(&handle, &inner, generation);
            }
            if let Err(error) = build_tray(&handle, Language::Ru) {
                log::error!("failed to create tray icon: {error}");
            }

            if !tauri::is_dev() {
                start_server(&handle, &inner);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    // State is registered inside `setup`, which runs on the first `Ready`
    // event of the loop below, so it must be looked up lazily.
    app.run(|app_handle, event| {
        if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
            let inner = match app_handle.try_state::<Shell>() {
                Some(shell) => shell.inner.clone(),
                None => return,
            };
            // Idempotent: the second call finds no sidecar and returns at once.
            stop_sidecar(&inner);
        }
    });
}
