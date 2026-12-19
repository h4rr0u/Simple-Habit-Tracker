import type { NextConfig } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The desktop package must not promote ISR route-cache seeds to disk: those
 * runtime bodies survive the NSIS uninstaller. The opt-out has to stay scoped
 * to the isolated Next child built by `scripts/build-desktop.mjs`.
 */
const CONFIG_PATH = "../../next.config.ts";

async function loadConfig(): Promise<NextConfig> {
  vi.resetModules();
  const configModule = (await import(CONFIG_PATH)) as { default: NextConfig };
  return configModule.default;
}

describe("next.config desktop build flag", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("disables ISR disk flush for the desktop build only", async () => {
    vi.stubEnv("HABIT_DESKTOP_BUILD", "1");
    const desktop = await loadConfig();
    expect(desktop.experimental?.isrFlushToDisk).toBe(false);
    expect(desktop.experimental?.serverActions?.bodySizeLimit).toBe("10mb");
    expect(desktop.output).toBe("standalone");

    vi.stubEnv("HABIT_DESKTOP_BUILD", "0");
    const web = await loadConfig();
    expect(web.experimental?.isrFlushToDisk).toBeUndefined();
    expect(web.experimental?.serverActions?.bodySizeLimit).toBe("10mb");
    expect(web.output).toBe("standalone");
  });

  it("excludes installers, sharp/libvips and TypeScript from the standalone trace", async () => {
    const config = await loadConfig();
    const patterns = config.outputFileTracingExcludes?.["/**"] ?? [];

    expect(patterns).toEqual(
      expect.arrayContaining([
        "./installer/**",
        "./node_modules/sharp/**",
        "./node_modules/@img/**",
        "./node_modules/typescript/**",
      ]),
    );
  });
});