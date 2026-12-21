#!/usr/bin/env node
/**
 * Windows desktop packaging orchestrator (Phase 6).
 *
 * The Next.js app is built with the bundled Node 22 LTS runtime in an isolated
 * temp workspace (so the repo's `node_modules`, `.next` and database are never
 * touched), then staged as Tauri resources next to a pinned Node 22 `node.exe`:
 *
 *   desktop/runtime/package/
 *     server.mjs              supervisor (desktop/server.mjs)
 *     config.mjs              layout/config helpers (desktop/config.mjs)
 *     bot-status.mjs          runtime status helpers (desktop/bot-status.mjs)
 *     app/server.js           Next standalone server + hierarchy
 *     app/bot.mjs             optional Telegram bundle (full build only)
 *     drizzle/                runtime migrations
 *     Node-LICENSE.txt        Node license (when the runtime ships one)
 *
 * The generated `desktop/runtime/tauri.build.conf.json` maps that folder into
 * the resource directory and wires `src-tauri/nsis/hooks.nsh`.
 *
 * Usage: node scripts/build-desktop.mjs [--fast] [--no-bundle] [--help]
 *   --fast       skip the Telegram bot bundle
 *   --no-bundle  build the release exe only (smoke stage, no NSIS installer)
 *
 * No third-party dependencies: only node:* modules.
 */

import { spawnSync } from "node:child_process";
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { copyStandalone } from "./copy-static.mjs";
import { findExcludedArtifacts, pruneExcludedArtifacts } from "./runtime-contents.mjs";
import { releaseAssetUrl } from "./updater-feed.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DESKTOP_DIR = join(ROOT, "desktop");
const RUNTIME_DIR = join(DESKTOP_DIR, "runtime");
const PACKAGE_DIR = join(RUNTIME_DIR, "package");
const DIST_DIR = join(ROOT, "dist");
const INSTALLER_DIR = join(ROOT, "installer");
const TAURI_DIR = join(ROOT, "src-tauri");
const TAURI_TARGET_DIR = join(TAURI_DIR, "target");
const BINARIES_DIR = join(TAURI_DIR, "binaries");
const TAURI_CLI = join(ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js");
const BUILD_CONFIG = join(RUNTIME_DIR, "tauri.build.conf.json");
const TARGET_TRIPLE = "x86_64-pc-windows-msvc";
const MAX_INSTALLER_BYTES = 250 * 1024 * 1024;
/** Release host used for the updater feed URLs (also the endpoint in tauri.conf.json). */
const RELEASES_URL = "https://github.com/h4rr0u/Simple-Habit-Tracker/releases";
const ENV_FILE = /^\.env(\..*)?$/;
const DB_FILE = /\.(db|sqlite|sqlite3)(-shm|-wal|-journal)?$/;

// Only current Next inputs are copied; `.env*`, databases, `.next`, node_modules
// and unrelated secrets stay in the repo.
const BUILD_INPUTS = [
  "src",
  "drizzle",
  "public",
  "package.json",
  "package-lock.json",
  "next.config.ts",
  "tsconfig.json",
  "postcss.config.mjs",
  "components.json",
];

const options = {
  fast: process.argv.includes("--fast"),
  noBundle: process.argv.includes("--no-bundle"),
  help: process.argv.includes("--help") || process.argv.includes("-h"),
};

function log(message) {
  console.log(`[build-desktop] ${message}`);
}

function fail(message) {
  throw new Error(message);
}

/** Runs a command synchronously and returns stdout, throwing on failure. */
function capture(command, args, runOptions = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    ...runOptions,
  });
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.stdout || result.error?.message || "").trim();
    throw new Error(`${command} ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`);
  }
  return (result.stdout ?? "").trim();
}

/** Streams a long-running command to the terminal. */
function run(label, command, args, runOptions = {}) {
  log(`${label}...`);
  const result = spawnSync(command, args, {
    stdio: "inherit",
    windowsHide: true,
    ...runOptions,
  });
  if (result.error) throw new Error(`${label} failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed (exit ${result.status ?? "?"})`);
}

