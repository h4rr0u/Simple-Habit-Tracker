import type { NextConfig } from "next";

// Set only by scripts/build-desktop.mjs for the isolated Next child process.
const desktopBuild = process.env.HABIT_DESKTOP_BUILD === "1";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Windows desktop package.
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
  // The dynamic SQLite path and the desktop scaffolding otherwise pull generated
  // Cargo output, bundled desktop scripts and local user data into every route
  // trace. Desktop resources are staged by the Tauri orchestrator, not copied.
  outputFileTracingExcludes: {
    "/**": [
      "./src-tauri/**",
      "./desktop/**",
      "./data/**",
      "./backup/**",
      // Traced through `process.cwd()` in the autostart route; the installer
      // artifact stays a release-only output.
      "./installer/**",
      // Build-time/optimizer-only trees: no route uses `next/image`, and the
      // standalone server embeds its config instead of transpiling next.config.ts.
      "./node_modules/sharp/**",
      "./node_modules/@img/**",
      "./node_modules/typescript/**",
    ],
  },
  experimental: {
    // JSON backups uploaded through the import action can exceed the 1 MB default.
    serverActions: {
      bodySizeLimit: "10mb",
    },
    // The packaged desktop app treats its resources as read-only, and the
    // runtime ISR seed promotion otherwise writes route-cache bodies that the
    // NSIS uninstaller cannot clean up.
    ...(desktopBuild ? { isrFlushToDisk: false } : {}),
  },
};

export default nextConfig;
