/**
 * Desktop in-app updater.
 *
 * The Tauri updater/process plugins are imported lazily so the web bundle never
 * pulls them in: in a plain browser `window.__TAURI__` is missing and both
 * helpers resolve without importing anything real.
 */

import type { DownloadEvent } from "@tauri-apps/plugin-updater";

/** True inside the packaged desktop shell. */
function isDesktop(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as { __TAURI__?: unknown }).__TAURI__);
}

/** Result of a desktop update check. */
export interface DesktopUpdateCheck {
  available: boolean;
  version?: string;
}

/**
 * Checks the configured endpoint for a newer release.
 * Browser deployments resolve to "no update" without touching the plugins.
 */
export async function checkForDesktopUpdate(): Promise<DesktopUpdateCheck> {
  if (!isDesktop()) return { available: false };

  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return { available: false };

  const version = update.version;
  // Release the resource: the caller only needs the version, not the handle.
  try {
    await update.close();
  } catch {
    // Closing is best-effort; a failure must not hide a real update.
  }
  return { available: true, version };
}

/**
 * Downloads and installs the advertised update, reporting download progress,
 * then relaunches. Errors propagate so the caller can toast them.
 */
export async function performDesktopUpdate(
  onProgress?: (pct: number) => void,
  expectedVersion?: string,
): Promise<void> {
  if (!isDesktop()) return;

  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return;

  // The caller already advertised a version: abort if it changed since then.
  if (expectedVersion != null && update.version !== expectedVersion) {
    try {
      await update.close();
    } catch {
      // Closing is best-effort; the abort below is what matters.
    }
    throw new Error("Advertised update version changed since the check");
  }

  let downloaded = 0;
  let total = 0;
  await update.downloadAndInstall((event: DownloadEvent) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      if (total > 0) {
        onProgress?.(Math.min(100, Math.round((downloaded / total) * 100)));
      }
    } else if (event.event === "Finished") {
      onProgress?.(100);
    }
  });

  // On Windows the installer exits the app; elsewhere relaunch to run the new build.
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}