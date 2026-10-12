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
**New Project > Existing folder** imports a copy of a folder on your computer as a new
project named after it; the folder itself is not changed. Its `.git` folder and build
files (`.aux`, `.log`, `.synctex.gz` …) are skipped, and the folder needs at least one
`.tex` file. The main document of a ZIP, folder or Git import is the file that reads as
the whole document: one with `\documentclass` that no other file includes, preferring a
title, sections and bibliography, more included files and text, a name like `main` or
`paper` (not `test`, `figure` or `response`), a shallower folder and a newer date.
Uploads have no size limit (the editor's upload,
ZIP and folder imports, History restores, project copies); free disk space is the limit.
A project holds up to 2000 files and folders, and a text file over 2 MB opens read-only
but still compiles. File names can't contain `* / \ : ? < > | "`, which Windows forbids,
so projects move between Windows and Linux; a ZIP or folder entry with such a name is
imported with `_` in its place. A new project's `\title` and `\author` compile whatever
the project is called: LaTeX's special characters are escaped, and characters pdfLaTeX
can't typeset by default (Greek, Cyrillic, CJK, emoji) become their base letter (ą → a)
or are left out. **Insert figure** saves an image with `% # { } \ ~ ^ $ &` in its name
replaced by `_`, since they break `\includegraphics`.
The main document, the one **Recompile** compiles, is semi-bold with a small home icon
in the file list; right-click another `.tex` file and choose **Set as main document** to
change it. A compile always uses the main document, even while another file with its
own `\documentclass` is open. The file list's sort button orders it **Auto** (the main
document, the files it includes in reading order, its bibliography and figures, then the
rest), by **Name** or by **Last modified**.
**Git:** **New Project > Git repository** clones a repository (HTTPS or SSH, any host).
**Existing folder** on a folder in a Git repository offers **Open linked**: the project
stays linked to that folder. **Tools > Set up Git** gives any other project a repository
in the app's data folder, with an optional remote. **Sync** (top bar, or **Tools > Sync
with Git**) lists the project's changes with a commit message; Enter commits them in the
folder, merges new commits from the folder and the remote into the project, and pushes.
Files reach the folder only then. Sync stops on uncommitted changes in the folder, and on
clashing edits, which **Keep my version** or **Use the remote version** settles (History
can undo). It never force-pushes or touches files the project doesn't hold (`.gitignore`,
CI files, other folders of the repository). While a linked project is open, the app fetches
every 2 minutes (no sign-in windows); when the remote or the folder has commits the
project lacks, Sync with Git asks on opening and before the next edit (held back until you
choose **Sync** or **Not now**), and the top bar's Sync button shows a dot. A failed
sign-in lists your public SSH keys to copy (or how to make one) and where to add them on
the Git host. **Tools > Git settings** changes the remote,
tests the connection, switches branch and stops syncing (the folder stays). SSH uses your
`~/.ssh` setup, then each key there on its own (a passphrase-protected key needs
ssh-agent); HTTPS uses your Git credential manager. The app stores no passwords or tokens.
A changed file over 100 MB, or over 1000 MB of project files, is refused. Git must be
installed (Windows: Git for Windows). **File > Show project folder** opens the linked
folder, or for a project without Git its compile folder, where edits are not saved.
**File > Back to your projects** returns to the project list (New project, imports).
**Tools > Change template** switches the main document between a standard article and
the AGU journal template (`agujournal2019`), or between AGU journals. The original stays
as it is: the result goes to a file next to it named for the template (`main.tex` →
`main_agu.tex`, and back to `main_article.tex`), which opens and becomes the main
document. A file already named so is edited in place. The switch rewrites the
class and title block, adds the class files and AGU's required sections as `=...=`
placeholders, and keeps the body text, except natbib/biblatex citations, which become
apacite's `\cite`/`\citeA` (natbib stays when the document has its own
`thebibliography`). Nothing is deleted: lines the other template cannot use (the class
line with its options, `\date`, `geometry`, `\journalname`, `\linenumbers`) are commented
out and come back on the switch back, and unfilled placeholders go again. AGU documents
also get a short preamble fix: `agujournal2019` (2019) predates LaTeX 2026-06, which
broke its tables, and its apacite citations fail when `hyperref` is loaded.
A main document that is already AGU, or a variant of it, is recognised and corrected:
the older `agujournal` class and AGUTeX (`\altaffilmark`), journal names written as
"GRL" or "Journal of Geophysical Research: Oceans", `\author`/`\maketitle` inside the
AGU class, natbib or a second apacite load, an old `\bibliographystyle`, extra
`\journalname` lines, and missing required parts (key points, Open Research, conflict of
interest, and a Plain Language Summary where the journal asks for one). The dialog lists
what it would correct, and the corrections go to the `_agu` file. amsart, revtex or
beamer title commands (`\address`, `\email`, frames) are not mapped, so such documents
need manual edits before they compile as AGU. Before a switch overwrites a file, it adds
a History label; **Revert** in the same dialog restores that file's text from before the
latest such switch (later edits to it are undone too; History keeps every version).
**Tools > Publication units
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

