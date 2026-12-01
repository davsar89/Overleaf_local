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

**The project's folder** (`FolderLink/FolderLinkManager.mjs`, rules in `FolderPlan.mjs`)

- Every project is a folder on disk, kept equal to the project both ways. A project gets one
  in `Documents/Local Overleaf` (named after it, numbered when taken) the first time it
  opens; development profiles use `.dev-profile/projects`.
- **Open folder** (beside New project) opens the project that uses a folder, or whose folder
  holds it; a folder holding a project's folder is refused, so a folder never has two
  projects. For a folder no project uses it asks: a new project, named after the folder,
  without copying it (the folder needs a `.tex` file), or an existing project (one named
  like the folder is preselected), which then takes the folder. A folder of files becomes
  that project's content: the project follows it, keeping its docs' ids; files only the
  project had leave it (History keeps them); nothing is written into the folder. An empty
  folder gets the project's files. The project's old folder stays where it was.
  **New project > Existing folder** does the same without the choice of project. Both open
  the system's folder chooser at once, and a new project of a folder with several full
  documents (`paper_gmd.tex`, `paper_arxiv.tex`) asks which is the main document, with the
  likeliest preselected.
- The project holds the files LaTeX uses: text files the editor opens (`.tex .bib .cls .sty
  .bst .txt .md .py .m` …), images (`.pdf .png .jpg .eps .svg` …), fonts, and data tables
  (`.csv .dat .tsv .pgf`). Not the main document's PDF, dot folders, `.git*` files, build
  files (`.aux .log .synctex.gz .bbl` …) or names Windows can't hold. Other files (data,
  archives, code output) stay in the folder only.
- The editor sends edits every 0.25 s; they reach the file 0.25 s after the last one (1 s at
  most while typing). A save in the folder reaches the open editor in about 0.5 s, with no
  "changed externally" popup. A compile first takes in a save just made in the folder; it
  doesn't wait for the file to receive the editor's edits, which the project already has.
  Measured on a 336-file paper in the window: typing to file 0.8–1.0 s.
- When both sides changed a file, the disk wins; for a text file, the editor's edits are
  kept except on the lines the disk's save changed and the lines next to them
  (`git merge-file`; without Git the disk's text is taken whole). A save of an older copy,
  one without what the app last wrote to the file, changes those lines back, so on them
  the older copy wins. A keystroke made during that merge is never lost: the document's
  version is checked when the merge is written, and a newer one starts the merge again.
- A rename, on either side, keeps the document (its history and open tab). Adds and deletes
  follow both ways. A file keeps its encoding (UTF-8, Latin-1) and line endings (CRLF) when
  the editor writes it.
- Each compile writes `<main>.pdf` and `<main>.log` next to the main document.
- Safety: a run that would empty one side (a folder swapped or a drive unplugged) is refused
  and logged. A project whose folder is gone gets it written again from the project when it
  opens, if the folder's parent is there. A save that lands while a run writes is never
  overwritten: the file's size and time are checked first. A file is written whole (a
  temporary file beside it, renamed onto it), so a crash or a program reading it (a PDF
  viewer, an agent) never sees half a file; a read-only file is left alone. A file or folder
  that can't be read keeps what the project last had from it. A run that couldn't do all
  of this tries again 1, 2, 4 … 30 s later. On Linux each folder is watched on its own:
  Node's watcher of a whole tree loses a file once a save replaces it, as many editors save.
- Quitting writes the editors' last edits to their folders before the services stop.
- Deleting a project keeps its folder; renaming one keeps the folder's name. To move a
  project's folder, move it, then **Open folder** at its new place and pick the project.

**The main document** (the one **Recompile** compiles)

- After a ZIP import, opening a folder or cloning, it is the file that reads as the whole
  document: one with `\documentclass` that no other file includes.
- It prefers a title, sections and a bibliography, more included files and text, a name
  like `main` or `paper` (not `test`, `figure` or `response`), the latest version in the
  names (`paper_v5` over `paper_v4`), a shallower folder and a newer date.
- A file in an archive folder (a folder named `old`, `v4_old`, `archive`, `backup`,
  `obsolete` ...) is chosen only when no other document is left, even if `.latexmkrc` or
  `% !TEX root` names it.
- When the main document is moved or renamed into such a folder, in the editor or on disk
  (`git mv main.tex old/`), the automatic choice replaces it. A main document set there with
  **Set as main document** stays.
