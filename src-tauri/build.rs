fn main() {
    // App commands get `allow-$command` / `deny-$command` permissions generated
    // from this manifest, so the runtime capabilities can reference them.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&[
                "desktop_autostart",
                "desktop_restart",
                "desktop_language",
                "desktop_open_log",
            ]))
            .windows_attributes(
                tauri_build::WindowsAttributes::new().window_icon_path("icons/icon.ico"),
            ),
    )
    .expect("failed to run tauri-build");
}
