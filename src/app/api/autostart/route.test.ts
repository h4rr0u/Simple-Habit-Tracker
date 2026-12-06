import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "@/app/api/autostart/route";

/**
 * Inside the desktop app the native shell owns auto-start: both verbs must
 * report `managedByDesktop` and never touch the registry library.
 */

const autoLaunch = vi.hoisted(() => ({
  // The route rewrites `opts.appName` after construction, so the mock needs it.
  opts: { appName: "" },
  enable: vi.fn(),
  disable: vi.fn(),
  isEnabled: vi.fn(),
}));

vi.mock("auto-launch", () => ({
  // A regular function so `new AutoLaunch(...)` works; an arrow mock is not
  // constructible. The returned object is the shared spy instance.
  default: vi.fn(function () {
    return autoLaunch;
  }),
}));

const savedDesktop = process.env.HABIT_DESKTOP;

beforeEach(() => {
  autoLaunch.enable.mockReset();
  autoLaunch.disable.mockReset();
  autoLaunch.isEnabled.mockReset();
});

afterEach(() => {
  if (savedDesktop === undefined) delete process.env.HABIT_DESKTOP;
  else process.env.HABIT_DESKTOP = savedDesktop;
});

function post(body: unknown): Request {
  return new Request("http://localhost/api/autostart", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("desktop-managed autostart", () => {
  beforeEach(() => {
    process.env.HABIT_DESKTOP = "1";
  });

  it("GET returns the desktop marker without a registry read", async () => {
    const response = await GET();
    expect(await response.json()).toEqual({
      ok: true,
      data: { managedByDesktop: true },
    });
    expect(autoLaunch.isEnabled).not.toHaveBeenCalled();
  });

  it("POST returns the marker without touching the registry", async () => {
    const response = await POST(post({ enabled: true }));
    expect(await response.json()).toEqual({
      ok: true,
      data: { managedByDesktop: true },
    });
    expect(autoLaunch.enable).not.toHaveBeenCalled();
    expect(autoLaunch.disable).not.toHaveBeenCalled();
  });
});

describe("browser autostart", () => {
  beforeEach(() => {
    delete process.env.HABIT_DESKTOP;
  });

  it("falls back to the registry flow outside the desktop shell", async () => {
    if (process.platform !== "win32") return;
    autoLaunch.isEnabled.mockResolvedValue(true);
    autoLaunch.enable.mockResolvedValue(undefined);

    const response = await GET();
    expect(await response.json()).toEqual({ enabled: true, supported: true });
    expect(autoLaunch.isEnabled).toHaveBeenCalled();

    const updated = await POST(post({ enabled: true }));
    expect(await updated.json()).toEqual({ ok: true });
    expect(autoLaunch.enable).toHaveBeenCalled();
  });
});