/* ------------------------------- Node 22 -------------------------------- */

/**
 * Single normalized PATH used for preflight and every child process.
 * Order keeps precedence: selected Node 22 first, then the rustup bin folder
 * (fresh shells often lack it), then the inherited Windows Path untouched.
 */
function buildEffectivePath(nodeDir, base = process.env) {
  const seen = new Set();
  const parts = [];
  const add = (value) => {
    if (!value) return;
    for (const raw of value.split(";")) {
      const part = raw.trim();
      if (part === "" || seen.has(part.toLowerCase())) continue;
      seen.add(part.toLowerCase());
      parts.push(part);
    }
  };
  add(nodeDir);
  const cargoHomeBin = join(base.USERPROFILE ?? "", ".cargo", "bin");
  if (existsSync(cargoHomeBin)) add(cargoHomeBin);
  add(base.Path ?? base.PATH ?? "");
  return parts.join(";");
}

/** Copy of `base` whose PATH is the normalized effective PATH (case-safe). */
function withEffectivePath(nodeDir, base = process.env) {
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    if (key.toLowerCase() !== "path") env[key] = value;
  }
  env.PATH = buildEffectivePath(nodeDir, base);
  return env;
}

/**
 * Environment for `next build` only.
 *
 * `src/db/index.ts` opens the database and switches it to WAL at import time,
 * and `next build` collects page data in several worker processes. With a
 * file database (the repo's `./data/...`, or a caller-provided path) those
 * workers race and fail with `SqliteError: database is locked`. A private
 * in-memory database per worker avoids the contention and never touches the
 * caller's data. Migrations are skipped here; the packaged runtime runs them
 * with its own env (see `desktop/config.mjs`).
 */
function nextBuildEnv(base) {
  const env = {};
  const drop = new Set([
    "database_url",
    "run_migrations",
    "migrations_dir",
    "telegram_bot_token",
    "telegram_chat_id",
    "web_app_url",
    "donation_url",
  ]);
  for (const [key, value] of Object.entries(base)) {
    const name = key.toLowerCase();
    if (name === "habit_node22") {
      env[key] = value;
      continue;
    }
    // HABIT_* covers data/resource/log/legacy dirs, the desktop probe vars and
    // the startup token.
    if (name.startsWith("habit_") || drop.has(name)) continue;
    env[key] = value;
  }
  env.DATABASE_URL = ":memory:";
  env.RUN_MIGRATIONS = "0";
  // Set after the HABIT_* filter above so it reaches next.config.ts only for
  // this build. Disables the runtime ISR route-cache writes that leave files
  // the NSIS uninstaller cannot remove.
  env.HABIT_DESKTOP_BUILD = "1";
  return env;
}

/**
 * Environment for the Tauri CLI. The CLI maps `CI` straight onto a clap
 * boolean (`--ci`, env = "CI"), so values like `1`/`0` are rejected with
 * "invalid value ... possible values: true, false". Drop the inherited value
 * and translate it into the explicit `--ci` flag instead.
 */
function tauriEnv(base) {
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    if (key.toLowerCase() !== "ci") env[key] = value;
  }
  return env;
}

/** Normalizes common CI spellings into the CLI's explicit `--ci` flag. */
function tauriCiArgs(base = process.env) {
  const raw = String(base.CI ?? base.ci ?? "").trim().toLowerCase();
  return ["1", "true", "yes", "on"].includes(raw) ? ["--ci"] : [];
}

