# 08: Exclude unused artifacts from the desktop runtime package

**What to build:** The packaged desktop runtime omits installer EXEs, sharp/libvips and TypeScript, reducing the runtime by roughly 66 MB while installer builds and development/build tooling keep working.

**Blocked by:** None (can start immediately)

**Status:** open

- [ ] The built desktop runtime contains no `installer/*.exe`, sharp/libvips or TypeScript files.
- [ ] Installer builds and development tooling still work; installer artifacts are still generated for release.
- [ ] The packaged app starts and serves the app and database normally.
- [ ] Verification checks the built package contents, and no runtime code depends on the excluded files.

## Result

<Filled in by /implement: what changed, files touched, checks run. Leave blank until done.>
