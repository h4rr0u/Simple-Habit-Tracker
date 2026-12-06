import { afterEach, describe, expect, it, vi } from "vitest";

import {
  desktopBridge,
  invokeDesktop,
  readDesktopAutostart,
  restartDesktop,
  syncDesktopLanguage,
  toggleDesktopAutostart,
} from "./desktop-bridge";

/**
 * The Tauri bridge is optional: with no `window.__TAURI__` every helper is a
 * silent no-op so the settings page keeps working in a browser, and a rejected
 * IPC call never bubbles up.
 */

const target = globalThis as unknown as { window?: unknown };

afterEach(() => {
  delete target.window;
});

function withBridge(invoke: unknown): void {
  target.window = { __TAURI__: { core: { invoke } } };
}

describe("desktop bridge", () => {
  it("is absent in a plain browser", async () => {
    expect(desktopBridge()).toBeNull();
    await expect(syncDesktopLanguage("ru")).resolves.toBeUndefined();
    await expect(readDesktopAutostart()).resolves.toBeNull();
    await expect(toggleDesktopAutostart(true)).resolves.toBeNull();
    await expect(restartDesktop()).resolves.toBe(false);
  });

  it("invokes desktop_language with the language", async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    withBridge(invoke);
    await syncDesktopLanguage("en");
    expect(invoke).toHaveBeenCalledWith("desktop_language", { language: "en" });
  });

  it("reads and toggles autostart through the native plugin", async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ enabled: true })
      .mockResolvedValueOnce(false);
    withBridge(invoke);
    await expect(readDesktopAutostart()).resolves.toBe(true);
    await expect(toggleDesktopAutostart(false)).resolves.toBe(false);
    expect(invoke).toHaveBeenLastCalledWith("desktop_autostart", { enabled: false });
  });

  it("swallows rejected IPC calls", async () => {
    withBridge(vi.fn().mockRejectedValue(new Error("denied")));
    await expect(syncDesktopLanguage("ru")).resolves.toBeUndefined();
    await expect(readDesktopAutostart()).resolves.toBeNull();
    await expect(invokeDesktop("desktop_restart")).resolves.toBeNull();
    await expect(restartDesktop()).resolves.toBe(false);
  });

  it("treats a bare native boolean and an explicit restart ack correctly", async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    withBridge(invoke);
    // The native desktop-autostart command answers a bare boolean.
    await expect(readDesktopAutostart()).resolves.toBe(true);
    await expect(toggleDesktopAutostart(false)).resolves.toBe(false);
    // Rust answers `true`; a Rust unit would serialize to null (failure).
    await expect(restartDesktop()).resolves.toBe(true);
  });
});