/** Resolves the Node 22 LTS x64 executable; the system Node 26 must never build. */
function resolveNode22() {
  const candidates = [];
  if (process.env.HABIT_NODE22) {
    const raw = resolve(process.env.HABIT_NODE22);
    candidates.push(existsSync(raw) && statSync(raw).isDirectory() ? join(raw, "node.exe") : raw);
  }
  candidates.push("C:\\node22\\node.exe");
  if (process.versions.node.startsWith("22.")) candidates.push(process.execPath);

  const problems = [];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const info = capture(candidate, ["-p", "process.versions.node + ' ' + process.arch"]);
      const [version, arch] = info.split(" ");
      if (!version.startsWith("22.")) {
        problems.push(`${candidate} is Node ${version}`);
        continue;
      }
      if (arch !== "x64") {
        problems.push(`${candidate} is Node ${version} ${arch}; Windows x64 needs the x64 build`);
        continue;
      }
      const npmCli = join(dirname(candidate), "node_modules", "npm", "bin", "npm-cli.js");
      if (!existsSync(npmCli)) {
        problems.push(`${candidate} has no npm at ${npmCli}`);
        continue;
      }
      return { node: candidate, nodeDir: dirname(candidate), npmCli, version };
    } catch (error) {
      problems.push(`${candidate}: ${error.message}`);
    }
  }

  fail(
    [
      "Node 22 LTS (x64) was not found. The desktop build must not use the system Node 26.",
      "Install Node 22 LTS (https://nodejs.org/en/download) and either:",
      "  - set HABIT_NODE22 to its node.exe (or install folder), or",
      "  - extract it to C:\\node22\\node.exe.",
      problems.length > 0 ? `Tried: ${problems.join("; ")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

/* ------------------------------ Rust / MSVC ------------------------------ */

function findVswhere() {
  return join(
    process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
    "Microsoft Visual Studio",
    "Installer",
    "vswhere.exe",
  );
}

/** True when the Windows 10/11 SDK headers are installed. */
function hasWindowsSdk() {
  const kitsRoot = process.env.WindowsSdkDir
    ? dirname(process.env.WindowsSdkDir)
    : join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Windows Kits", "10", "Include");
  if (!existsSync(kitsRoot)) return false;
  return readdirSync(kitsRoot, { withFileTypes: true }).some(
    (entry) => entry.isDirectory() && existsSync(join(kitsRoot, entry.name, "um", "Windows.h")),
  );
}

/**
 * Checks rustc/cargo through the normalized env (so the preflight and the
 * actual build see the same PATH) and requires the exact MSVC host triple.
 */
function checkRustToolchain(env, problems) {
  let host = "";
  try {
    const version = capture("rustc", ["-vV"], { env });
    host = version.split(/\r?\n/).find((line) => line.startsWith("host:"))?.slice(5).trim() ?? "";
    capture("cargo", ["--version"], { env });
  } catch {
    problems.push(
      "Rust (rustup, MSVC toolchain) is missing: install from https://rustup.rs and use the stable-x86_64-pc-windows-msvc toolchain.",
    );
    return;
  }
  if (host !== TARGET_TRIPLE) {
    problems.push(
      `Rust host is ${host || "unknown"}; run \`rustup default ${TARGET_TRIPLE}\` (or install that toolchain).`,
    );
  }

  const vswhere = findVswhere();
  let msvc = "";
  if (existsSync(vswhere)) {
    try {
      msvc = capture(vswhere, [
        "-latest",
        "-products",
        "*",
        "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-property",
        "installationPath",
        "-utf8",
      ]);
    } catch {
      msvc = "";
    }
  }
  if (!msvc) {
    problems.push(
      'Visual Studio Build Tools with "Desktop development with C++" (MSVC v143 x64) were not found.',
    );
  }
  if (!hasWindowsSdk()) {
    problems.push("The Windows 10/11 SDK headers were not found; add the Windows SDK to the VS Build Tools.");
  }
}

/* ------------------------------ Workspace ------------------------------- */

/** Copies only the current Next inputs into the isolated build workspace. */
function prepareWorkspace(workspace) {
  mkdirSync(workspace, { recursive: true });
  for (const input of BUILD_INPUTS) {
    const source = join(ROOT, input);
    if (!existsSync(source)) continue;
    cpSync(source, join(workspace, input), { recursive: true });
  }
}

/**
 * Ensures the staged runtime carries no env files, databases or repo junk.
 * `node_modules` is skipped: third-party packages legitimately ship fixtures.
 */
