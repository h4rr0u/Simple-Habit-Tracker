//! Node sidecar lifecycle for the Windows desktop shell.
//!
//! The web server runs as a `node` sidecar bound to `127.0.0.1` on a random
//! loopback port. Startup is gated on a bounded HTTP probe; the caller (UI
//! worker) owns the 30s / 200ms polling loop and calls [`Sidecar::ready`].

use std::error::Error;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri::async_runtime::Receiver;
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};

/// Request header carrying the per-launch startup token.
const PROBE_HEADER: &str = "x-habit-desktop-probe";
/// Response header the server sets once it is serving traffic.
const READY_HEADER: &str = "x-habit-desktop-ready";
/// Upper bound for one probe (connect + write + read).
const PROBE_TIMEOUT: Duration = Duration::from_millis(200);

/// A live sidecar process plus the state needed to probe and stop it.
pub(crate) struct Sidecar {
    /// Loopback port the server was told to bind.
    pub port: u16,
    token: String,
    child: Option<CommandChild>,
}

impl Sidecar {
    /// One bounded blocking HTTP probe against `/`.
    ///
    /// Returns `true` only for an HTTP 200 whose response carries
    /// `x-habit-desktop-ready: 1` (header name compared case-insensitively).
    pub(crate) fn ready(&self) -> bool {
        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        let mut stream = match TcpStream::connect_timeout(&addr, PROBE_TIMEOUT) {
            Ok(stream) => stream,
            Err(_) => return false,
        };
        let _ = stream.set_read_timeout(Some(PROBE_TIMEOUT));
        let _ = stream.set_write_timeout(Some(PROBE_TIMEOUT));

        let request = format!(
            "GET / HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{}: {}\r\nConnection: close\r\n\r\n",
            self.port, PROBE_HEADER, self.token
        );
        if stream.write_all(request.as_bytes()).is_err() {
            return false;
        }

        let mut raw = Vec::new();
        let mut buf = [0u8; 1024];
        loop {
            match stream.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    raw.extend_from_slice(&buf[..n]);
                    if raw.len() >= 8192 {
                        break;
                    }
                }
                // A timeout still leaves whatever headers already arrived.
                Err(_) => break,
            }
        }
        is_ready_response(&raw)
    }

    /// OS process id of the spawned `node` process.
    pub(crate) fn pid(&self) -> u32 {
        self.child.as_ref().map(CommandChild::pid).unwrap_or(0)
    }

    /// Asks the server to exit gracefully over stdin.
    pub(crate) fn request_shutdown(&mut self) {
        if let Some(child) = self.child.as_mut() {
            let _ = child.write(b"shutdown\n");
        }
    }

    /// Kills the whole process tree. Used when graceful shutdown times out.
    pub(crate) fn force_stop(mut self) {
        let Some(child) = self.child.take() else {
            return;
        };

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW keeps the console helper invisible.
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let pid = child.pid().to_string();
            let status = std::process::Command::new("taskkill.exe")
                .args(["/PID", pid.as_str(), "/T", "/F"])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            if matches!(status, Ok(status) if status.success()) {
                return;
            }
        }

        let _ = child.kill();
    }
}

/// Spawns `resources/server.mjs` through the `node` sidecar.
///
/// Returns the handle and the raw command event stream; the caller drains the
/// stream and is responsible for readiness polling and shutdown sequencing.
pub(crate) fn spawn(
    app: &tauri::AppHandle,
    resource_dir: &Path,
    data_dir: &Path,
    previous_port: Option<u16>,
) -> Result<(Sidecar, Receiver<CommandEvent>), Box<dyn Error>> {
    let port = select_port(previous_port)?;
    let token = generate_token()?;
    // Node 22 cannot start from an extended-length (`\\?\`) directory: its
    // main-module resolution splits the drive root into a bogus `C:` path and
    // fails with `EISDIR: illegal operation on a directory, lstat 'C:'`.
    // Tauri hands out `resource_dir()` already canonicalized, which is always
    // verbatim on Windows, so both paths below are handed to Node in ordinary
    // DOS form. The entry point stays relative to keep the argument free of
    // spaces/Unicode issues.
    let dir = node_compatible_path(&resource_dir.join("resources"));

    let mut command = app
        .shell()
        .sidecar("node")?
        .args(["server.mjs"])
        .current_dir(&dir)
        .env("HABIT_DATA_DIR", node_compatible_path(data_dir))
        .env("PORT", port.to_string())
        .env("NODE_ENV", "production")
        .env("HABIT_DESKTOP_STARTUP_TOKEN", &token);
    if let Some(legacy) = legacy_data_dir() {
        command = command.env("HABIT_LEGACY_DATA_DIR", node_compatible_path(&legacy));
    }

    let (rx, child) = command.spawn()?;
    Ok((
        Sidecar {
            port,
            token,
            child: Some(child),
        },
        rx,
    ))
}