## Ubuntu (.deb)

`dist/local-overleaf-desktop_<version>_amd64.deb` (1.5 GB; 2.9 GB installed) runs on Ubuntu
22.04 and newer (x64).
Install it with apt, which also installs the few Ubuntu packages it uses (Perl for
latexmk and latexindent, Ghostscript for EPS figures, poppler-utils, fontconfig, git and
ssh for Git sync, and the usual Electron libraries):

```bash
sudo apt install ./local-overleaf-desktop_0.1.4_amd64.deb
```

Then open **Local Overleaf Desktop** from the applications menu, or run
`local-overleaf-desktop`. The package is self-contained otherwise: Node, MongoDB, Redis,
Nginx and TeX Live 2026 are inside `/opt/Local Overleaf Desktop`, and nothing is
downloaded at run time. Each user's projects, history and settings live in
`~/.local/share/LocalOverleafDesktop`; uninstalling (`sudo apt remove
local-overleaf-desktop`) leaves them.

Installing over an installed copy asks first, like the Windows installer: an update to a
newer version asks **Update?** (default yes); the same or an older version asks
**Overwrite?** (default no). Without a terminal or dialog to answer (for example
`DEBIAN_FRONTEND=noninteractive`), an update goes ahead and an overwrite or downgrade
stops without changing anything; to reinstall the same version unattended, first run
`echo 'local-overleaf-desktop local-overleaf-desktop/overwrite boolean true' | sudo
debconf-set-selections`. While the app is running, the install stops and asks you to
quit it. Projects move to the new version the next time it starts. With apt, the same
version needs `sudo apt install --reinstall ./<file>.deb` (apt otherwise reports it as
already installed).

TeX Live holds the collections most papers use (LaTeX, the recommended and extra LaTeX
packages, publisher classes, mathematics, graphics, BibTeX/Biber, XeTeX and LuaTeX,
the recommended fonts, and English and Western European languages) plus every package
in `config/tex-packages.txt`. Unlike MiKTeX on Windows it does not download a missing
package on first use; put such a `.sty` or `.cls` file in the project, or in
`~/texmf/tex/latex/` for every project.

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

