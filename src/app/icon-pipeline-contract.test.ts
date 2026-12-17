import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Icon pipeline contracts. The glass mark lives in `src-tauri/icons/icon.svg`
 * and `scripts/build-ico.mjs` regenerates every raster asset from it; the
 * desktop build and installer must point at the generated multi-size ICO.
 * The actual desktop/Explorer look is verified manually.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readText = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");
const readBytes = (relativePath: string) => readFileSync(path.join(root, relativePath));

function pngSize(relativePath: string) {
  const png = readBytes(relativePath);
  expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

describe("icon pipeline contracts", () => {
  it("ships a multi-size PNG-embedded icon.ico", () => {
    const ico = readBytes("src-tauri/icons/icon.ico");

    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    expect(count).toBe(6);

    const sizes: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const entry = 6 + index * 16;
      const width = ico.readUInt8(entry) || 256;
      const height = ico.readUInt8(entry + 1) || 256;
      const length = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);

      sizes.push(width);
      expect(height).toBe(width);
      // Every entry is a PNG payload (32bpp, embedded at 16px and above).
      expect(ico.subarray(offset, offset + 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(offset + length).toBeLessThanOrEqual(ico.length);
    }
    expect(sizes).toEqual([16, 32, 48, 64, 128, 256]);
  });

  it("keeps favicon.ico byte-identical to the generated icon.ico", () => {
    expect(readBytes("src/app/favicon.ico").equals(readBytes("src-tauri/icons/icon.ico"))).toBe(
      true,
    );
  });

  it("stages the tauri PNG set at the expected dimensions", () => {
    expect(pngSize("src-tauri/icons/32x32.png")).toEqual({ width: 32, height: 32 });
    expect(pngSize("src-tauri/icons/128x128.png")).toEqual({ width: 128, height: 128 });
    expect(pngSize("src-tauri/icons/128x128@2x.png")).toEqual({ width: 256, height: 256 });
    expect(pngSize("src-tauri/icons/icon.png")).toEqual({ width: 512, height: 512 });
  });

  it("documents the regenerate command and derives every asset from icon.svg", () => {
    const script = readText("scripts/build-ico.mjs");
    const svg = readText("src-tauri/icons/icon.svg");

    expect(script).toContain("node scripts/build-ico.mjs");
    expect(script).toContain("icon.svg");
    expect(script).toContain("favicon.ico");
    expect(svg.trimStart()).toMatch(/^<svg[\s>]/);
    expect(svg).toContain('viewBox="0 0 512 512"');
  });

  it("wires installerIcon in both the committed and generated tauri configs", () => {
    const config = JSON.parse(readText("src-tauri/tauri.conf.json"));

    expect(config.bundle.windows.nsis.installerIcon).toBe("icons/icon.ico");
    expect(readText("scripts/build-desktop.mjs")).toMatch(
      /installerIcon:\s*"icons\/icon\.ico"/,
    );
  });
});
