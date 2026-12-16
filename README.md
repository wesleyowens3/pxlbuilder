# PXLBuilder

disguise prep tools by PXLBOX.

- **Stage** — turn heavy Vectorworks OBJ exports into light disguise props: one OBJ per class, metres, Y up, shared origin.
  Per class: simplify, keep full detail, bounding boxes, or leave out. Welds duplicate vertices, drops tiny parts and stacked duplicates,
  and protects thin parts (drapes, panels) that simplification would otherwise erase.
  Removes stacked duplicate faces (they flicker in disguise); optionally keeps only one side of double-sided faces.
- **Screens** — import one or more Vectorworks OBJs; each file gets its own raster and UV map, and *Export all files*
  writes every file into its own folder. *Show all files* in the 3D view draws every file's screens together. In each file, find the LED walls and projection surfaces (cabinets merged into one screen each),
  rebuild each as a clean quad (or keep its front faces), and UV map it into a shared raster at its native resolution
  (size ÷ pixel pitch). Adjust each screen's raster area in the UV editor (move, resize, rotate 90°, flip), check it on the
  3D view with a test pattern, and export per-screen or combined OBJs with UVs, plus the raster test pattern (.png) and a layout sheet (.csv).
  Screens sit a few millimetres in front of their cabinets (5 mm by default) so they never z-fight with the Stage export.
- **DMX Screens** — lay out pixel fixtures on a raster, patch them, and export a disguise DMX table (`x,y,universe,channel`).
  Imports Resolume Advanced Output (Lumiverse) XML, GDTF fixtures and OBJ meshes, and builds a whole table from
  **xLights** `xlights_networks.xml`: each output's description (`First Branch:TT1-TT4, Branch Count:4`) becomes branches,
  rings become rows, and every pixel gets the universe and channel xLights uses. Branch wiring: Std (pixel 1 top-left),
  Top (pixel 1 bottom-left) or a custom grid pasted from a spreadsheet.
  Double-click a fixture to move its strips (columns or rows of pixels) one by one; the fixture stays one group
  and its patch does not change.
  **disguise project link (desktop):** open a table CSV straight from a Designer project (it is rebuilt as editable strips,
  pixel for pixel), or link a table you built here to one. *Save to disguise* overwrites that file in place and first copies
  the current version to `backup/<name>_YYYY-MM-DD_HH-MM-SS.csv` next to it. If Designer has the file locked, nothing is
  overwritten and you can save under a new name instead.

Reference result (663 MB Vectorworks 2016 OBJ, 7.8M triangles, 4 classes): 424k triangles, 11 MB across 4 files on the
Balanced preset, about 8 s to load and optimise.

## Install

Download the latest zip for your computer from **[Releases](https://github.com/wesleyowens3/pxlbuilder/releases/latest)**:
Mac Apple Silicon (M1–M4), Mac Intel, or Windows. PXLBuilder checks for new versions when it starts
(and from *Check for Updates…* in the app menu on Mac, or the Help menu on Windows).

**macOS** — unzip and drag `PXLBuilder.app` to Applications.
Until the builds are signed with an Apple Developer ID, macOS blocks the first launch of each new version:
open it once, then go to **System Settings → Privacy & Security** and click **Open Anyway**. No Terminal needed.
Once the signing secrets below are set, releases open with a normal double-click.

**Windows** — unzip anywhere and run `PXLBuilder.exe`. SmartScreen may warn because the build is not code-signed:
choose *More info → Run anyway*.

## Releasing a new version

1. Bump `version` in `package.json` (e.g. `1.2.0`) and push to `main`.
2. The **Release** workflow sees that `v1.2.0` has no release yet, builds macOS (Apple Silicon + Intel) and Windows,
   and publishes them as release `v1.2.0`. Pushes that don't change the version build nothing.

Run the workflow by hand from the Actions tab for test builds (attached to the run, not published).

## Signing macOS builds (Apple Developer ID)

Add these repository secrets (**Settings → Secrets and variables → Actions**). With them in place, every release is signed
and notarised by Apple and opens without warnings. Without them, builds are ad-hoc signed (the *Open Anyway* step above).

| Secret | What it is |
|---|---|
| `MAC_CERT_P12` | Your **Developer ID Application** certificate exported from Keychain Access as .p12, base64-encoded (`base64 -i cert.p12 \| pbcopy`) |
| `MAC_CERT_PASSWORD` | The password you set when exporting the .p12 |
| `MAC_SIGN_IDENTITY` | The certificate name, e.g. `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | The Apple ID email of your developer account |
| `APPLE_APP_PASSWORD` | An app-specific password from [account.apple.com](https://account.apple.com) → Sign-In and Security |
| `APPLE_TEAM_ID` | Your 10-character Team ID from [developer.apple.com/account](https://developer.apple.com/account) |

## Develop

    npm install
    npm start          # build app/ from src/app.html and launch
    npm run package    # local test packages in release/ (releases are built by GitHub Actions)

- `src/app.html` — the whole app (UI + logic). Edit this, not `app/`.
- `build.js` — writes `app/index.html` (offline desktop build with local fonts and libraries) and `dist/pxlbuilder-web.html` (hosted version).
- `src/stage-core.js` — Stage and Screens engine (streaming OBJ parser, weld, simplify, screen detection, export). Runs in a Web Worker; also loads in Node for tests.
- `main.js`, `preload.js` — Electron window, native menus, open/save dialogs, streaming of large OBJ files, update check.
- `.github/workflows/release.yml` — builds, signs and publishes releases.

You can also launch the app with an `.obj` path (or use Open With) to load it straight into Stage.

## Keyboard

| | |
|---|---|
| ⌘/Ctrl O · S · E | Open · Save project · Export CSV |
| ⌘/Ctrl ⇧S | Save to linked disguise table |
| ⌘/Ctrl Z · ⇧⌘Z / Ctrl Y | Undo · Redo |
| ⌘/Ctrl D · Alt-drag | Duplicate |
| R · ⇧R | Rotate selection ±90° |
| ⌘/Ctrl I | Import Vectorworks OBJ into Stage |
| ⌘/Ctrl ⇧I | Import Vectorworks OBJ into Screens |
| ⌘/Ctrl ⇧1 · ⇧2 · ⇧3 | Stage · Screens · DMX Screens |
| ⌘/Ctrl 1 · 2 · 3 | Raster · 3D · Patch table (DMX) |
| ⌘/Ctrl 0 | Fit view |
| Arrows · ⇧ Arrows | Nudge 1 px · 10 px |

Fonts: Archivo and JetBrains Mono, SIL Open Font License (see `app/fonts`).