function verifyCleanRuntime() {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === ".git") offenders.push(full);
        else if (entry.name !== "node_modules") walk(full);
      } else if (ENV_FILE.test(entry.name) || DB_FILE.test(entry.name)) {
        offenders.push(full);
      }
    }
  };
  walk(PACKAGE_DIR);
  if (offenders.length > 0) {
    fail(`Refusing to package sensitive or generated files:\n  ${offenders.join("\n  ")}`);
  }
}

function requireFile(path) {
  if (!existsSync(path)) fail(`Expected runtime file is missing: ${path}`);
}

/**
 * The packaged app never executes installer artifacts (release-only output),
 * `sharp`/libvips (no route uses `next/image`) or TypeScript (the standalone
 * server embeds its config). Prune them and fail if anything survives, so a
 * trace regression cannot silently grow every future release.
 */
function verifyExcludedRuntimeContents() {
  const removed = pruneExcludedArtifacts(PACKAGE_DIR);
  if (removed.length > 0) log(`Pruned unreachable runtime trees: ${removed.join(", ")}`);
  const offenders = findExcludedArtifacts(PACKAGE_DIR);
  if (offenders.length > 0) {
    fail(`Refusing to package unreachable runtime trees:\n  ${offenders.join("\n  ")}`);
  }
}

/** Builds and stages the runtime resources. */
async function stageRuntime({ workspace, standaloneDir, fast, node }) {
  rmSync(PACKAGE_DIR, { recursive: true, force: true });
  mkdirSync(PACKAGE_DIR, { recursive: true });

  for (const file of ["server.mjs", "config.mjs", "bot-status.mjs"]) {
    copyFileSync(join(DESKTOP_DIR, file), join(PACKAGE_DIR, file));
  }
  cpSync(standaloneDir, join(PACKAGE_DIR, "app"), { recursive: true });
  cpSync(join(workspace, "drizzle"), join(PACKAGE_DIR, "drizzle"), { recursive: true });

  const nodeLicense = ["LICENSE", "LICENSE.txt"]
    .map((name) => join(node.nodeDir, name))
    .find((candidate) => existsSync(candidate));
  if (nodeLicense) {
    copyFileSync(nodeLicense, join(PACKAGE_DIR, "Node-LICENSE.txt"));
    log("Node license staged as Node-LICENSE.txt");
  }

  if (!fast) {
    const botBuilder = join(ROOT, "scripts", "build-bot.mjs");
    if (!existsSync(botBuilder)) {
      fail(
        "scripts/build-bot.mjs is missing, so the Telegram bundle cannot be packaged. " +
          "Use `desktop:build:fast` (no bot) or add the script first.",
      );
    }
    const module = await import(pathToFileURL(botBuilder).href);
    if (typeof module.buildBot !== "function") {
      fail("scripts/build-bot.mjs does not export buildBot(outfile).");
    }
    const botOutfile = join(PACKAGE_DIR, "app", "bot.mjs");
    log("Building Telegram bot bundle...");
    await module.buildBot(botOutfile);
    requireFile(botOutfile);
  } else {
    log("Fast build: Telegram bot bundle skipped.");
  }

  requireFile(join(PACKAGE_DIR, "server.mjs"));
  requireFile(join(PACKAGE_DIR, "config.mjs"));
  requireFile(join(PACKAGE_DIR, "bot-status.mjs"));
  requireFile(join(PACKAGE_DIR, "app", "server.js"));
  requireFile(join(PACKAGE_DIR, "drizzle", "meta", "_journal.json"));

  verifyCleanRuntime();
  verifyExcludedRuntimeContents();
  log(`Runtime staged in ${PACKAGE_DIR}`);
}

/* ------------------------------- Tauri ---------------------------------- */