/// Reuses `preferred` only when it is verified free, otherwise takes a random
/// loopback port. The listener is always dropped so `node` can bind it.
fn select_port(preferred: Option<u16>) -> std::io::Result<u16> {
    if let Some(port) = preferred {
        if port != 0 {
            if let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) {
                let port = listener.local_addr()?.port();
                drop(listener);
                return Ok(port);
            }
        }
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

/// 32 bytes from the OS CSPRNG, hex encoded.
fn generate_token() -> std::io::Result<String> {
    let mut bytes = [0u8; 32];
    // `getrandom`'s error is deliberately not a `std::error::Error`; surface it
    // as an I/O error so callers keep a single error type.
    getrandom::fill(&mut bytes).map_err(|e| std::io::Error::other(e.to_string()))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Data directory of a legacy install, when the shell was launched from a
/// directory that has one. Never fatal.
fn legacy_data_dir() -> Option<PathBuf> {
    let candidate = std::env::current_dir().ok()?.join("data");
    candidate.is_dir().then_some(candidate)
}

/// Rewrites a Windows extended-length path (`\\?\C:\...`, `\\?\UNC\...`) into
/// ordinary DOS form so Node can use it.
///
/// Node 22 is passed these paths as its working directory and its data root.
/// Given a verbatim directory it resolves the entry point against `C:` rather
/// than `C:\` and aborts with
/// `EISDIR: illegal operation on a directory, lstat 'C:'`. Tauri's
/// `app.path().resource_dir()` canonicalizes the path, so on Windows it is
/// always verbatim and always needs this rewrite. Anything that cannot be
/// expressed as a DOS path (volume GUIDs, device namespaces) is returned
/// untouched — those installs were already broken before this rewrite.
#[cfg(windows)]
fn node_compatible_path(path: &Path) -> PathBuf {
    use std::ffi::OsString;
    use std::path::{Component, Prefix};

    let mut components = path.components();
    let Some(Component::Prefix(prefix)) = components.next() else {
        return path.to_path_buf();
    };

    // Drive and share names stay `OsStr`, so Unicode survives the rewrite.
    let mut head = OsString::new();
    match prefix.kind() {
        Prefix::VerbatimDisk(drive) => {
            head.push(format!("{}:\\", drive as char));
        }
        Prefix::VerbatimUNC(server, share) => {
            head.push(r"\\");
            head.push(server);
            head.push(r"\");
            head.push(share);
        }
        _ => return path.to_path_buf(),
    }

    let mut normal = PathBuf::from(head);
    for component in components {
        if !matches!(component, Component::RootDir) {
            normal.push(component.as_os_str());
        }
    }
    normal
}

/// Paths reach Node as ordinary platform paths; only Windows spells some of
/// them in a form Node cannot start from.
#[cfg(not(windows))]
fn node_compatible_path(path: &Path) -> PathBuf {
    path.to_path_buf()
}

/// Status line must be HTTP 200 and the ready header must be exactly `1`.
fn is_ready_response(raw: &[u8]) -> bool {
    let text = String::from_utf8_lossy(raw);
    let head = text.split("\r\n\r\n").next().unwrap_or_default();
    let mut lines = head.split("\r\n");

    let status_ok = lines.next().is_some_and(|line| {
        let mut parts = line.split_whitespace();
        let version_ok = parts.next().is_some_and(|v| v.starts_with("HTTP/"));
        version_ok && parts.next() == Some("200")
    });
    if !status_ok {
        return false;
    }

    lines.any(|line| {
        line.split_once(':').is_some_and(|(name, value)| {
            name.trim().eq_ignore_ascii_case(READY_HEADER) && value.trim() == "1"
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ready_response_accepts_status_and_header() {
        let raw = b"HTTP/1.1 200 OK\r\nX-Habit-Desktop-Ready: 1\r\n\r\n{}";
        assert!(is_ready_response(raw));
    }

    #[test]
    fn ready_response_rejects_wrong_status_or_missing_header() {
        assert!(!is_ready_response(
            b"HTTP/1.1 503 Busy\r\nx-habit-desktop-ready: 1\r\n\r\n"
        ));
        assert!(!is_ready_response(
            b"HTTP/1.1 200 OK\r\ncontent-type: text/html\r\n\r\n"
        ));
        assert!(!is_ready_response(
            b"HTTP/1.1 200 OK\r\nx-habit-desktop-ready: 0\r\n\r\n"
        ));
        assert!(!is_ready_response(b""));
    }

    #[test]
    fn selected_port_is_bindable_and_ignores_busy_preferred() {
        let held = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let busy = held.local_addr().unwrap().port();

        let port = select_port(Some(busy)).unwrap();
        assert_ne!(port, busy);
        TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap();

        let probe = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let free = probe.local_addr().unwrap().port();
        drop(probe);
        drop(held);
        assert_eq!(select_port(Some(free)).unwrap(), free);
    }

    /// A verbatim path with a space and Unicode, as Tauri's canonicalized
    /// `resource_dir()` would produce for `C:\Program Files\Ứng dụng\resources`.
    #[cfg(windows)]
    #[test]
    fn node_path_strips_verbatim_disk_prefix() {
        let verbatim = Path::new(r"\\?\C:\Program Files\Ứng dụng\resources");
        let normal = node_compatible_path(verbatim);

        assert_eq!(normal, Path::new(r"C:\Program Files\Ứng dụng\resources"));
        assert!(!normal.to_string_lossy().contains(r"\\?\"));
        // Trailing separator forms and drive roots stay valid DOS paths.
        assert_eq!(
            node_compatible_path(Path::new(r"\\?\C:\")),
            Path::new(r"C:\")
        );
        assert_eq!(
            node_compatible_path(Path::new(r"\\?\C:\Habit Tracker\")),
            Path::new(r"C:\Habit Tracker\")
        );
        // Already ordinary paths are left alone, so the rewrite is idempotent.
        assert_eq!(node_compatible_path(&normal), normal);
        assert_eq!(
            node_compatible_path(Path::new(r"C:\plain\path")),
            Path::new(r"C:\plain\path")
        );
    }

    #[cfg(windows)]
    #[test]
    fn node_path_maps_verbatim_unc_to_unc() {
        let verbatim = Path::new(r"\\?\UNC\server\share\Habit Tracker");
        assert_eq!(
            node_compatible_path(verbatim),
            Path::new(r"\\server\share\Habit Tracker")
        );
    }
}
