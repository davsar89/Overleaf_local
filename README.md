# Local Overleaf Desktop (Windows development release)

Full Overleaf Community Edition 6.3.0, with one automatically created local user,
an Electron window, and private Windows services and TeX installation. This is
an independent adaptation, not an official Overleaf release. See VALIDATION.md
for completed checks and outstanding acceptance tests.

The installer is about 0.9 GB. The source checkout keeps the upstream application in
one directory; the desktop layer adds one shared launcher and a thin window.
Generated staging directories and download caches are disposable. The companion
source ZIP excludes these caches and personal workspace data.

## Install and use

Run the `.exe` in `dist`, then open **Local Overleaf Desktop** from the Start menu.
The installer is unsigned. It includes Node, MongoDB, Redis with its Cygwin DLLs,
Nginx, portable MiKTeX and Perl. WSL and Docker are not used by the Windows app.
First launch prepares the writable TeX copy and font cache; subsequent launches
reuse it. The startup screen shows the current stage and a bar of completed
steps; it does not estimate remaining time. Project files, history, databases, downloaded packages, settings and
logs live in `%LOCALAPPDATA%\LocalOverleafDesktop`. Quit the application to flush
documents/history and stop its services. Ordinary uninstall leaves this folder.
The window's close button asks **Are you sure you want to quit?**; **No** is the
default. **Yes** waits for every open Electron/Chrome editor to acknowledge its
edits, flushes documents and history, cancels active compilation, and stops the
services. A failed save leaves the workspace open with **Retry / Keep open**.
The progress window blocks new edits while saving; normal exit has no fixed delay.
Setup asks **Overwrite** or **Abort** when the selected installation already has
the same version. Silent same-version setup exits with code 2 without changing it.
The app uses original leaf-and-page artwork; the installer adds a download badge.
`scripts/make-icons.ps1` regenerates both icons using Windows drawing APIs.
**New Project > Example Project** includes EPS, PDF and PNG images and the LaTeX
that displays them. Their original drawing source is `test/fixtures/image-source.tex`.
Opening a PNG, JPEG, GIF, PDF or EPS file previews it with zoom buttons, fit to
page and Ctrl+wheel/pinch zoom. EPS is converted for the preview by the bundled
`epstopdf`, the same converter LaTeX uses, so it shows the figure as compiled.
To format LaTeX, right-click the code or open **Format** and choose **Format document
(latexindent)**, or press Shift+Alt+F. With text selected it formats only those lines.
It uses the bundled latexindent with the editor's 4-space indent; nothing is downloaded.
**Tools > Change template** switches the main document between a standard article and
the AGU journal template (`agujournal2019`), or between AGU journals. It rewrites the
class and title block, adds the class files and AGU's required sections as `=...=`
placeholders, and keeps the body text, except natbib/biblatex citations, which become
apacite's `\cite`/`\citeA` (natbib stays when the document has its own
`thebibliography`). Nothing is deleted: lines the other template cannot use (the class
line with its options, `\date`, `geometry`, `\journalname`, `\linenumbers`) are commented
out and come back on the switch back, and unfilled placeholders go again. AGU documents
also get a short preamble fix: `agujournal2019` (2019) predates LaTeX 2026-06, which
broke its tables, and its apacite citations fail when `hyperref` is loaded. Choosing the
same journal adds the fix to an AGU paper that lacks it. amsart, revtex or beamer title
commands (`\address`, `\email`, frames) are not mapped, so such documents need manual
edits before they compile as AGU. Each switch first adds a History label; **Revert** in the
same dialog restores the main document's text from before the latest switch (later
edits to it are undone too; History keeps every version). **Tools > Publication units
(AGU)** estimates PU = words/500 + figures + tables with a port of
[agu_pu.py](https://github.com/davsar89/AGU_JGR_GRL_publication_units_counter_tex_pdf),
reading citation lengths from the last compile's bibliography. AGU computes the final
number from the counts entered at submission. A workspace created by an earlier version
has a TeX copy without the AGU packages (apacite, lineno, soul); its first AGU compile
downloads them. New workspaces include them.

The public endpoint is `http://localhost:8784`. All services bind to loopback;
internal services use `127.0.0.3`. Only one native instance can use these ports.
The editor and authenticated internal API share one process on internal port 4000.
A conflicting port produces a specific error before any databases are started.
This is one personal workspace, shared by local browser sessions. LaTeX runs
with the current user's Windows permissions; compile documents you trust.

The included examples are in `test/fixtures`. `config/tex-packages.txt` lists
the selected package families; `config/tex-installed.csv` records the installed
package versions. pdfLaTeX, XeLaTeX, LuaLaTeX, latexmk, BibTeX, Biber, SyncTeX,
texcount, PDF/image tools, scientific classes, graphics and common fonts are
included. Missing MiKTeX packages install noninteractively into the private copy.
Compilation never requests a distribution-wide update. Packages needing external
programs (for example Python/Pygments, R, Pandoc or Inkscape) are not covered.

## Develop in Chrome or Electron

Use Node 24.20.0 (also present in `runtime/node/node-v24.20.0-win-x64`). From this
directory, with that directory on the current terminal's PATH:

```powershell
npm run dev:browser
npm run dev:desktop
```

Run one command at a time. Both use the same backend, compiler and frontend.
Development data is in `.dev-profile`, separate from the installed app.
Webpack watches frontend sources and emits source maps; reload Chrome after
`webpack compiled` appears in `.dev-profile/logs/webpack.log`. The initial full
build is slower than subsequent builds. Existing assets remain usable while it
builds. Backend edits require restarting. Set `$env:OVERLEAF_INSPECT='web'` before
launch to expose that service's Node inspector on `127.0.0.1:9230`.

To stop browser mode from another terminal:

```powershell
node scripts/stop.mjs --dev
```

It returns once documents are saved and every service has exited, so the ports
are free for a restart. If an open editor has not confirmed its edits, it
reports why and leaves the workspace running; reload that tab and retry.

Press Alt to show the application menu, which opens the browser and logs. Electron's renderer has
Node integration disabled, context isolation and sandboxing enabled. The editor
uses ordinary HTTP/WebSockets and has no Electron dependency.

## Build

The `upstream` directory contains the exact CE 6.3.0 application source exported
from the previously tested installation, plus the Windows patches. No matching
6.3.0 source tag was available in the public repository during this build, so
rebuilding uses this supplied tree rather than guessing a different upstream tag.

On Windows x64, install Visual Studio C++ Build Tools and Python for building
native Node addons (build-time requirements only). Then:

```powershell
pwsh -File scripts/prepare-runtime.ps1
# With the bundled Node directory on this shell's PATH:
npm run test
npm run build:frontend
npm run dist
```

`build:frontend` also regenerates the precompiled page templates, which production
mode loads at startup without comparing them to their `.pug` sources.
`config/downloads.json` pins runtime archives and SHA-256 hashes. Yarn 4.18.0
rebuilds native dependencies for Windows. `scripts/patch-upstream.mjs` records
the compatibility edits. The unused legacy `mmmagic` addon is removed; the live
file detector uses `file-type`. `scripts/prepare-tex.mjs` provisions portable
MiKTeX without registry/PATH changes, installs the selected packages, primes the
examples, then checks them with the package installer disabled. MiKTeX's online
repository can evolve; the shipped installer and package manifest identify this
release's exact prepared runtime.

`scripts/stage.mjs` selects the runtime dependency closure and excludes test
profiles, logs, temporary build caches and repository tokens. electron-builder
produces a per-user NSIS installer. No signing certificate or publishing is used.
Source materials and third-party notices accompany the build. The modified
Overleaf source is also present in the installed `resources/server/upstream`.

To reclaim temporary build space, run `powershell -File scripts/cleanup.ps1 -CheckOnly`
for a preview, then use `-Apply` to remove the listed folders. The default is also
preview-only. Close the app and finish builds first. This removes download/staging
caches and the two named disposable test profiles; it preserves source, runtimes,
release installers and the installed workspace. Packaging excludes native build
object files and checks the default installation paths against NSIS's length limit.

## Checks

```powershell
npm test
# Start dev:browser or dev:desktop first:
npm run check
node scripts/check-tex.mjs
node scripts/check-cancellation.mjs
node scripts/check-tex.mjs --images-only
node scripts/check-example.mjs
npx electron scripts/check-editor-ui.mjs
```

The HTTP check imports a synthetic multi-file project, tests sessions/CSRF and
redirects, compiles/downloads its PDF, exports its ZIP, reads history, and checks
both SyncTeX directions, word count and latexindent formatting. It also switches a
project to AGU (GRL), compiles it with BibTeX, changes the journal and reverts twice
to the original text. It creates test projects only in the
active workspace; use the development profile for checks. Receipts and PDFs are
saved under `.dev-profile/verification`. The TeX check uses paths with spaces and
an accent, disables installation and points the repository to an unavailable
loopback address. It does not disable the computer's network adapters. It includes
the template switcher's AGU output for the biblatex example (with `hyperref` and a table,
which need the AGU fix) and its conversion back.
The example check creates one "Local images example" project, verifies all three
image files are exported, then compiles it through the running application's API.
The editor UI check drives a visible Electron window with real mouse and keyboard input:
right-click "Go to code location" in the compiled PDF (and Shift, Escape, scroll,
double-click); latexindent from the right-click menu, the Format menu and Shift+Alt+F
on a selection, with one-step undo; the file view's PDF scale and on-screen-only
drawing at high zoom; the window title; and the Tools menu (a live AGU switch with no
"updated externally" popup, the PU estimate, and revert).
`npm test` also covers the template converter and the PU estimator (agu_pu.py's
LaTeX tests with their inputs and expected counts), close confirmation and the NSIS same-version guard; the
Windows NSIS check uses the compiler downloaded by electron-builder.

