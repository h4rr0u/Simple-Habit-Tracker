import { beforeEach, describe, expect, it, vi } from "vitest";

import { cachedPageData, invalidatePageCache, resetPageCache } from "./page-cache";

const T0 = new Date(2026, 11, 15, 12).getTime();

beforeEach(() => {
  resetPageCache();
});

describe("cachedPageData", () => {
  it("reuses the loaded value inside the 60-second window", async () => {
    const load = vi.fn().mockResolvedValue("first");

    await expect(cachedPageData("profile", "today", load, T0)).resolves.toBe("first");
    await expect(
      cachedPageData("profile", "today", load, T0 + 59_000)
    ).resolves.toBe("first");

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reloads once the 60-second window has expired", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce("stale")
      .mockResolvedValueOnce("fresh");

    await cachedPageData("profile", "today", load, T0);
    await expect(
      cachedPageData("profile", "today", load, T0 + 60_001)
    ).resolves.toBe("fresh");

    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps parameter variants of the same page apart", async () => {
    const load = vi.fn().mockResolvedValue("value");

    await cachedPageData("analytics", "7:all:12", load, T0);
    await cachedPageData("analytics", "30:all:12", load, T0 + 1_000);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not store a load that was invalidated while it was running", async () => {
    let release: (value: string) => void = () => {};
    const slow = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        })
    );
    const pending = cachedPageData("profile", "today", slow, T0);

    invalidatePageCache("profile");
    release("stale");
    await expect(pending).resolves.toBe("stale");

    const fresh = vi.fn().mockResolvedValue("fresh");
    await expect(
      cachedPageData("profile", "today", fresh, T0 + 1_000)
    ).resolves.toBe("fresh");
    expect(fresh).toHaveBeenCalledTimes(1);
  });
});

describe("invalidatePageCache", () => {
  it("clears both pages when no tag is given", async () => {
    const profile = vi.fn().mockResolvedValue("profile");
    const analytics = vi.fn().mockResolvedValue("analytics");
    await cachedPageData("profile", "today", profile, T0);
    await cachedPageData("analytics", "today", analytics, T0);

    invalidatePageCache();
    await cachedPageData("profile", "today", profile, T0 + 1_000);
    await cachedPageData("analytics", "today", analytics, T0 + 1_000);

    expect(profile).toHaveBeenCalledTimes(2);
    expect(analytics).toHaveBeenCalledTimes(2);
  });

  it("clears only the requested page", async () => {
    const profile = vi.fn().mockResolvedValue("profile");
    const analytics = vi.fn().mockResolvedValue("analytics");
    await cachedPageData("profile", "today", profile, T0);
    await cachedPageData("analytics", "today", analytics, T0);

    invalidatePageCache("analytics");
    await cachedPageData("profile", "today", profile, T0 + 1_000);
    await cachedPageData("analytics", "today", analytics, T0 + 1_000);

    expect(profile).toHaveBeenCalledTimes(1);
    expect(analytics).toHaveBeenCalledTimes(2);
  });
});