- Opening a project opens the main document, not the file open last, selected in the file
  list with its folders expanded. A new main document the app picks (the folder sync, a
  compile, a template change) opens if the editor has not shown one since the project
  opened, or showed the previous one, nothing or a deleted file; another open file stays.
- A compile always uses the main document, even while another file with its own
  `\documentclass` is open.

**Sorting the file list**

- **Auto**: the main document, the files it includes in reading order, its bibliography
  and figures, then the rest.
- **Name** (folders first) and **Last modified**.

**Limits and names**

- No size limit on uploads, ZIP and folder imports, History restores or project copies:
  free disk space is the limit. A compile or a copy carries up to 256 MB of text
  (`PROJECT_TEXT_MB` in `config/overleaf.cjs`; upstream refused 7 MB for a compile and 8 MiB
  for a copy).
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
- **Clear cached files** (logs pane) empties the compile folder, then compiles again
  (upstream only emptied it, which left the old error showing).
- Right-clicking the compiled PDF opens **Copy** (enabled when PDF text is selected) and
  **Go to code location** (Shift+right-click keeps the browser's own menu). Both right-click
  and double-click align the clicked word and its sentence from the PDF against the LaTeX
  source around SyncTeX's line (`util/sync-words.ts`), selecting the exact occurrence (even
  when a word repeats on a one-line paragraph, is hyphenated across lines, or sits beside
  inline math or citations) and briefly highlighting its sentence in the editor.
- **Go to code location in PDF** (the arrow, or right-click > Jump to location in PDF)
  marks the cursor's word in orange over its sentence in yellow (`util/sync-words.ts`).
  SyncTeX ignores the column and gives every typeset line of the source line, so a
  paragraph written on one line lit up whole. The source line's words are aligned with
  the PDF's words in those lines; the sentence runs to the PDF's sentence ends. On the
  ACP version of a 38-page paper, 99.4% of 2,406 cursor positions on 103 body lines
  marked their own word; the rest (a display equation, and a `\codedataavailability`
  argument, for which SyncTeX gives only slivers) show SyncTeX's lines as before.

## Git sync

**In the project's folder** (`GitSync/GitSyncManager.mjs`)

- Git sync is on when the project's folder is in a Git repository, at its top or in a
  subfolder the repository doesn't ignore. The repository is the user's own: commits made
  there with other tools are the project's too.
- **New project > Git repository** clones a repository, over HTTPS or SSH, from any host,
  into `Documents/Local Overleaf/<repository name>`, and opens it. An empty repository gives
  an empty project.
- **Tools > Set up Git** makes any other project's folder a repository (branch `main`),
  with an optional remote.
- Git must be installed (on Windows, Git for Windows): 2.25 or newer, Ubuntu 20.04's.

**Sync** (top bar, or **Tools > Sync with Git**)

- Lists the project's changes with a commit message. Enter commits them, merges the
  remote's branch in the folder (the project takes the merged files), and pushes; commits
  made in the folder go with it.
- Stages only the files the project holds (and the main document's PDF when the repository
  already tracks it), never the repository's others or files it ignores.
- Clashing edits stop it; **Keep my version** or **Use the remote version** settles them
  (History can undo either).
- Never force-pushes. Refuses a changed file over 100 MB.

**New commits elsewhere**

- While a linked project is open, the app fetches every 2 minutes, when you come back to
  the window, and after each Sync. It never opens a sign-in window for this.
- When the remote has commits the folder's branch doesn't have yet:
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
  stops syncing (the folder and its repository stay).
- **File > Show project folder** opens the project's folder.
- **File > Back to your projects** returns to the project list.

## AGU tools

**Tools > Change template**

- EGU / Copernicus offers Geoscientific Model Development (GMD) and Atmospheric Chemistry
  and Physics (ACP) as journal choices. Both use the bundled Copernicus 7.16 package,
  with `manuscript` layout, page/line numbers and `copernicus.bst`.
- Conversions write `_gmd.tex` or `_acp.tex` beside the main document, retain the original,
  and support switching between these journals, AGU and the preprint. Overwritten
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


- Switches the main document between a preprint for arXiv or ESSOAr (plain `article`) and
  the AGU journal template (`agujournal2019`), or between AGU journals.