Version 0.1.1 measured median HTTP readiness of 18.2 seconds and complete idle
shutdown of 1.06 seconds on the development computer (five launches each).
The previous build measured 27.8 and 15.0 seconds. First launch of a fresh profile,
including the private TeX copy and font cache, took 59 seconds. Windows copies the
bundled TeX tree with its native parallel copy tool; an interrupted copy is retried.
See VALIDATION.md for measurement limits and the tested editing workflows.

With the application closed, repeat lifecycle checks using the installed server
directory and a profile directory as the first two arguments:

```powershell
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE timing 5
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE workflows 2
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE cancel-startup 1
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE stop-cli 1
```

`stop-cli` stops through `scripts/stop.mjs`, as a terminal user would, instead of
the desktop shell's IPC.

The workflow check creates and removes its own synthetic project. It tests two
WebSocket clients, an unresponsive client, delayed edits, compilation cancellation,
exact contents after restart, history, PDF output and shutdown. A fresh profile
uses the bundled TeX seed; allow extra time and disk space for that first launch.

For a fresh private TeX copy, set `OVERLEAF_TEX_ROOT` to its root and run
`node scripts/check-download.mjs`. This configures an unreachable proxy only
inside that private test copy, restores its settings, and checks a network error, automatic
installation of the intentionally unbundled `tikzducks`, then an offline compile.

Windows is the packaged platform. POSIX path checks can run with Linux Node in
WSL (`node --test test/paths.test.mjs`); no Linux desktop installer is provided.
