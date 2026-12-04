# Local Overleaf Desktop

Overleaf Community Edition 6.3.0 as a desktop app for **Windows** and **Ubuntu**: the full
Overleaf editor on your own computer, with its own TeX, no account and no internet needed.
Every project is a folder on disk that the editor and other programs (another editor, an AI
agent) both edit. It adds Git sync and tools for AGU and EGU/Copernicus journals.

This is an independent adaptation, not an official Overleaf release.

![Local Overleaf Desktop editor with live PDF preview](docs/screenshot.png)

- [Install](#install)
- [What it adds to Overleaf](#what-it-adds-to-overleaf)
- [Where your data is](#where-your-data-is)
- [Build from source](#build-from-source)
- [Develop](#develop)
- [Checks](#checks)
- [Repository layout](#repository-layout)

Every feature and check in detail: [docs/REFERENCE.md](docs/REFERENCE.md).
Test record: [VALIDATION.md](VALIDATION.md).
Remaining conversion limits and manual workarounds: [REMAINING-LIMITATIONS.md](REMAINING-LIMITATIONS.md).

## Install

### Windows (x64)

1. Run `Local Overleaf Desktop Setup <version>.exe` (unsigned).
2. Open **Local Overleaf Desktop** from the Start menu.

- The first launch prepares a private TeX copy and font cache (about a minute).
- Node, MongoDB, Redis, Nginx, MiKTeX and Perl come with the app; it doesn't use WSL or
  Docker.
- A LaTeX package that isn't included is downloaded the first time a document uses it.
- Updates keep projects and settings. Reinstalling the same version asks **Overwrite**
  or **Abort**; close the app normally before running setup.

### Ubuntu 20.04 and newer (x64)

```bash
sudo apt install ./local-overleaf-desktop_0.2.15_amd64.deb
```

Then open **Local Overleaf Desktop** from the applications menu, or run
`local-overleaf-desktop`.

- The package is 1.5 GB (2.9 GB installed): Node, MongoDB, Redis, Nginx and TeX Live 2026.
  apt adds a few Ubuntu packages (Perl, Ghostscript, Git, SSH, the Electron libraries).
- Nothing is downloaded while it runs. For a LaTeX package that isn't included, put its
  `.sty` or `.cls` in the project, or in `~/texmf/tex/latex/` for every project.
- Installing over an installed copy asks first: **Update?** (yes by default) for a newer
  version, **Overwrite?** (no by default) for the same or an older one.

## What it adds to Overleaf

**Projects and files**

- **Every project is a folder on disk**, as in a desktop LaTeX editor. A new project gets
  one in `Documents/Local Overleaf`. **Open folder** opens the project of any folder, or makes
  one (asking which file is the main document when there are several), or lets an existing
  project take the folder; a folder never has two projects. What you type reaches the file
  within about a second, and what another editor or
  an AI agent saves there appears in the open editor, with no popup. When both change a file
  at once, the save on disk wins on the lines it changed and the lines next to them; your
  typing on other lines is kept.
- The project holds the files LaTeX uses (text files, images, fonts, data tables); other
  files (data, archives, build files, dot folders) stay in the folder only. Each compile
  writes `<main>.pdf` and `<main>.log` next to the main document. Deleting a project keeps
  its folder.
- The main document is guessed: the file that reads as the whole paper. Change it with
  right-click > **Set as main document**. It is shown semi-bold with a home icon.
  Supplementary material is only preferred when explicitly selected or when no manuscript
  candidate exists. A copy in an archive folder (`old/`, `backup/`, `archive/` ...) is never
  picked while another document exists, and the main document moved into one is replaced.
  Opening a project opens its main document, selected in the file list with its folder
  expanded, and the editor follows a new one the app picks. Changing the main document clears the previous preview and compiles the
  new main document, including after a template change and with auto compile off.
  Builds have no extra cooldown; typing is debounced and builds for one project run
  one at a time.
- The file list sorts **Auto** (the main document, then its files in reading order), by
  **Name** or by **Last modified**.
- Uploads and imports have no size limit, and a compile or a copy takes up to 256 MB of text
  (upstream stopped at 7 MB); file names that Windows forbids are fixed on import.

**Editor**

- Previews of PNG, JPEG, GIF, PDF and EPS files, with zoom.
- **Format document (latexindent)**: right-click, the **Format** menu, or Shift+Alt+F.
- **Go to code location in PDF** marks the word at the cursor and its sentence, not the
  whole paragraph; right-clicking the PDF offers **Copy** and **Go to code location**.
- **Insert figure** renames images whose names would break `\includegraphics`.

**Git**

- Git works in the project's folder. A project whose folder is in a Git repository syncs
  with it; Sync stages only the project's files (new ones too, unless `.gitignore` lists
  them), never the repository's others.
- **New project > Git repository** clones a repository (HTTPS or SSH, any host) into
  `Documents/Local Overleaf` and opens it.
- **Tools > Set up Git** makes any other project's folder a repository, with an optional
  remote.
- **Sync** (top bar, or **Tools > Sync with Git**) commits your edits, merges new commits
  and pushes. Clashing edits stop it with **Keep my version** / **Use the remote version**.
- While the project is open, the app checks for new commits every 2 minutes. When there
  are some, it asks you to sync before you edit.
- A failed sign-in shows your SSH keys to copy and where to add them on GitHub, GitLab or
  your Git server.

**Journal templates**

- **Tools > Change template** converts a paper between a preprint for arXiv or ESSOAr
  (`<name>_arxiv.tex`: plain `article`, `\pdfoutput=1`, 2.5 cm margins), AGU journals and
  EGU/Copernicus (GMD or ACP), and back, into a new file next to the original.
  Every draft a switch makes numbers its lines; **Format > Line numbers in PDF** (also in the
  editor's right-click menu) turns them off or on.
- **Tools > Authors and affiliations** adds, removes and reorders authors and affiliations and
  numbers the affiliations by first use. It keeps the paper's own form (AGU, Copernicus,
  authblk). In the editor, the main document's author block is then changed only there: typing
  in it opens the dialog.
- **Tools > Export with inline bibliography** writes `main_submit.tex`: the paper with the
  last compile's bibliography written in, for submission as one `.tex` (as AGU accepts).
- **Tools > Publication units (AGU)** estimates the paper's publication units.

**Desktop**

- **File > Show project folder** opens the project's folder; **File > Back to your
  projects**.
- Closing the window asks first, then saves everything before the services stop.

## Where your data is

| | Windows | Ubuntu |
|---|---|---|
| Project folders (new projects) | `Documents\Local Overleaf` | `~/Documents/Local Overleaf` |
| History, settings, logs | `%LOCALAPPDATA%\LocalOverleafDesktop` | `~/.local/share/LocalOverleafDesktop` |
| The app | per-user install | `/opt/Local Overleaf Desktop` |
| Uninstalling | keeps your data | `sudo apt remove local-overleaf-desktop` keeps your data |

The window shows `http://localhost:8784`, or the next free port when another program holds
that one. All services listen on this computer only. LaTeX runs with your own
permissions, so compile documents you trust.

## Build from source

This repository holds everything needed to build both installers. The scripts download the
rest at fixed versions and check each download.

| Part | Comes from | Fixed by |
|---|---|---|
| Overleaf CE 6.3.0, with the desktop changes | `upstream/` in this repository | Git |
| The desktop app, scripts and configuration | this repository | Git |
| Node, MongoDB, Redis, Nginx, Perl (Windows) | `config/downloads.json` | version and SHA-256 |
| MiKTeX's installer (Windows) | `config/downloads.json`: miktex.org's newest | SHA-256: a new release stops the build until its hash is updated there |
| Node, MongoDB, Redis and Nginx sources (Ubuntu); Yarn | `scripts/prepare-runtime.sh` | version and SHA-256 |
| JavaScript packages | the npm registry and GitHub; the six Yarn builds from Git sources are kept in `upstream/.yarn/cache` | `package-lock.json` and `upstream/yarn.lock`, with checksums |
| Electron and the installer builder | npm and electron-builder | `package-lock.json` |
| TeX packages | MiKTeX's and TeX Live's online repositories | **not fixed**: a build takes the current versions |

### Windows installer (.exe)

**Build it on Windows only.** A Windows installer built on Linux (with Wine, from an older
release's runtime) is broken: 0.2.15's was, and that release was withdrawn.

Needs Windows x64, Git, PowerShell 7, Visual Studio C++ Build Tools and Python (for the
native Node packages), about 20 GB free and 30 minutes. Keep the checkout's path short (under
about 50 characters): the build's deepest files come close to Windows' 260-character limit.

```powershell
pwsh -File scripts/prepare-runtime.ps1     # tools, packages and MiKTeX
$env:PATH = "$PWD\runtime\node\node-v24.20.0-win-x64;$env:PATH"
npm test
npm run build:frontend
npm run dist                                # dist\Local Overleaf Desktop Setup <version>.exe
```

The Windows build uses low-compression ZIP and extracts directly into the installation
folder. It omits Perl's compiler toolchain but keeps the complete TeX distribution.
Close the app normally before installing an update; setup refuses to stop it for you.

### Ubuntu installer (.deb)

Needs Docker (on Windows, Docker Desktop with WSL 2). With 14 GB of memory or more, both scripts
keep their bulk in memory, which spares the disk; with less, it stays on the container's disk.

```bash
bash scripts/build-deb.sh     # dist/local-overleaf-desktop_<version>_amd64.deb
bash scripts/check-deb.sh     # installs it in clean Ubuntu 20.04, 22.04 and 24.04, and checks it
```

- It builds in an Ubuntu 20.04 container, so the package runs on 20.04 and newer. MongoDB is
  its 20.04 build, with 20.04's OpenSSL 1.1 beside it (newer Ubuntu releases no longer carry it).
- The container is kept, so a rebuild repeats only what changed; `--clean` starts over.
- On Ubuntu itself, the same steps are `bash scripts/prepare-runtime.sh` (the apt packages
  it needs are listed at its top), `npm run build:frontend` and `npm run dist:linux`.

### From an installer alone

Each installer holds this repository with its whole history, so it is enough to start
again from. `<app>` is the install folder: `%LOCALAPPDATA%\Programs\Local Overleaf Desktop`
on Windows, `/opt/Local Overleaf Desktop` on Ubuntu.

```bash
git clone "<app>/resources/source/overleaf-desktop.bundle" overleaf-desktop
cd overleaf-desktop
git apply --binary "<app>/resources/source/uncommitted.patch"   # when there is one
```

- On Windows, clone into a short path (such as `C:\src`).
- `uncommitted.patch` holds the edits the installer was built with but not committed.
- Without installing, 7-Zip opens the `.exe`: the app is in `$PLUGINSDIR\app-64.7z`.
- Then build as above. The pinned downloads come from their public sites; the installed
  app's `resources/server/runtime` has the same Node, MongoDB, Redis, Nginx, Perl and TeX.

How the build fits together, cleaning up, and moving a prepared checkout to another
computer: [docs/REFERENCE.md](docs/REFERENCE.md#build).

## Develop

With `runtime\node\node-v24.20.0-win-x64` on PATH, run one of:

```powershell
npm run dev:browser     # in Chrome
npm run dev:desktop     # in the app's window
node scripts/stop.mjs --dev
```

- Development data is in `.dev-profile`, apart from the installed app. To run beside an
  installed instance, set `OVERLEAF_INTERNAL_HOST=127.0.0.4` with `--dev`, and a profile of
  its own (`OVERLEAF_DESKTOP_PROFILE`): a profile's database keeps the address it was
  created at. The checks follow `OVERLEAF_CHECK_URL` and `OVERLEAF_INTERNAL_HOST`.
- Frontend edits rebuild by themselves: reload after `webpack compiled` appears in
  `.dev-profile/logs/webpack.log`. Backend edits need a restart.

## Checks

Start the development server first (`npm run dev:browser`); `npm test` doesn't need it.
The checks use `http://localhost:8784`; when the server reports another port, set
`OVERLEAF_CHECK_URL` to its address.

| Command | Checks |
|---|---|
| `npm test` | unit tests: paths, template converter, PU estimator, Git runner, installer guards |
| `node scripts/check-copernicus.mjs` | GMD/ACP conversions, offline compilation, support files and History/revert |
| `npm run check` | through HTTP: imports, compiling, PDF and its compression level, ZIP, history, SyncTeX, AGU switch, file rules |
| `node scripts/check-folder.mjs` | the project's folder: edits both ways, merges, renames, compile output, Open folder |
| `npx electron scripts/check-editor-ui.mjs` | the editor with real mouse and keyboard; saves screenshots (Ubuntu: under `xvfb-run -a -s "-screen 0 1700x1200x24"`, as the window is 1600 px wide) |
| `node scripts/check-git.mjs` | Git sync in the project's folder, on local repositories |
| `bash scripts/check-git-ssh.sh` | SSH keys against a real SSH server (Docker) |
| `node scripts/check-tex.mjs` | TeX engines and packages, with downloads turned off |
| `node scripts/check-example.mjs` | the example project with images |
| `node scripts/check-cancellation.mjs` | stopping a running compile |
| `bash scripts/check-deb.sh` | the `.deb` in clean Ubuntu containers |

What each check covers: [docs/REFERENCE.md](docs/REFERENCE.md#checks).

## Repository layout

| Path | Holds |
|---|---|
| `desktop.cjs`, `desktop-preload.cjs` | the app's window |
| `scripts/` | start, stop, build and check scripts |
| `config/` | services, installers, pinned downloads, TeX package lists |
| `upstream/` | Overleaf CE 6.3.0 with the desktop changes |
| `test/` | unit tests and example files |
| `docs/REFERENCE.md` | every feature and check in detail |