- The original stays as it is. The result goes to a file next to it, named for the
  template (`main.tex` → `main_agu.tex`, and back to `main_arxiv.tex`), which opens and
  becomes the main document. A file already named so is edited in place.
- The preprint is arXiv's layout: `\pdfoutput=1` first (arXiv's switch to pdfLaTeX),
  `\documentclass[11pt,a4paper]{article}` unless the original's class line was kept, and
  `\usepackage[margin=2.5cm]{geometry}` unless the document sets its margins. For arXiv,
  **Export with inline bibliography** writes the bibliography into the `.tex`; for ESSOAr,
  upload the PDF each compile saves next to the document.
- It rewrites the class and title block, adds the class files and AGU's required sections
  as `=...=` placeholders, and keeps the body text. natbib and biblatex citations become
  apacite's `\cite`/`\citeA` (natbib stays when the document has its own
  `thebibliography`).
- Nothing is deleted. Lines the other template can't use (the class line with its options,
  `\date`, `geometry`, `\journalname`) are commented out and come back on the switch back;
  unfilled placeholders go again.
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

**Line numbers** (**Format > Line numbers in PDF**, also in the editor's right-click menu)

- Every draft a switch makes numbers its lines. The preprint gets `\usepackage{lineno}` and
  `\linenumbers` just before `\begin{document}`, after `amsmath`, so the paragraph before an
  `align` is numbered too; AGU gets `\linenumbers` after its class line; Copernicus
  `manuscript` numbers lines itself.
- The item is checked when the main document numbers its lines and turns numbering on or
  off at once, then recompiles. Off removes `\linenumbers` (and AGU's `linenumbers` class
  option); for Copernicus it puts `\nolinenumbers` first in the body. Corrections within a
  template keep the choice. AGU and Copernicus ask for numbered manuscripts.

**Tools > Authors and affiliations**

- Edits the main document's authors in the form its class uses: AGU (`\authors{A\affil{1},
  B\affil{1,2}}`, `\affiliation`, `\correspondingauthor`), Copernicus (`\Author`, `\affil`,
  `\deceased`, `\equalcontrib`), authblk (`\author[1,2]`, `\affil[1]`) and the superscript
  `\author` a switch back from AGU writes. A free-form `article` block (`\author{A \and B}`)
  becomes authblk on the first save. Other classes get a message.
- Affiliations are numbered by first use, in author order, and one no author uses goes on
  save. Every author needs a name and an affiliation: authblk would give an author without
  marks the next `\affil`. A new corresponding author gets `\thanks{Corresponding author:
  \texttt{...}}`; an existing note (`\href{mailto:...}`, AGU's `\correspondingauthor`)
  keeps its form when the name or email changes.
- The `.tex` is the only record: the dialog reads the block each time it opens, and Save is
  refused when the block changed meanwhile (in the folder, by Git), so that edit survives.
- A block is locked when writing what was read gives back the same text. Typing in the
  main document's locked block is dropped and opens the dialog; the title and the rest stay
  editable, and changes from the server, the folder and Git pass, as do undo, redo and
  Format. Any other block (a comment between the commands, numbers out of order, `*` marks)
  stays editable until a Save rewrites it in the standard form.
- Only the head (before the abstract) is read, so typing in the body costs nothing.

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
- **pdfLaTeX compresses the PDF at level 3**, not TeX Live's 9. The compression is lossless:
  the pages are the same, and the PDF is larger (16% for the test paper). Compiles are faster
  when PNG figures have an alpha channel, as matplotlib saves them: pdfTeX re-encodes those on
  every pass. The test paper's compile takes 1.26 s instead of 1.63 s. A document's own
  `\pdfcompresslevel` wins, and a `latexmkrc` that sets `$pdflatex` keeps its command. A PNG
  with no transparency, saved without the alpha channel, is copied as it is: faster still.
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
- The services start together with Mongo and Redis, their clients waiting for them. Web
  starts with them too, unless the list of migrations changed: then after the migrations.
  Overleaf's notifications service doesn't run, as its notices (invites, affiliations,
  groups) need other users.
- Redis appends to its AOF without periodic RDB forks or per-second `fsync`s (`--save ""`,
  `--appendfsync no`), letting the OS flush in the background while `SHUTDOWN` syncs on quit.
  MongoDB disables 1 s FTDC diagnostic dumps, refreshes internal sessions hourly, checkpoints
  every 10 minutes (`--syncdelay 600`), batches journal commits at 500 ms, and uses non-journaled
  default write concern (`w: 1, j: false`, `writeConcernMajorityJournalDefault: false`) on the
  single-node replica set so background writes don't force per-op `fsync`s; clean shutdown still
  checkpoints to disk, and project edits reach the folder within ~1 s. A sudden power cut can lose
  the last few seconds of database-only state. The Node services run with a 4 MB young generation
  (`--max-semi-space-size=4`), which takes their memory from 1.4 to 0.9 GB.
- A compile copies only the images and other files whose bytes changed into its compile
  folder, so LaTeX doesn't convert unchanged figures again (epstopdf) after the project is
  reopened. It skips the qpdf pass that prepares a PDF for streaming over the web.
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
- **Frontend.** `npm run build:frontend` is webpack's production build (React's production
  code, minified, no source maps); the watcher (`start.mjs --watch`) keeps the development
  build. It also regenerates the precompiled page templates, which production mode loads
  without comparing them to their `.pug` sources.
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
- **Ubuntu.** Redis, Nginx and the native Yarn packages are compiled in Ubuntu 20.04
  (with g++-10: Node 24's headers need C++20), so they need only its glibc. MongoDB is its
  20.04 build; it links OpenSSL 1.1, which 22.04 and newer don't carry, so 20.04's copy ships
  in its `lib` folder and `start.mjs` gives mongod that folder only. The `.deb` is compressed
  with zstd, which 20.04's dpkg reads (packaging takes 1 minute; xz took 16).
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
`_agu` file names, and line numbers on and off), the author lists of each format (reading,
renumbering, locking), the word and sentence Go to code location in PDF marks (article
and Copernicus layouts, line numbers on), the PU estimator (agu_pu.py's LaTeX tests with their inputs and
expected counts), the Git runner (URLs, error messages, SSH keys), paths, close
confirmation and the NSIS same-version guard (using the compiler electron-builder
downloads).

**`npm run check`** (HTTP):

- imports a multi-file project; checks sessions, CSRF and redirects; compiles and
  downloads its PDF; exports its ZIP; reads history; checks both SyncTeX directions, word
  count and latexindent;
- switches a project to AGU (GRL): writes `main_agu.tex` as the new main document and
  leaves `main.tex` unchanged; compiles with BibTeX; changes the journal in place;
  switches to the preprint `main_arxiv.tex` (arXiv's layout lines) and to AGU again;
  reverts twice; refuses a folder
  named like the target file;
- file and name rules: project names with LaTeX special characters, accents, Greek, CJK
  and emoji compile; a 120 MB file uploads and downloads unchanged; 9.5 MB of text docs
  compile and copy; a file uploaded with a folder path lands in that folder;
- **Existing folder** opens a folder as a project without its build files, data and `.git`,
  and refuses a folder without a `.tex` file, and a path with no folder;
- **Make a copy** copies a project with folders; deleting a folder with a file reaches
  History; files in subfolders aren't listed as compile output; **Stop** ends a compile;
  a ZIP import picks the paper over a short `formula.tex` beside it.

**`node scripts/check-folder.mjs`** on a folder changed as another editor or an AI agent
would, with an editor client over the WebSocket: what the project holds; a save reaching
the open document with no popup, typing reaching the file (with the delays); edits at once
on both sides merged, overlapping ones settled for the disk; 40 keystrokes during a save,
none lost; renames keeping the document both ways; adds and deletes; CRLF kept; a
read-only file left alone and written once it can be, keeping its mode; an unreadable
folder kept in the project; a folder replaced by a copy followed; a compile taking a save
just made and writing `main.pdf` and `main.log`; an emptied folder refused; a deleted folder
written again and watched; Open folder: a folder inside the project opens it and one holding
it is refused, a folder no project uses makes none until asked (and lists its main-document
candidates), the project taking an edited copy follows it (same doc ids, nothing written into
the copy, a later save seen), an empty folder taken gets the project's files, a new project of
two papers gets the main document chosen, and a folder another project uses, or with files but
no `.tex`, is refused.

**`npx electron scripts/check-editor-ui.mjs`** drives a window with real mouse and keyboard
(on Ubuntu, under `xvfb-run -a -s "-screen 0 1700x1200x24"` to keep it off screen; the window
is 1600 px wide, and xvfb-run's default 1280 px screen squeezes it):

- right-click **Copy** and **Go to code location** in the PDF (and Shift, Escape, scroll,
  double-click);
- latexindent from the right-click menu, the **Format** menu and Shift+Alt+F on a
  selection, with one-step undo;
- the file view's PDF scale, and drawing only what's on screen at high zoom;
- the window title; the main document's mark, Recompile with another file open,
  **Set as main document**;
- the main document on opening from **Existing folder**, the project list and **Open folder**
  (also after another or a deleted file was open last), and after the folder sync re-picks it,
  with the page open or closed;
- the Tools menu: an AGU switch opening `main_agu.tex` as the new main document, and the
  PU estimate; typing in the author block opening **Authors and affiliations** (the title
  stays editable), a Save that renumbers; **Format > Line numbers in PDF** and its
  right-click item; **Clear cached files** emptying the compile folder and compiling again;
  **Go to code location in PDF** marking the cursor's word and its sentence's 3 lines;
- **Existing folder** and **Open folder** with the system's folder chooser answered by the
  check: a project's folder opens it; a folder no project uses asks, with the project named
  like it preselected, which then takes it; a folder of two papers asks for the main
  document; the file list's Auto and Name order;
- Git: clone, Sync with Enter, new commits asking on opening and before an edit, Git
  settings, a Git folder opened with Git sync on;
- **Insert figure** saving "50% growth.png" as "50_ growth.png";
- saves screenshots of each Git dialog and menu as `ui-*.png`.

**`node scripts/check-git.mjs`** on local repositories (no network): clone into the projects
folder, Sync both ways, the background check, conflicts, renames, the 100 MB limit, a
refusing hook, a repository's subfolder as a project (edits there, the repository's other
and ignored files never staged, commits made there pushed), line endings
`.gitattributes` asks for, an empty repository, Set up Git, branch switch and unlinking.
**`bash scripts/check-git-ssh.sh`** checks the SSH key search, host keys and a read-only
account against an SSH server in a container.

**`node scripts/check-tex.mjs`** uses paths with spaces and an accent, turns package
installation off and points the repository at an unreachable address (it doesn't touch
the network adapters). It includes the AGU output for the biblatex example (with
`hyperref` and a table), its conversion back, a corrected AGU variant, and line numbers on
and off for the preprint (with an `align`), AGU and GMD: each log reports lineno's line
counter, above 1 only when numbered.
`--images-only` checks just the image formats.

**`node scripts/check-example.mjs`** creates the "Local images example" project, checks its
three image files are exported, and compiles it.

**`bash scripts/check-deb.sh`** installs the `.deb` with apt in clean Ubuntu 20.04, 22.04 and
24.04 containers, in memory rather than on the disk when Docker has 14 GB, and, as a normal user:

- runs the HTTP, main-document, folder and Git checks against the installed app, and every
  TeX check from `/opt/Local Overleaf Desktop` (a path with spaces);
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

**Timing.** Version 0.2.2 on the Ubuntu development computer (three launches): ready in
4.05–4.10 s; a fresh profile's first launch 9.5 s, with its migrations. Version 0.1.1 (five
launches each): median HTTP readiness 18.2 s, idle shutdown 1.06 s; a fresh profile's first
launch, with the TeX copy and font cache, 59 s. See [VALIDATION.md](../VALIDATION.md) for the limits of these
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
- **Folder sync rules** (`FolderPlan.mjs` decides, `test/folder-link.test.mjs` covers it,
  `check-folder.mjs` runs it live):
  - Both sides list paths with the one rule, `mirrored`: a path one side alone skips would
    look new on every run.
  - The base is each path as both sides last agreed; a first link has none, so it deletes
    nothing. Docs compare their text (decoded, LF), files the git blob id of their bytes.
  - Nothing overwrites what it didn't read: a file's size and time are checked before a
    write, and doc-updater's `setDoc` takes the document's version (409 when it moved on).
  - Links (symlinks) in the folder stay out of the project.
- **Git sync rules** (each was broken once, and a check now guards it):
  - Sync stages only the project's paths from `git status`, never the whole repository.
  - A file stored with other line endings than `.gitattributes` asks isn't a problem: Sync
    commits it as asked (`check-git.mjs`; `check-deb.sh` runs it on Linux).
  - A folder the repository ignores (a profile under a repository) isn't in it.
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
