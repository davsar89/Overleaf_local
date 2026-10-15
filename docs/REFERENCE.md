# Reference

The details behind the [README](../README.md): how each feature behaves, how the build fits
together, and what each check covers.

- [Starting and quitting](#starting-and-quitting)
- [Projects and files](#projects-and-files)
- [Editor](#editor)
- [Git sync](#git-sync)
- [AGU tools](#agu-tools)
- [TeX](#tex)
- [Ubuntu package](#ubuntu-package)
- [Services and ports](#services-and-ports)
- [Build](#build)
- [Move to another computer](#move-to-another-computer)
- [Checks](#checks)
- [Notes for developers](#notes-for-developers)

## Starting and quitting

- The startup screen shows the current step and a bar of completed steps (no time
  estimate). The first launch prepares the writable TeX copy and font cache; later
  launches reuse them.
- Closing the window asks **Are you sure you want to quit?** (**No** by default).
  **Yes** waits until every open editor (the window, or Chrome) has confirmed its edits,
  saves documents and history, cancels a running compile and stops the services.
- A failed save keeps the workspace open with **Retry / Keep open**. While saving, the
  progress window blocks new edits.
- Windows setup asks **Overwrite** or **Abort** when the same version is already
  installed. A silent same-version setup exits with code 2 without changing anything.
- The icons are original leaf-and-page artwork (the installer's adds a download badge);
  `scripts/make-icons.ps1` draws both.

## Projects and files

**Existing folder**

- **New project > Existing folder** imports a copy of a folder as a new project named
  after it. The folder itself isn't changed.
- Its `.git` folder and build files (`.aux`, `.log`, `.synctex.gz` …) are skipped. The
  folder needs at least one `.tex` file.

**The main document** (the one **Recompile** compiles)

- After a ZIP, folder or Git import, it is the file that reads as the whole document: one
  with `\documentclass` that no other file includes.
- It prefers a title, sections and a bibliography, more included files and text, a name
  like `main` or `paper` (not `test`, `figure` or `response`), a shallower folder and a
  newer date.
- A compile always uses the main document, even while another file with its own
  `\documentclass` is open.

**Sorting the file list**

- **Auto**: the main document, the files it includes in reading order, its bibliography
  and figures, then the rest.
- **Name** (folders first) and **Last modified**.

**Limits and names**

- No size limit on uploads, ZIP and folder imports, History restores or project copies:
  free disk space is the limit.
- A project holds up to 2000 files and folders. A text file over 2 MB opens read-only but
  still compiles.
- File names can't contain `* / \ : ? < > | "` (Windows forbids them), so projects move
  between Windows and Linux. An imported name with one gets `_` in its place.
- A new project's `\title` and `\author` compile whatever the project is called: LaTeX's
  special characters are escaped, and characters pdfLaTeX can't typeset by default
  (Greek, Cyrillic, CJK, emoji) become their base letter (ą → a) or are left out.
- **Insert figure** replaces `% # { } \ ~ ^ $ &` in an image's name with `_`, since they
  break `\includegraphics`.

**Examples**

- **New project > Example project** includes EPS, PDF and PNG images and the LaTeX that
  shows them. Their drawing source is `test/fixtures/image-source.tex`.

## Editor

- Opening a PNG, JPEG, GIF, PDF or EPS file previews it with zoom buttons, fit to page,
  and Ctrl+wheel or pinch zoom. EPS goes through the bundled `epstopdf`, the converter
  LaTeX uses, so the preview shows the figure as compiled.
- **Format document (latexindent)** (right-click, the **Format** menu, or Shift+Alt+F)
  uses the bundled latexindent with the editor's 4-space indent; nothing is downloaded.
  With text selected, it formats only those lines.

## Git sync

**Linking a project**

- **New project > Git repository** clones a repository, over HTTPS or SSH, from any host.
- **Existing folder** on a folder inside a Git repository offers **Open linked**: Sync then
  writes and commits in that folder.
- **Tools > Set up Git** gives any other project a repository in the app's data folder,
  with an optional remote.
- Git must be installed (on Windows, Git for Windows).

**Sync** (top bar, or **Tools > Sync with Git**)

- Lists the project's changes with a commit message. Enter commits them in the folder,
  merges new commits from the folder and the remote into the project, and pushes.
- Files reach the folder only then.
- Stops on uncommitted changes in the folder, and on clashing edits, which **Keep my
  version** or **Use the remote version** settles (History can undo either).
- Never force-pushes, and never touches files the project doesn't hold (`.gitignore`, CI
  files, other folders of the repository).
- Refuses a changed file over 100 MB, and over 1000 MB of project files.

**New commits elsewhere**

- While a linked project is open, the app fetches every 2 minutes, when you come back to
  the window, and after each Sync. It never opens a sign-in window for this.
- When the remote, or the folder, has commits the project doesn't have yet:
  - Sync with Git opens by itself when the project opens, listing the newest commits;
  - later, your next edit is held back and the same dialog asks first;
  - **Not now** stops the asking until another commit arrives;
  - the top bar's Sync button shows a dot: blue for new commits, amber when the check
    failed.

**Signing in**

- SSH uses your `~/.ssh` setup first, then each key there on its own. A key with a
  passphrase must be loaded in ssh-agent.
- HTTPS uses your Git credential manager. The app stores no passwords or tokens.
- A failed sign-in lists your public SSH keys to copy (or the command that makes one),
  where to add them on the Git host, and to try again a minute later.

**Settings and folders**

- **Tools > Git settings** changes the remote, tests the connection, switches branch, and
  stops syncing (the folder stays).
- **File > Show project folder** opens the linked folder. For a project without Git, it
  opens the compile folder, where edits aren't saved.
- **File > Back to your projects** returns to the project list.

## AGU tools

**Tools > Change template**

- EGU / Copernicus offers Geoscientific Model Development (GMD) and Atmospheric Chemistry
  and Physics (ACP) as journal choices. Both use the bundled Copernicus 7.16 package,
  with `manuscript` layout, page/line numbers and `copernicus.bst`.
- Conversions write `_gmd.tex` or `_acp.tex` beside the main document, retain the original,
  and support switching between these journals, AGU and standard article. Overwritten
  manuscripts get the same History/revert protection. Switching/reverting clears stale
  compilation auxiliary files so natbib and apacite bibliography formats do not collide.
- GMD uses a combined Code and data availability statement before appendices. ACP accepts
  separate code/data statements; missing data availability gets a placeholder. Both add
  missing author contributions and competing interests without inventing declarations.
- Original author declarations are retained in comments. Check inferred given/family name
  splits and complex author blocks. Unsupported macros are retained with warnings; this
  converter does not certify submission compliance or rewrite included source files.
- Version 0.1.7 preserves Copernicus author prefixes/suffixes and displays unmatched
  correspondence in a title footnote for manual association. Filled AGU sections move
  into the main text before Conclusions (also a "Summary and conclusions" or
  "Conclusions, ..." heading) and return to AGU front matter on switching back.
  Availability subsections move with their parent; uncertain included-file boundaries
  stay intact with warnings. Existing declarations are placed before acknowledgements.
- Each journal's no-conflict sentence becomes the other's when switching ("The authors
  declare that they have no conflict of interest." / "The authors declare there are no
  conflicts of interest for this manuscript."). Back in AGU, Open Research follows the
  appendices, as in AGU's template. After the first round trip, switching back and forth
  again changes nothing (GMD can settle one round later, moving a kept comment once).
- Warnings also name GMD's rules that have no safe automatic fix: initials instead of full
  first names, `{\rm ...}`-style font switches, citations in the abstract; and for AGU,
  footnotes outside affiliations and tables.
- Review warnings persist when reopening the dialog or making no automatic changes.
  “No automatic changes needed” is not a compliance assessment. See
  [remaining limits and workarounds](../REMAINING-LIMITATIONS.md), including unsupported
  commands, included citations, custom packages and metadata requiring author review.
- Review the journal guidance shown in the dialog. GMD's model name/version and archive
  requirements are specific to GMD. ACP requests an abstract of at most 250 words and a
  separate scope statement. Both request a separate 500-character non-technical summary.
- Existing project-owned Copernicus support files are never overwritten. If an old or
  customized class fails, compare it with the bundled official version before replacing it.
- `node scripts/check-copernicus.mjs` exercises live HTTP conversions, nested filenames,
  asset recovery, project-owned files, collision protection, History/revert and real PDF
  builds through article/AGU/GMD/ACP transitions. Its PDFs and logs are under
  `.dev-profile/verification/copernicus`; `OVERLEAF_CHECK_OUTPUT` can override that folder.

Sources checked 2026-10-14:
https://www.geoscientific-model-development.net/submission.html#manuscriptcomposition
https://www.agu.org/publications/authors/journals/text-graphics-requirements
https://www.agu.org/publications/authors/journals/submission-checklists
https://www.geoscientific-model-development.net/about/manuscript_types.html
https://www.geoscientific-model-development.net/policies/code_and_data_policy.html
https://www.atmospheric-chemistry-and-physics.net/submission.html#manuscriptcomposition

The existing AGU behavior is described below.


- Switches the main document between a standard article and the AGU journal template
  (`agujournal2019`), or between AGU journals.
- The original stays as it is. The result goes to a file next to it, named for the
  template (`main.tex` → `main_agu.tex`, and back to `main_article.tex`), which opens and
  becomes the main document. A file already named so is edited in place.
- It rewrites the class and title block, adds the class files and AGU's required sections
  as `=...=` placeholders, and keeps the body text. natbib and biblatex citations become
  apacite's `\cite`/`\citeA` (natbib stays when the document has its own
  `thebibliography`).
- Nothing is deleted. Lines the other template can't use (the class line with its options,
  `\date`, `geometry`, `\journalname`, `\linenumbers`) are commented out and come back on
  the switch back; unfilled placeholders go again.
- AGU documents get a short preamble fix: `agujournal2019` predates LaTeX 2026-06, which
  broke its tables, and its apacite citations fail when `hyperref` is loaded.
- Only a document that was never AGU gets the template's package lines (`url`, `lineno`,
  `[inline]{trackchanges}`, `soul`). One that comes back from GMD, ACP or article keeps its
  own preamble: early `agujournal2019.cls` versions (January 2019) load `trackchanges`
  themselves, and loading it again with `[inline]` is an "Option clash". The bundled class
  is AGU's current one (April 2019, the class in AGU's September 2025 download).
- A document that is already AGU, or a variant of it, is recognised and corrected: the
  older `agujournal` class and AGUTeX (`\altaffilmark`); journal names written as "GRL" or
  "Journal of Geophysical Research: Oceans"; `\author`/`\maketitle` inside the AGU class;
  natbib or a second apacite load; an old `\bibliographystyle`; extra `\journalname`
  lines; and missing required parts (key points, Open Research, conflict of interest, and
  a Plain Language Summary where the journal asks for one: the journals named on AGU's
  submission checklist and text requirements page, more than the template's comment
  lists). The dialog lists what it would correct; the corrections go to the `_agu` file.
- amsart, revtex and beamer title commands (`\address`, `\email`, frames) aren't mapped:
  such documents need manual edits before they compile as AGU.
- Before a switch overwrites a file, it adds a History label. **Revert** in the same
  dialog restores that file's text from before the latest switch (later edits to it are
  undone too; History keeps every version).

**Tools > Export with inline bibliography**

- Writes `main_submit.tex` next to the main document (`main_agu.tex` →
  `main_agu_submit.tex`): the main document with the last compile's `.bbl` in place of
  `\bibliography`, which is commented out with `\bibliographystyle`. This is the single
  `.tex` option in AGU's LaTeX submission guidelines; the main document keeps
  `\bibliography{refs.bib}` for writing. An identical export is reused; a different
  existing file or folder is preserved, with a message to rename it before exporting.
- Compile first: it uses the bibliography of the last compile. A biblatex bibliography or
  a document without exactly one `\bibliography` command gets a message instead.

**Tools > Publication units (AGU)**

- Estimates PU = words/500 + figures + tables, with a port of
  [agu_pu.py](https://github.com/davsar89/AGU_JGR_GRL_publication_units_counter_tex_pdf),
  reading citation lengths from the last compile's bibliography.
- AGU computes the final number from the counts entered at submission.
- A Windows workspace from an earlier version has a TeX copy without the AGU packages
  (apacite, lineno, soul); its first AGU compile downloads them.

## TeX

**Included**: pdfLaTeX, XeLaTeX, LuaLaTeX, latexmk, BibTeX, Biber, SyncTeX, texcount,
PDF and image tools, scientific classes, graphics and common fonts.

- `config/tex-packages.txt` lists the packages chosen on both systems.
- **Windows (MiKTeX):** a missing package installs by itself into the private copy; a
  compile never asks for a distribution-wide update. `config/tex-installed.csv` records
  the package versions a Windows build installed.
- **Ubuntu (TeX Live):** `config/texlive.profile` takes the collections most papers use
  (LaTeX with the recommended and extra packages, publisher classes, mathematics,
  graphics, BibTeX/Biber, XeTeX and LuaTeX, the recommended fonts, English and Western
  European languages), plus every package in `config/tex-packages.txt`. It doesn't
  download a missing package.
- Packages that need outside programs (Python/Pygments, R, Pandoc, Inkscape) aren't
  covered.

## Ubuntu package

- **Installing over an installed copy:**
  - a newer version asks **Update?** (yes by default);
  - the same or an older version asks **Overwrite?** (no by default).
- **Without a terminal or dialog** (for example `DEBIAN_FRONTEND=noninteractive`), an
  update goes ahead, and an overwrite or downgrade stops without changing anything.
- **Reinstalling the same version unattended:** first run
  `echo 'local-overleaf-desktop local-overleaf-desktop/overwrite boolean true' | sudo debconf-set-selections`.
- **With apt**, the same version needs `sudo apt install --reinstall ./<file>.deb` (apt
  otherwise reports it as already installed).
- While the app runs, installing stops and asks you to quit it.
- Projects move to the new version the next time it starts.

## Services and ports

- The window uses `http://localhost:8784`, or the next free port when another program
  holds it.
- Internal services listen on `127.0.0.3` at fixed ports; a second copy of the app is
  refused there, before any database starts.
- The editor and its internal API share one process (port 4000).
- This is one personal workspace, shared by the local browser sessions.

## Build

- **Overleaf source.** `upstream/` is the exact CE 6.3.0 source, exported from the tested
  installation, plus the desktop changes. No matching 6.3.0 tag was public when this was
  built, so a rebuild uses this tree rather than guessing a tag.
- **Pinned downloads.** `config/downloads.json` (Windows) and `scripts/prepare-runtime.sh`
  (Ubuntu) pin each runtime archive by version and SHA-256. A mismatch stops the build.
  MiKTeX's installer link always serves its newest release: when that changes, check the new
  file and update its `sha256`.
- **Yarn packages.** `upstream/yarn.lock` pins each with a checksum. Yarn builds six from Git
  sources, which fails on Windows (a Unix build script; a checksum that comes out different), so
  their archives are kept in `upstream/.yarn/cache`; Yarn downloads the others.
- **TeX.** MiKTeX's and TeX Live's online repositories move on, so a later build gets newer
  TeX packages. The released installers hold the exact TeX they were built with.
  - `scripts/prepare-tex.mjs` provisions portable MiKTeX without registry or PATH changes,
    installs the chosen packages, primes the examples, then checks them with package
    installation turned off.
  - `scripts/prepare-runtime.sh` installs TeX Live from `config/texlive.profile` and runs
    the TeX check.
- **Patches.** `scripts/patch-upstream.mjs` records the compatibility edits. The unused
  `mmmagic` addon is removed; file types are detected with `file-type`.
- **Frontend.** `npm run build:frontend` also regenerates the precompiled page templates,
  which production mode loads without comparing them to their `.pug` sources.
- **Staging.** `scripts/stage.mjs` selects what the app needs at run time, leaving out test
  profiles, logs, build caches and repository tokens.
- **Packaging.** electron-builder makes a per-user NSIS installer (no signing
  certificate) and the `.deb`. Packaging leaves out native build object files, the
  frontend's source maps and other platforms' native packages. It checks every path against
  NSIS's 260-character limit in the default install folder of a 20-character user name
  (Windows' longest). The installed app holds the modified Overleaf source in
  `resources/server/upstream`, with the third-party notices.
- **Source in the installers.** Staging also writes `resources/source`: this repository as a
  Git bundle with its whole history (about 45 MB), and edits not committed as
  `uncommitted.patch` (untracked files stay out). Both are checked as they're made; the README
  says how to start again from them.
- **Ubuntu.** Redis, Nginx and the native Yarn packages are compiled in Ubuntu 22.04,
  so they need only its glibc. The `.deb` is compressed with zstd, which 22.04's dpkg
  reads (packaging takes 1 minute; xz took 16).
- **Cleaning up.** `powershell -File scripts/cleanup.ps1 -CheckOnly` lists the temporary
  build folders; `-Apply` removes them. It keeps source, runtimes, release installers and
  the installed workspace. Close the app and finish builds first.

## Move to another computer

`node scripts/export-dev.mjs` packs this checkout into `dist/portable` (about 4.6 GB). The
`README.txt` it writes there lists the restore commands; `SHA256SUMS.txt` has the
checksums.

| File | Holds |
|---|---|
| `overleaf-desktop.bundle` | the whole Git history |
| `uncommitted.patch`, `untracked.tar` | work not committed yet |
| `dependencies.tar` | Yarn and its offline cache, including the Linux and macOS native packages |
| `windows.tar` | the prepared Windows tools (`runtime`: Node, MongoDB, Redis, Nginx, Perl, MiKTeX), Electron and the natively built packages |

- Another Windows PC then needs neither `prepare-runtime.ps1` nor C++ build tools. After
  unpacking, two MiKTeX commands rebuild the font configuration, whose paths name the old
  folder.
- On Linux, Yarn installs from the offline cache with the network off
  (`YARN_ENABLE_NETWORK=0`; `CYPRESS_INSTALL_BINARY=0` skips Cypress's 800 MB test
  browser; `npm_config_nodedir` pointing at the Node folder gives node-gyp its headers).
- Workspaces (`.dev-profile`, `%LOCALAPPDATA%\LocalOverleafDesktop`), build outputs and
  MiKTeX's repository token stay behind. Download projects as ZIP files to move them.

## Checks

The development server must run for all but `npm test`. Each check makes its own test
projects in the active workspace, so use the development profile. Receipts and PDFs go to
`.dev-profile/verification`.

**`npm test`**: the template converter (with AGU variants, journal-name matching and the
`_agu` file names), the PU estimator (agu_pu.py's LaTeX tests with their inputs and
expected counts), the Git runner (URLs, error messages, SSH keys), paths, close
confirmation and the NSIS same-version guard (using the compiler electron-builder
downloads).

**`npm run check`** (HTTP):

- imports a multi-file project; checks sessions, CSRF and redirects; compiles and
  downloads its PDF; exports its ZIP; reads history; checks both SyncTeX directions, word
  count and latexindent;
- switches a project to AGU (GRL): writes `main_agu.tex` as the new main document and
  leaves `main.tex` unchanged; compiles with BibTeX; changes the journal in place;
  switches back to `main_article.tex` and to AGU again; reverts twice; refuses a folder
  named like the target file;
- file and name rules: project names with LaTeX special characters, accents, Greek, CJK
  and emoji compile; a 120 MB file uploads and downloads unchanged; a file uploaded with a
  folder path lands in that folder;
- **Existing folder** imports without build files and `.git`, and refuses a folder without
  a `.tex` file, a path outside the folder, a count mismatch and two colliding names;
- **Make a copy** copies a project with folders; deleting a folder with a file reaches
  History; files in subfolders aren't listed as compile output; **Stop** ends a compile;
  a ZIP import picks the paper over a short `formula.tex` beside it.

**`npx electron scripts/check-editor-ui.mjs`** drives a visible window with real mouse and
keyboard:

- right-click **Go to code location** in the PDF (and Shift, Escape, scroll,
  double-click);
- latexindent from the right-click menu, the **Format** menu and Shift+Alt+F on a
  selection, with one-step undo;
- the file view's PDF scale, and drawing only what's on screen at high zoom;
- the window title; the main document's mark, Recompile with another file open,
  **Set as main document**;
- the Tools menu: an AGU switch opening `main_agu.tex` as the new main document, and the
  PU estimate;
- **Existing folder** through the folder picker; the file list's Auto and Name order;
- Git: clone, Sync with Enter, new commits asking on opening and before an edit, Git
  settings, **Open linked**;
- **Insert figure** saving "50% growth.png" as "50_ growth.png";
- saves screenshots of each Git dialog and menu as `ui-*.png`.

**`node scripts/check-git.mjs`** on local repositories (no network): clone, a moved
workspace, Sync both ways, the background check, conflicts, renames, the 100 MB limit, a
refusing hook, a linked subfolder, Set up Git, branch switch and unlinking.
**`bash scripts/check-git-ssh.sh`** checks the SSH key search, host keys and a read-only
account against an SSH server in a container.

**`node scripts/check-tex.mjs`** uses paths with spaces and an accent, turns package
installation off and points the repository at an unreachable address (it doesn't touch
the network adapters). It includes the AGU output for the biblatex example (with
`hyperref` and a table), its conversion back, and a corrected AGU variant.
`--images-only` checks just the image formats.

**`node scripts/check-example.mjs`** creates the "Local images example" project, checks its
three image files are exported, and compiles it.

**`bash scripts/check-deb.sh`** installs the `.deb` with apt in clean Ubuntu 22.04 and 24.04
containers and, as a normal user:

- runs the HTTP check and every TeX check from `/opt/Local Overleaf Desktop` (a path with
  spaces);
- over the installed copy: the same version is refused without consent and overwritten
  with it, an update keeps an earlier project, a downgrade is refused, nothing is
  replaced while the app runs;
- starts the app on Xvfb and saves a screenshot of the window in `dist/`.

**Installed app** (close the app first; the first two arguments are the installed server
folder and a profile folder):

```powershell
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE timing 5
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE workflows 2
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE cancel-startup 1
node scripts/check-lifecycle.mjs SERVER_ROOT PROFILE stop-cli 1
```

- `workflows` makes and removes its own project: two WebSocket clients, an unresponsive
  client, delayed edits, cancelling a compile, exact contents after a restart, history,
  PDF output and shutdown.
- `stop-cli` stops through `scripts/stop.mjs`, as a terminal user would.
- A fresh profile starts from the bundled TeX; allow time and disk space for that first
  launch.

**A fresh TeX copy downloading a package:** set `OVERLEAF_TEX_ROOT` to its root and run
`node scripts/check-download.mjs`. It sets an unreachable proxy in that copy only (then
restores it), checks the network error, installs the deliberately left-out `tikzducks`,
then compiles offline.

**Timing** (version 0.1.1, development computer, five launches each): median HTTP
readiness 18.2 s, idle shutdown 1.06 s; a fresh profile's first launch, with the TeX copy
and font cache, 59 s. See [VALIDATION.md](../VALIDATION.md) for the limits of these
measurements.

## Notes for developers

- **Formatting.** `upstream/` has no Prettier config, so plain Prettier rewrites its style. From
  `upstream/services/web`: `node ../../.yarn/unplugged/prettier-*/node_modules/prettier/bin/prettier.cjs
  --no-config --single-quote --no-semi --arrow-parens avoid --trailing-comma es5 --write <files>`.
- **Known baselines.** `yarn tsc --noEmit` in `upstream/services/web` reports 14 errors, all
  upstream's. ESLint runs on frontend files; on backend files it stops at the missing
  `upstream/tsconfig.backend.json`.
- **Patched upstream lines.** `scripts/patch-upstream.mjs` runs in every fresh build and stops
  with "Patch target changed" when an upstream line it wrote was edited since. The development
  server runs fine meanwhile, so update the patch together with the line.
- **Git sync rules** (each was broken once, and a check now guards it):
  - Sync applies the folder's changes to the project only once the project's commit is in the
    branch; otherwise it would revert the user's edits.
  - Project files hold the checkout's bytes (CRLF from `.gitattributes`, LFS content):
    compare by re-hashing (`hash-object --path`), never project hash against blob id.
  - Paths that become links or submodules leave the project.
  - A file stored with other line endings than `.gitattributes` asks isn't an uncommitted
    change: Sync commits it as asked (`check-git.mjs`; `check-deb.sh` runs it on Linux).
- **UI check.** It saves `.dev-profile/verification/ui-*.png` (each Git dialog, the menus,
  the sort menu): look at them after UI changes.
- **The `.deb` build's memory.** On Docker Desktop, Linux's file cache from the build can
  fill the WSL 2 machine, which doesn't return it to Windows. Before a build,
  `docker run --rm --privileged ubuntu:24.04 sh -c 'sync; echo 1 > /proc/sys/vm/drop_caches'`
  frees it; `autoMemoryReclaim=gradual` in `.wslconfig` is the lasting fix.
- **Checking that a clone rebuilds.** Build from a fresh `git clone`, on Windows in a
  throwaway profile (new `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA` and `TEMP` under a
  short folder; PATH with only Windows, Git, PowerShell 7 and Python), so no cache from
  earlier builds helps. About 20 GB and 30 minutes. Then run `npm test` and
  `check-lifecycle.mjs … workflows 1` on `dist/win-unpacked/resources/server`, and
  `check-deb.sh` on the `.deb`.
