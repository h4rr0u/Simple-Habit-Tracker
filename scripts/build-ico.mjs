/**
 * Glass app icon pipeline — single source of truth: src-tauri/icons/icon.svg
 *
 * Regenerate every raster icon asset from the SVG (from the repository root):
 *   node scripts/build-ico.mjs
 *
 * Outputs:
 *   src-tauri/icons/32x32.png       32x32
 *   src-tauri/icons/128x128.png     128x128
 *   src-tauri/icons/128x128@2x.png  256x256
 *   src-tauri/icons/icon.png        512x512
 *   src-tauri/icons/icon.ico        ICO: 16, 32, 48, 64, 128, 256 PNG entries
 *   src/app/favicon.ico             byte copy of icon.ico
 *
 * The ICO container follows the ICONDIR/ICONDIRENTRY layout with embedded PNG
 * payloads. Rasterization uses `sharp`, the lockfile-pinned image dependency
 * installed with Next.js by `npm ci`; no other inputs and no extra dependency.
 */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const ICONS_DIR = new URL("../src-tauri/icons/", import.meta.url);
const svg = readFileSync(new URL("icon.svg", ICONS_DIR));

const render = (size) => sharp(svg).resize(size, size).png().toBuffer();

const pngTargets = [
  ["32x32.png", 32],
  ["128x128.png", 128],
  ["128x128@2x.png", 256],
  ["icon.png", 512],
];

for (const [file, size] of pngTargets) {
  writeFileSync(new URL(file, ICONS_DIR), await render(size));
}

const icoSizes = [16, 32, 48, 64, 128, 256];
const entries = [];
const images = [];

for (const size of icoSizes) {
  const png = await render(size);
  entries.push({ size, offset: 0, length: png.length });
  images.push(png);
}

// Compute offsets.
let offset = 6 + 16 * entries.length;
for (const entry of entries) {
  entry.offset = offset;
  offset += entry.length;
}

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(entries.length, 4); // count

const dir = Buffer.alloc(16 * entries.length);
entries.forEach((entry, i) => {
  const base = i * 16;
  dir.writeUInt8(entry.size === 256 ? 0 : entry.size, base + 0); // width (0 = 256)
  dir.writeUInt8(entry.size === 256 ? 0 : entry.size, base + 1); // height
  dir.writeUInt8(0, base + 2); // palette
  dir.writeUInt8(0, base + 3); // reserved
  dir.writeUInt16LE(1, base + 4); // planes
  dir.writeUInt16LE(32, base + 6); // bit depth
  dir.writeUInt32LE(entry.length, base + 8);
  dir.writeUInt32LE(entry.offset, base + 12);
});

const ico = Buffer.concat([header, dir, ...images]);
const icoPath = new URL("icon.ico", ICONS_DIR);
writeFileSync(icoPath, ico);
copyFileSync(icoPath, new URL("../src/app/favicon.ico", import.meta.url));

console.log(
  `Icons generated from icon.svg: PNG set ${pngTargets.map(([, size]) => size).join(", ")}, ` +
    `icon.ico (${icoSizes.join(", ")}), favicon.ico`,
);
