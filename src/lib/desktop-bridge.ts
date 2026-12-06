/**
 * Typed, optional bridge to the Tauri shell.
 *
 * In a plain browser `window.__TAURI__` is absent: every helper resolves to
 * `null` and callers keep their existing HTTP behaviour. IPC failures are
 * swallowed the same way, so a shell bug never breaks the settings page.
 */

export type DesktopLanguage = "ru" | "en";

/** Shape of the injected Tauri v2 invoke function. */
export type DesktopInvoke = <T>(
  command: string,
  args?: Record<string, unknown>
) => Promise<T>;

/** Subset of the Tauri v2 API this app relies on. */
export interface TauriBridge {
  core?: {
    invoke?: DesktopInvoke;
  };
}

/** Result of the native autostart command. */
export interface DesktopAutostartResult {
  enabled: boolean;
}

/** True for the supported UI languages. */
export function isLanguageValue(value: unknown): value is DesktopLanguage {
  return value === "ru" || value === "en";
}

/** Returns the bridge when running inside Tauri, otherwise null. */
export function desktopBridge(): TauriBridge | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as { __TAURI__?: unknown }).__TAURI__;
  if (!candidate || typeof candidate !== "object") return null;
  return candidate as TauriBridge;
}

/** Resolves the typed `invoke`, or null when it is missing/disabled. */
export function desktopInvoke(): DesktopInvoke | null {
  const invoke = desktopBridge()?.core?.invoke;
  return typeof invoke === "function" ? invoke : null;
}

/** Calls an IPC command; any rejection becomes `null`. */
export async function invokeDesktop<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  const invoke = desktopInvoke();
  if (!invoke) return null;
  try {
    return await invoke<T>(command, args);
  } catch {
    return null;
  }
}

/** Mirrors the UI language into the native shell (tray/error copy). */
export async function syncDesktopLanguage(
  language: DesktopLanguage
): Promise<void> {
  await invokeDesktop("desktop_language", { language });
}

/** Normalizes the native autostart reply (`{ enabled }` or a bare boolean). */
function autostartValue(result: unknown): boolean | null {
  if (typeof result === "boolean") return result;
  if (result && typeof result === "object" && "enabled" in result) {
    return (result as DesktopAutostartResult).enabled === true;
  }
  return null;
}

/** Reads the real auto-start state from the native plugin. */
export async function readDesktopAutostart(): Promise<boolean | null> {
  return autostartValue(await invokeDesktop("desktop_autostart", {}));
}

/** Toggles auto-start through the native plugin; returns the actual state. */
export async function toggleDesktopAutostart(
  enabled: boolean
): Promise<boolean | null> {
  return autostartValue(await invokeDesktop("desktop_autostart", { enabled }));
}

/** Asks the shell to restart the app (same path as the tray item). */
export async function restartDesktop(): Promise<boolean> {
  // The native command answers `true` only after accepting the restart; a
  // missing command or a rejection surfaces as `null` from invokeDesktop.
  return (await invokeDesktop<unknown>("desktop_restart")) === true;
}