/**
 * Generates the `--config` override merged over `src-tauri/tauri.conf.json`.
 *
 * The updater needs two things that must not live in the committed config: the
 * public key (a maintainer artifact) and the release artifact flag. `pubkey`
 * comes from `TAURI_UPDATER_PUBKEY`; when unset the committed empty placeholder
 * stays and update checks simply fail until a release build provides it.
 * `createUpdaterArtifacts` makes the CLI emit the updater signature next to the
 * NSIS installer (Tauri 2 signs the `*-setup.exe` itself).
 */
function writeTauriConfig({ noBundle }) {
  const resources = {
    "../desktop/runtime/package/server.mjs": "resources/server.mjs",
    "../desktop/runtime/package/config.mjs": "resources/config.mjs",
    "../desktop/runtime/package/bot-status.mjs": "resources/bot-status.mjs",
    "../desktop/runtime/package/app": "resources/app",
    "../desktop/runtime/package/drizzle": "resources/drizzle",
  };
  if (existsSync(join(PACKAGE_DIR, "Node-LICENSE.txt"))) {
    resources["../desktop/runtime/package/Node-LICENSE.txt"] = "resources/Node-LICENSE.txt";
  }

  const config = {
    $schema: "../node_modules/@tauri-apps/cli/config.schema.json",
    bundle: {
      resources,
      windows: {
        nsis: {
          installerHooks: "nsis/hooks.nsh",
          installerIcon: "icons/icon.ico",
        },
      },
      // Emits the updater signature (*-setup.exe.sig) next to the installer.
      createUpdaterArtifacts: !noBundle,
    },
  };

  const pubkey = (process.env.TAURI_UPDATER_PUBKEY ?? "").trim();
  if (pubkey) {
    config.plugins = { updater: { pubkey } };
  } else if (!noBundle) {
    log("TAURI_UPDATER_PUBKEY is not set: the build will not ship a usable updater pubkey.");
  }

  mkdirSync(RUNTIME_DIR, { recursive: true });
  writeFileSync(BUILD_CONFIG, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  log(`Generated Tauri build config: ${BUILD_CONFIG}`);
}

function copyNodeRuntime(node) {
  mkdirSync(BINARIES_DIR, { recursive: true });
  const destination = join(BINARIES_DIR, `node-${TARGET_TRIPLE}.exe`);
  copyFileSync(node, destination);
  const version = capture(destination, ["--version"]);
  log(`Bundled ${version} as ${destination}`);
}

function verifyInstaller() {
  const nsisDir = join(TAURI_TARGET_DIR, "release", "bundle", "nsis");
  if (!existsSync(nsisDir)) fail(`NSIS output folder is missing: ${nsisDir}`);
  const version = releaseVersion();
  const installers = readdirSync(nsisDir).filter((name) => name.toLowerCase().endsWith(".exe"));
  // Tauri leaves installers of earlier versions in the bundle folder; only the
  // one named after the current version is a release artifact.
  const current = installers.filter((name) => name.includes(`_${version}_`));
  const filename = current.length === 1 ? current[0] : installers.length === 1 ? installers[0] : null;
  if (!filename) {
    fail(
      `Expected one NSIS installer for ${version} in ${nsisDir}; ` +
        `found ${installers.length} (${installers.join(", ") || "none"}).`,
    );
  }
  const installer = join(nsisDir, filename);
  const size = statSync(installer).size;
  if (size >= MAX_INSTALLER_BYTES) {
    fail(`Installer is ${(size / 1024 / 1024).toFixed(1)} MB; the limit is 250 MB.`);
  }
  log(`Installer: ${installer} (${(size / 1024 / 1024).toFixed(1)} MB)`);
  return installer;
}

/**
 * Copies the release exe and its runtime resources into `dist/` (portable) and
 * the single setup executable into `installer/`.
 */
function stageDistribution(installerExe) {
  if (!installerExe) fail("Cannot stage the distribution without a verified installer.");

  rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(DIST_DIR, { recursive: true });
  const exeSource = join(TAURI_TARGET_DIR, "release", "habit-tracker.exe");
  requireFile(exeSource);
  const exeTarget = join(DIST_DIR, "Habit Tracker.exe");
  copyFileSync(exeSource, exeTarget);
  cpSync(PACKAGE_DIR, join(DIST_DIR, "resources"), { recursive: true });
  log(`Portable build staged in ${DIST_DIR}`);

  rmSync(INSTALLER_DIR, { recursive: true, force: true });
  mkdirSync(INSTALLER_DIR, { recursive: true });
  const installerTarget = join(INSTALLER_DIR, basename(installerExe));
  copyFileSync(installerExe, installerTarget);
  log(`Installer copied to ${installerTarget}`);
}

/* ----------------------------- updater feed ----------------------------- */

/** Reads the release version committed in `src-tauri/tauri.conf.json`. */
function releaseVersion() {
  const config = JSON.parse(readFileSync(join(TAURI_DIR, "tauri.conf.json"), "utf8"));
  const version = String(config.version ?? "").trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    fail(`Unexpected app version in src-tauri/tauri.conf.json: "${version}"`);
  }
  return version;
}