For Ubuntu, `bash scripts/build-deb.sh` builds the `.deb` in an Ubuntu 22.04 Docker
container (Docker Desktop's WSL 2 engine on Windows): Redis, Nginx and the native Yarn
packages compiled there need only 22.04's glibc. Inside it, `scripts/prepare-runtime.sh`
(the Linux counterpart of `prepare-runtime.ps1`, usable on Ubuntu directly) downloads
Node and MongoDB with pinned SHA-256 hashes, compiles Redis and Nginx, installs TeX Live
from `config/texlive.profile`, and runs the TeX check. The container is kept, so a
rebuild repeats only what changed (`--clean` starts over). The package is compressed with
zstd, which Ubuntu 22.04's dpkg reads (packaging takes 1 minute; xz took 16, for a 1.1 GB file).
`bash scripts/check-deb.sh` then installs the result in clean 22.04 and 24.04 containers
and checks it (see Checks).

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

## Move to another computer

`node scripts/export-dev.mjs` packs this checkout into `dist/portable` (about 4.6 GB) for
another Windows PC or a Linux machine; the `README.txt` it writes there lists the restore
commands, and `SHA256SUMS.txt` the checksums. `overleaf-desktop.bundle` holds the whole git
history; `uncommitted.patch` and `untracked.tar` hold work not committed yet.
`dependencies.tar` holds Yarn and its offline cache, which includes the Linux and macOS
native packages. `windows.tar` holds the prepared Windows tools: `runtime` (Node, MongoDB,
Redis, Nginx, Perl, MiKTeX), Electron and the natively built Yarn packages, so another
Windows PC needs neither `prepare-runtime.ps1` nor C++ build tools. After unpacking it,
two MiKTeX commands rebuild the font configuration, whose paths name the old folder.
Workspaces (`.dev-profile`, `%LOCALAPPDATA%\LocalOverleafDesktop`), build outputs and
MiKTeX's repository token stay behind; download projects as ZIP files to move them.

On Linux (tested in WSL Ubuntu 24.04 with Node 24.20.0), Yarn installs from the offline
cache even with its network disabled (`YARN_ENABLE_NETWORK=0`; `CYPRESS_INSTALL_BINARY=0`
skips Cypress's 800 MB test browser, and `npm_config_nodedir` pointing to the Node folder
gives node-gyp its headers offline). `npm test` then passes and `npm run build:frontend`
builds. The app itself does not run on Linux yet: `config/runtime.json`,
`config/downloads.json` and `scripts/prepare-runtime.ps1` name only Windows builds of
Node, MongoDB, Redis, Nginx, Perl and MiKTeX, and `scripts/prepare-tex.mjs` prepares
MiKTeX. A Linux port starts there, for example with TeX Live in place of MiKTeX.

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
node scripts/check-git.mjs
bash scripts/check-git-ssh.sh   # Docker: SSH keys against a real sshd
```

The HTTP check imports a synthetic multi-file project, tests sessions/CSRF and
redirects, compiles/downloads its PDF, exports its ZIP, reads history, and checks
both SyncTeX directions, word count and latexindent formatting. It also switches a
project to AGU (GRL), which writes main_agu.tex as the new main document and leaves
main.tex unchanged, compiles it with BibTeX, changes the journal in place, switches
back to main_article.tex and to AGU again (updating main_agu.tex), reverts twice, and
checks that a folder named like the target file is refused. Then the file and name rules:
new projects named with LaTeX special characters, accents, Greek, CJK and emoji compile; a
120 MB file uploads and downloads unchanged; a file uploaded with a folder path lands in
that folder; **Existing folder** imports a folder without its build files and `.git`, and
refuses one without a `.tex` file, a path outside the folder, a count mismatch and two
names that collide; **Make a copy** copies a project with folders; deleting a folder with
a file in it reaches History; files in subfolders are not listed as compile output, also
on an incremental compile; **Stop** ends a compile in a project with a folder; and a ZIP
import picks the paper over a short `formula.tex` beside it, takes a tab in the `\title` and cleans a name
Windows forbids. It creates test projects only in the
active workspace; use the development profile for checks. Receipts and PDFs are
saved under `.dev-profile/verification`. The TeX check uses paths with spaces and
an accent, disables installation and points the repository to an unavailable
loopback address. It does not disable the computer's network adapters. It includes
the template switcher's AGU output for the biblatex example (with `hyperref` and a table,
which need the AGU fix), its conversion back, and an AGU variant (older class, "GRL",
`maketitle`, apacite loaded with options) after correction.
The example check creates one "Local images example" project, verifies all three
image files are exported, then compiles it through the running application's API.
The `.deb` check (`scripts/check-deb.sh`) installs the package with apt in clean Ubuntu
22.04 and 24.04 containers and, as a normal user, runs the HTTP check against the
installed services and every TeX check from `/opt/Local Overleaf Desktop` (a path with
spaces). Over the installed copy it then checks that the same version is refused
without consent and overwritten with it, that an update installs and keeps an earlier
project, that a downgrade is refused, and that nothing is replaced while the app runs.
Last, it starts the Electron app on Xvfb and saves a screenshot of the window in `dist/`.
The editor UI check drives a visible Electron window with real mouse and keyboard input:
right-click "Go to code location" in the compiled PDF (and Shift, Escape, scroll,
double-click); latexindent from the right-click menu, the Format menu and Shift+Alt+F
on a selection, with one-step undo; the file view's PDF scale and on-screen-only
drawing at high zoom; the window title; the main document's mark in the file list, Recompile compiling the main document while
another file is open, right-click "Set as main document"; and the Tools menu (an AGU
switch that opens main_agu.tex as the new main document, with no "updated externally"
popup, and the PU estimate); **New project > Existing folder** with a folder chosen through
the picker; the file list's Auto and Name order; Git (clone, Sync with Enter, Open linked);
and **Insert figure** saving "50% growth.png" as "50_ growth.png".
The Git check runs on local repositories (no network): clone, Sync both ways, conflicts,
renames, the 100 MB limit, a refusing hook, a linked subfolder, Set up Git, branch switch
and unlinking; `check-git-ssh.sh` checks the SSH key search, host keys and a read-only
account against sshd in a container.
`npm test` also covers the template converter (with AGU variants, journal-name
matching and the `_agu` file names) and the PU estimator (agu_pu.py's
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
