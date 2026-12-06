import { join } from "node:path";

import { NextResponse } from "next/server";
import { z } from "zod";

import type AutoLaunch from "auto-launch";

/** Desktop-managed marker: the native shell owns auto-start there. */
const DESKTOP_MANAGED = { ok: true, data: { managedByDesktop: true } } as const;

/**
 * API for the "Launch at computer startup" option (Settings → System).
 *
 * On Windows it manages a single value in the *user* registry key
 * HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run through the
 * `auto-launch` package, so no administrator rights are needed. The value
 * points at the hidden launcher `legacy/start-hidden.vbs` (legacy source
 * checkout), which starts `legacy/start.bat` without a console window.
 *
 * Inside the packaged desktop app (`HABIT_DESKTOP=1`) both verbs return
 * `{ ok: true, data: { managedByDesktop: true } }` without touching the
 * registry: the Tauri shell owns auto-start through its native plugin.
 *
 * GET  → { enabled: boolean, supported: boolean }
 * POST { enabled: boolean } → { ok: true } | { ok: false, error }
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Name of the auto-launch entry (and therefore of the Run registry value). */
const AUTOSTART_NAME = "Habit Tracker";

/** Hidden launcher under `legacy/`; it runs start.bat windowless. */
const LAUNCHER_FILE = join("legacy", "start-hidden.vbs");

/** True when the native desktop shell manages auto-start itself. */
function isDesktopManaged(): boolean {
  return process.env.HABIT_DESKTOP === "1";
}

/** Only the Windows registry flow is supported in this project. */
function isSupported(): boolean {
  return process.platform === "win32";
}

/**
 * Pre-configured auto-launch instance bound to the hidden VBS launcher.
 * Loaded lazily so the registry package is never touched in desktop mode.
 */
async function createAutoLaunch(): Promise<AutoLaunch> {
  const { default: AutoLaunch } = await import("auto-launch");
  const autoLaunch = new AutoLaunch({
    name: AUTOSTART_NAME,
    path: join(process.cwd(), LAUNCHER_FILE),
  });
  // auto-launch 5.x derives the registry value name from the basename of
  // `path` (stripping 4 trailing characters) and ignores the `name` option,
  // which would create a "start-hidden" entry. Restore the requested name so
  // the Run key entry reads `Habit Tracker`.
  (autoLaunch as AutoLaunch & { opts: { appName: string } }).opts.appName =
    AUTOSTART_NAME;
  return autoLaunch;
}

/** Public message for failures; the raw error may contain absolute paths. */
const AUTOSTART_READ_FAILED = "Could not read auto-start settings";

/** Public message for failures; the raw error may contain absolute paths. */
const AUTOSTART_UPDATE_FAILED = "Could not update auto-start settings";

const autostartSchema = z.object({
  enabled: z.boolean(),
});

/** GET: current auto-start state and whether the platform supports it. */
export async function GET() {
  if (isDesktopManaged()) {
    return NextResponse.json(DESKTOP_MANAGED);
  }

  if (!isSupported()) {
    return NextResponse.json({ enabled: false, supported: false });
  }

  try {
    const enabled = await (await createAutoLaunch()).isEnabled();
    return NextResponse.json({ enabled, supported: true });
  } catch (error) {
    console.error("[autostart] failed to read state:", error);
    return NextResponse.json(
      { error: AUTOSTART_READ_FAILED },
      { status: 500 },
    );
  }
}

/** POST: enable or disable the auto-start registry entry. */
export async function POST(request: Request) {
  if (isDesktopManaged()) {
    return NextResponse.json(DESKTOP_MANAGED);
  }

  if (!isSupported()) {
    return NextResponse.json(
      { ok: false, error: "Auto-start is only available on Windows" },
      { status: 400 },
    );
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = autostartSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Body must be { enabled: boolean }" },
      { status: 400 },
    );
  }

  try {
    const autoLaunch = await createAutoLaunch();
    if (parsed.data.enabled) {
      await autoLaunch.enable();
    } else {
      await autoLaunch.disable();
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[autostart] failed to update state:", error);
    return NextResponse.json(
      { ok: false, error: AUTOSTART_UPDATE_FAILED },
      { status: 500 },
    );
  }
}