/**
 * Picks the signed updater artifact pair from the NSIS bundle folder.
 *
 * Tauri 2 signs the installer itself, so a release build yields
 * `*-setup.exe` + `*-setup.exe.sig`. Older v1 builds shipped a
 * `*.nsis.zip` + `*.nsis.zip.sig` pair instead; that shape still wins when
 * present. When several candidates exist, the one named after `version` is used;
 * otherwise the caller skips instead of guessing.
 */
function pickUpdaterArtifact(names, version) {
  const matchers = [/\.nsis\.zip$/i, /-setup\.exe$/i];
  for (const matcher of matchers) {
    const candidates = names.filter(
      (name) => matcher.test(name) && !name.toLowerCase().endsWith(".sig"),
    );
    const usable = candidates.filter((name) => names.includes(`${name}.sig`));
    if (usable.length === 0) continue;
    if (usable.length === 1) return { file: usable[0], signature: `${usable[0]}.sig` };
    const matching = usable.filter((name) => name.includes(`_${version}_`));
    if (matching.length === 1) return { file: matching[0], signature: `${matching[0]}.sig` };
    return null;
  }
  return null;
}

/**
 * Copies the signed updater artifact into `installer/` and writes the
 * `latest.json` the release endpoint serves. The artifact is the signed NSIS
 * installer (v2: `*-setup.exe` + `.sig`) or the legacy `*.nsis.zip` pair; the
 * feed `url` points at whichever filename was staged, because Tauri 2 downloads
 * the signed installer directly. The tiny builder mirrors `buildLatestJson` in
 * `src/lib/update-feed.ts` (Node cannot import TS here); the CLI only signs when
 * `TAURI_SIGNING_PRIVATE_KEY` is set, so unsigned local builds skip this step
 * instead of shipping an unverifiable feed.
 */
function stageUpdaterFeed() {
  const nsisDir = join(TAURI_TARGET_DIR, "release", "bundle", "nsis");
  if (!existsSync(nsisDir)) {
    log(`No NSIS bundle folder (${nsisDir}); skipping latest.json.`);
    return;
  }

  const version = releaseVersion();
  const artifact = pickUpdaterArtifact(readdirSync(nsisDir), version);
  if (!artifact) {
    log("No signed updater artifact (TAURI_SIGNING_PRIVATE_KEY unset); skipping latest.json.");
    return;
  }

  const signature = readFileSync(join(nsisDir, artifact.signature), "utf8").trim();
  const url = releaseAssetUrl(RELEASES_URL, version, artifact.file);
  const feed = {
    version,
    pub_date: new Date().toISOString(),
    platforms: { "windows-x86_64": { signature, url } },
  };

  copyFileSync(join(nsisDir, artifact.file), join(INSTALLER_DIR, artifact.file));
  copyFileSync(join(nsisDir, artifact.signature), join(INSTALLER_DIR, artifact.signature));
  const feedFile = join(INSTALLER_DIR, "latest.json");
  writeFileSync(feedFile, `${JSON.stringify(feed, null, 2)}\n`, "utf8");
  log(`Updater artifact copied to ${join(INSTALLER_DIR, artifact.file)}`);
  log(`Updater feed written to ${feedFile} (v${version})`);
}

/* -------------------------------- Main ---------------------------------- */

function printHelp() {
  console.log(
    [
      "Usage: node scripts/build-desktop.mjs [--fast] [--no-bundle]",
      "",
      "  --fast       skip the Telegram bot bundle",
      "  --no-bundle  build the release executable only (no NSIS installer)",
    ].join("\n"),
  );
}

async function main() {
  if (options.help) {
    printHelp();
    return;
  }
  if (process.platform !== "win32" || process.arch !== "x64") {
    fail(`Desktop packaging supports Windows x64 only (got ${process.platform}/${process.arch}).`);
  }

  const node = resolveNode22();
  log(`Using Node ${node.version} at ${node.node}`);

  // One normalized PATH for preflight and children: Node 22 first, rustup bin
  // fallback, then the inherited Windows Path in its original order.
  const buildEnv = {
    ...withEffectivePath(node.nodeDir),
    NEXT_TELEMETRY_DISABLED: "1",
    CARGO_TARGET_DIR: TAURI_TARGET_DIR,
  };

  const problems = [];
  checkRustToolchain(buildEnv, problems);
  if (!existsSync(TAURI_CLI)) {
    problems.push("@tauri-apps/cli is missing; run `npm ci` in the repository root.");
  }
  if (problems.length > 0) {
    fail(
      ["Desktop build prerequisites are missing:", ...problems.map((item) => `  - ${item}`)].join("\n"),
    );
  }

  const workspace = join(tmpdir(), `habit-tracker-desktop-${process.pid}`);
  try {
    prepareWorkspace(workspace);
    log(`Isolated build workspace: ${workspace}`);

    run(
      "Installing build dependencies under Node 22",
      node.node,
      [node.npmCli, "ci", "--no-audit", "--no-fund"],
      { cwd: workspace, env: buildEnv },
    );
    run("Building Next.js standalone", node.node, [node.npmCli, "run", "build"], {
      cwd: workspace,
      env: nextBuildEnv(buildEnv),
    });

    const report = copyStandalone(workspace);
    log(`Standalone bundle: ${report.standaloneDir}`);

    const verifyScript = join(workspace, "verify-addon.cjs");
    writeFileSync(
      verifyScript,
      [
        'const path = require("node:path");',
        'const Database = require(path.join(process.argv[2], "node_modules", "better-sqlite3"));',
        'const db = new Database(":memory:");',
        'db.pragma("journal_mode = WAL");',
        "db.close();",
        'console.log(`[build-desktop] addon ok (Node ${process.versions.node}, ABI ${process.versions.modules})`);',
      ].join("\n"),
      "utf8",
    );
    run("Verifying better-sqlite3 under Node 22", node.node, [verifyScript, report.standaloneDir], {
      cwd: workspace,
      env: nextBuildEnv(buildEnv),
    });

    await stageRuntime({
      workspace,
      standaloneDir: report.standaloneDir,
      fast: options.fast,
      node,
    });

    copyNodeRuntime(node.node);
    writeTauriConfig({ noBundle: options.noBundle });

    run(
      options.noBundle ? "Building Tauri release (no bundle)" : "Building Tauri release + NSIS installer",
      node.node,
      [
        TAURI_CLI,
        "build",
        "--config",
        BUILD_CONFIG,
        ...tauriCiArgs(process.env),
        ...(options.noBundle ? ["--no-bundle"] : []),
      ],
      { cwd: ROOT, env: tauriEnv(buildEnv) },
    );

    if (options.noBundle) {
      const exe = join(TAURI_TARGET_DIR, "release", "habit-tracker.exe");
      requireFile(exe);
      log(`Release executable: ${exe} (bundle skipped)`);
    } else {
      const installerExe = verifyInstaller();
      stageDistribution(installerExe);
      stageUpdaterFeed();
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[build-desktop] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
