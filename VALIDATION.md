# Validation record

## 0.2.16: the Windows installer built on Windows again; 0.2.15 withdrawn (2026-12-04)

- **The report:** the Windows installer of release 0.2.15 was broken (the user). It had been
  built on Linux by `scripts/build-windows-from-release.mjs` (Wine, with the runtime and native
  addons taken from 0.2.10's installer), so 0.2.13 to 0.2.15 had never been built or run on
  Windows. The v0.2.15 release was deleted (its tag is kept).
- **Changes:** that script now refuses to run and `npm run dist:win:wine` is gone. README,
  AGENTS.md and a new CLAUDE.md (which imports AGENTS.md) say the Windows installer is built
  on Windows only. The app is 0.2.15's, rebuilt as 0.2.16.
- **Checks**, from commit 3e24d49:
  - Windows, this PC: `npm test`: 155 passed, 0 skipped (the Windows installer test ran).
    `npm run build:frontend`, then `npm run dist`.
  - The installer replaced the broken 0.2.15 installed here (silent setup: 170 s). On a fresh
    profile, the installed app passed the HTTP check (23 steps), check-main-document,
    check-folder and check-git (Git for Windows). The real profile then opened on the project
    list (ready in 45 s).
  - `bash scripts/build-deb.sh`, then `OVERLEAF_BASELINE_DEB=dist/local-overleaf-desktop_0.2.10_amd64.deb
    bash scripts/check-deb.sh ubuntu:20.04 ubuntu:22.04 ubuntu:24.04 ubuntu:26.04`: passed on
    20.04, 22.04 and 24.04. On each: the real 0.2.10 to 0.2.16 upgrade keeping the project and
    its main document, the HTTP check (23 steps), main document, folder and Git checks, the TeX
    checks (17 ok, 0 failed), same-version, running and downgrade guards, and the window.
  - On 26.04 the first run failed before 0.2.16 was installed: the 0.2.10 baseline's chat
    service gave up on MongoDB after 30 s (databases 31 s, migrations 84 s; the PC had about
    8 GB of RAM free). Run again alone, 26.04 passed everything above.
    `dist/deb-window-ubuntu-26-04.png` was checked by eye.
- **Installers:**
  - `Local Overleaf Desktop Setup 0.2.16.exe`: 1,112,559,752 bytes, SHA-256
    `c81d8c156c49ee2ed5e1d0ac7cf495cf3cbece417ff8da191541395978efbe98`.
  - `local-overleaf-desktop_0.2.16_amd64.deb`: 1,512,214,702 bytes, SHA-256
    `8305a0944223066440561156a5181ac0e7b6f01514ad9ffeae7fbf520a37b1e1`.
  - Both hold the source as a Git bundle of the public history only (heads: 3e24d49,
    origin/master, tags v0.2.10 and v0.2.15), with no uncommitted edits.

## 0.2.12: PDF right-click Copy, word- and sentence-accurate PDF-to-code jump, and README screenshot (2026-12-01)

- **PDF right-click Copy** (`pdf-context-menu.tsx`, `pdf-js-viewer.tsx`):
  - Added **Copy** (`content_copy` icon, platform shortcut `Ctrl C` / `⌘C`) above
    **Go to code location** in the compiled PDF's context menu.
  - Captures `window.getSelection()` only when the selection's range stays inside
    `.pdfjs-viewer-inner`, so an unrelated selection in the code editor leaves **Copy** disabled.
  - Prevents `mousedown` inside `.context-menu` from clearing the PDF highlight before `onClick`
    runs, copies via `navigator.clipboard.writeText` (with a `textarea` + `execCommand('copy')`
    fallback), closes the menu, and restores focus to the PDF viewer with `preventScroll`.
- **Word- and sentence-accurate PDF → code jump** (`sync-words.ts`, `highlights.ts`,
  `pdf-js-viewer.tsx`, `use-synctex.ts`, `cursor-position.ts`):
  - Right-click **Go to code location** and double-click extract the clicked word's sentence and
    surrounding column prose (`pdfClickContext`, sharing `pageWords`, `joinHyphens`, and
    `sentenceBounds` with Code → PDF) and align it locally (Smith–Waterman) onto `sourceWords`
    around SyncTeX's line (`locateInSource`), with ±1 line off-by-one recovery and gap bracketing
    for inline math, citations, and hard-hyphenated line breaks.
  - Selects the matched word in CodeMirror and flashes a transient yellow sentence / orange word
    highlight (`ol-cm-sync-sentence`, `ol-cm-sync-word`, 1.1 s hold + 1 s fade, cleared on edit).
- **README screenshot** (`docs/screenshot.png`): captured from an isolated profile running the
  built-in **Local images example** project (no private article data).
- **Checks**, from commit `dc906bb`:
  - Prettier (`--no-semi --single-quote --arrow-parens avoid --trailing-comma es5`) and ESLint
    (`--max-warnings 0`): 0 errors, 0 warnings in all new code.
  - `tsc --noEmit` in `upstream/services/web`: 0 errors in edited files (14 upstream baseline).
  - `npm run build:frontend`: webpack production build and 62 precompiled pug views succeeded.
  - `npm test`: 149 tests, 148 passed, 1 skipped (Windows-only installer check), including 4 new
    reverse-sync tests in `test/sync-words.test.mjs` covering repeated words, soft/hard hyphens,
    accents/macros, citations, inline math, wrapped paragraphs, off-by-one lines, and two-column
    filtering.
  - `xvfb-run -a -s "-screen 0 1700x1200x24" electron scripts/check-editor-ui.mjs --only=sync-word`
    and `--only=context-menu` on an isolated server (`127.0.0.6:18786`): all checks passed
    (Code → PDF word/sentence highlight, right-click **Go to code location** landing on the 2nd
    `"layer"` on a one-line `lineno` paragraph and flashing its sentence, Shift+right-click,
    Escape, scroll, **Copy** disabled/enabled states, clipboard copy, double-click jump) and
    visually verified `ui-sync-code.png` and `ui-pdf-context-menu.png`.
  - Installed `local-overleaf-desktop 0.2.12` over `0.2.11` on this Ubuntu 22.04 workstation.
- **Installer:**
  - `local-overleaf-desktop_0.2.12_amd64.deb`: 1,539,713,314 bytes, SHA-256
    `bcce02ff19881038e6d07cbfe3b068fcf75af3f53d632599059479388bd06d86`.

## 0.2.11: cut idle MongoDB and Redis fsync traffic (2026-12-01)

- **Disk write reduction** (`scripts/start.mjs`, `scripts/database.mjs`):
  - Redis runs with `--save "" --appendonly yes --appendfsync no --no-appendfsync-on-rewrite yes`,
    stopping 5-minute RDB forks and per-second AOF `fsync`s while `SHUTDOWN` still fsyncs cleanly
    on exit (measured ~8 ms).
  - MongoDB keeps its single-node replica set (`--replSet overleaf`, required by
    `history-v1/storage/lib/chunk_store/mongo.js`'s `session.withTransaction`) with
    `--syncdelay 600 --journalCommitInterval 500 --setParameter diagnosticDataCollectionEnabled=false
    --setParameter logicalSessionRefreshMillis=3600000`, plus `writeConcernMajorityJournalDefault: false`
    (applied on init and idempotently on existing profiles) and `defaultWriteConcern: { w: 1, j: false }`.
- **Checks**, from commit e0f9dea:
  - `npm test`: 145 tests, 144 passed, 1 skipped (Windows-only installer check).
  - Live isolated run (`127.0.0.4`): created example project, flushed history, compiled PDF,
    verified MongoDB/Redis runtime settings and near-zero idle writes, clean `stop.mjs`
    (1.59 s total; Redis AOF sync 8 ms, MongoDB shutdown 114 ms), and persistence across restart.
  - `scripts/check-deb.sh` across Ubuntu **20.04**, **22.04** (including real `0.2.9 → 0.2.11`
    upgrade via `OVERLEAF_BASELINE_DEB`), **24.04**, and **26.04** (using regional mirrors while
    `archive.ubuntu.com` was throttled): passed on all four. On each: 23 HTTP checks,
    main-document check, 14 folder checks, 12 Git checks, 17 TeX checks (68 ok, 0 failed in all),
    same-version/update/running/downgrade guards, and Xvfb window screenshot
    (`dist/deb-window-ubuntu-{20,22,24,26}-04.png`, all visually checked).
  - Installed `local-overleaf-desktop 0.2.11` over `0.2.9` on this Ubuntu 22.04 workstation.
- **Installer:**
  - `local-overleaf-desktop_0.2.11_amd64.deb`: 1,539,012,910 bytes, SHA-256
    `479ca225115608e7bc012fc00ae4f66bed4dd08b075642c68c49906ecd97aeba`.

## 0.2.10: Ubuntu 20.04 and newer; Git sync with older Git; setup sees one app process left running (2026-12-01)

- **Ubuntu 20.04.** The `.deb` builds in an Ubuntu 20.04 container (g++-10: Node 24's headers
  need C++20, which 20.04's g++ 9 rejects). MongoDB is its Ubuntu 20.04 build of 8.0.32
  (published SHA-256 checked), with 20.04's OpenSSL 1.1 (1.1.1f-1ubuntu2.24) in its `lib`
  folder, given to mongod alone: 22.04 and newer no longer carry it, and the `libssl3`
  dependency goes. Probed first in clean containers: that mongod starts and listens on 20.04,
  22.04 and 24.04; Electron 44 needs glibc 2.25 at most; 20.04's dpkg (1.19.7ubuntu3.2) reads
  zstd.
- **Git 2.25 (20.04's), found by check-deb on 20.04:**
  - Sync staged with `git add --pathspec-from-file` (Git 2.26) and Set up Git ran
    `git init --initial-branch` (2.28). The paths now go as arguments in batches below Windows'
    command-line limit; HEAD is pointed at `main` after `init`.
  - merge-recursive, Git's default before 2.34, aborted a merge of a remote with its own history
    ("add_cacheinfo failed to refresh for path 'data.csv'; merge aborting"), leaving that side's
    files untracked, when the merged `.gitattributes` changed the line endings of a file both
    sides added. Reproduced 3 times of 3 on the installed app. With Git before 2.34, line-ending
    conversion is off while merging (`* -text` appended to the repository's `info/attributes`,
    then restored); then 3 times of 3 passed, with no override or `~merged` file left behind.
  - check-git names its test remotes' HEAD and the collaborator's branch `main` directly: Git
    before 2.28 ignores `init.defaultBranch`.
- **Setup's running-app check** (`config/installer.nsh`) used electron-builder's `.Count` of the
  matching processes, which Windows PowerShell leaves empty for a single one (a CimInstance):
  one app process left running went unseen, and `npm test`'s installer test failed on this PC.
  It now counts `@(...)`.
- **Docker with less memory:** build-deb.sh and check-deb.sh keep their bulk on the container's
  disk when Docker has under 14 GB (this PC: 6, then 12 GB).
- **Checks**, from commit 8bcc896:
  - `npm test`: 145 passed.
  - `bash scripts/check-deb.sh ubuntu:20.04 ubuntu:22.04 ubuntu:24.04 ubuntu:26.04`: passed on
    all four. On each: the HTTP check (23 steps), main document, folder and Git checks, the TeX
    checks (68 ok, 0 failed in all), the same version refused then overwritten once confirmed,
    an update keeping a project, a refusal while running, a downgrade refused, and the window
    (`dist/deb-window-ubuntu-*.png`).
  - Windows, this PC: 0.2.5 installed with its profile (2 projects) was updated to 0.2.10
    (silent setup), then that build was replaced by the final one (uninstall keeping the
    profile, install: 275 s). On a fresh profile, the installed app passed the HTTP check (23
    steps), check-main-document, check-folder (13) and check-git (12, Git for Windows). The
    real profile then opened with both projects (migrations 43 ms, ready in 44 s).
- **Installers:**
  - `Local Overleaf Desktop Setup 0.2.10.exe`: 1,112,276,818 bytes, SHA-256
    `19e183476b3a3de0a2d26f260ddda55065510f84f2b44c527e345db48dbe7f31`.
  - `local-overleaf-desktop_0.2.10_amd64.deb`: 1,512,397,688 bytes, SHA-256
    `db9f224b8cc6f388fc1621cc4798add0da9cb86d0245e49a3036dee7ceafd99c`.
  - Both hold the source as a Git bundle of the public history only (heads: 8bcc896 and
    origin/master), with no uncommitted edits.

## 0.2.9: a project opens on its main document, and the editor follows a new one (2026-11-30)

- **The report** (0.2.8 installed): opening the paper showed "Currently, no file is selected",
  every folder closed, and v5 nowhere in sight. The user: "WTF is it not opening the _v5_ file
  automatically", "it should be general and robust".
- **Causes:**
  - The server was right: Auto order put `journal_versions/` first, so v5 was the main
    document. The browser was wrong.
  - On opening, the editor reopened the file open last (upstream). That was most likely the v4
    copy the folder sync had removed (the browser's storage was not read), so nothing opened,
    and no folder expanded.
  - An automatic main document (the folder sync's `ensureRootDocumentIsValid`, a compile)
    reached no open editor; only a choice made in the editor did. 0.2.8's `leaveArchive`
    emitted `rootDocUpdated`, but the editor only stored the id. So 0.2.8's "the editor
    follows" was not true.
- **Changes:**
  - `openInitialDoc`: the main document first; the file open last only when there is none.
    Opening it selects it in the file tree, which expands its folders and scrolls to it.
  - `ProjectEntityUpdateHandler.setRootDoc` emits `rootDocUpdated` whenever it changes the
    main document. It is the one owner: `EditorController` and `leaveArchive` no longer emit.
  - `file-tree-open-context`: a new main document opens until the editor has shown one since
    the page loaded. A project opened while the folder sync is between deleting the main
    document and picking another has none yet, so the file open last opens first. After that, a
    new main document replaces the previous one, an empty editor or a deleted file; another
    document or a picture stays open.
- **The paper**, at the user's request ("it should never have been in a journal versions
  subfolder"):
  - `paper_v5_acp.tex` moved to the folder's top level, with the app closed;
    `.latexmkrc` and the paper's AGENTS.md/CLAUDE.md follow.
  - Its `figures/`, `ref.bib` and `copernicus.cls` paths already resolved from there. The
    paper's other session built it: 35 pages, no errors.
- **Tests:**
  - `check-editor-ui --only=main-doc`, new: a folder project with its main document in
    `paper/`, opened the ways the user opens projects. Each step waits until the editor shows
    the main document's `\title`, and its file-tree row is selected and inside the panel. The
    cases:
    - **New project > Existing folder** (the first open);
    - the project list, after a deleted document was open last;
    - **Open folder** on its folder, after another document was open last;
    - the main document moved into `old/` with the page open;
    - the main document deleted while the project was closed, then opened from the list;
    - the main document deleted in the editor (nothing re-picks it) with another document open
      last, then a compile picking one after the page opened.
  - An earlier form of the step (the first five cases, opened by URL) was red on 0.2.8's code at
    its first case: nothing open and `paper` closed, as in the report.
  - The sixth case was red until the editor followed a new main document regardless of the
    file open, as long as none had been shown: without that condition it stays on `notes.tex`.
    With the changes, all six pass.
  - The Git merge-histories step failed twice in a row on a race of its own. Once Git is set up,
    the app's check for new commits opens Sync with Git by itself; the step looked for the
    dialog just before that, then clicked the toolbar button onto the opening dialog's
    backdrop, closing it. It now waits for that check first.
  - Full `check-editor-ui`: all 54 steps pass (template switches and **Set as main document**
    included). `npm run check`: 23 of 23. `npm test`: 145 tests, 144 pass, 1 skipped.
  - The 0.2.9 .deb holds the new `openInitialDoc` loop in its frontend bundle and the one
    `rootDocUpdated` emit in `setRootDoc`.

## 0.2.8: the main document is never an archived copy (2026-11-30)

- **The report:** the paper project opened a stale v4 copy as its main document after the paper
  became `journal_versions/..._v5_acp.tex`. The user: "if it is in the old folder it SHOULD
  NEVER BE PICKED"; it "should have defaulted to v5".
- **The user's project, on a copy:** the app's profile (Mongo, Redis, history, folder link)
  and the folder's 924 mirrored files, in tmpfs. The link pointed at the copied folder and
  Mongo's replica set at 127.0.0.5, so nothing reached the installed app or the real folder.
  - Before opening it, the main document was the root `paper_v4_acp.tex`.
    Its text equalled the link's base, so there were no unsynced edits.
  - The other session had moved that file to `old/`, with two comment lines, and added a
    `.latexmkrc` naming v5.
  - Opening the project (its folder sync) deleted the root doc and added `old/...` as a new
    doc, and the main document became `journal_versions/paper_v5_acp.tex`.
  - Nothing was written to the folder.
- **Without `.latexmkrc`, the ranking was wrong on that project:**
  - 0.2.7 picked `old/paper_v4_arxiv.tex`;
  - without `old/` it would still have picked `arxiv/..._v4_arxiv.tex`, because Copernicus's
    `\Author` did not count as an author and nothing preferred v5 over v4.
- **Changes** (`TexStructure.rankRootDocs`):
  - a document in an archive folder (`old`, `v4_old`, `archive`, `backup`, `obsolete` ...)
    is a candidate only when no other is left, even when declared;
  - `\Author` counts as `\author`;
  - the highest `v<n>` among the candidates' names scores 2.
  - On the copied project, v5 now comes first with or without `.latexmkrc`.
- **Moves:** `ProjectRootDocManager.leaveArchive` runs after every move and rename, in the
  editor or by the folder sync. When a main document goes into an archive folder (by itself
  or with its folder), the automatic choice replaces it and the editor follows. One the user
  sets there stays.
- **Tests:**
  - `test/tex-structure.test.mjs`: the paper's three copies, `\Author`, a declared archived
    root, an archived document alone, and `archived()` on folder names (`bold/` and
    `journal_versions/` are not archives).
  - `npm run check`, a new step: a folder project's `main.tex` moved on disk to `old/`; after
    opening, the doc is at `old/main.tex` and the main document is `draft.tex`.
    - Without the move hook it failed: the main document followed the file to `old/main.tex`.
    - With it, all 23 steps pass.
  - `npm test`: 145 tests, 144 pass, 1 skipped.
## 0.2.7: Sync with Git after a staged deletion (2026-11-30)

- **The failure:** Sync with Git stopped with "Git failed." whenever the folder held a deletion
  already staged (`git mv`, `git rm`).
  - `commit()` gave `git add -A` every changed path, but the old path is in neither the index
    nor the work tree, so git exits 128: "pathspec 'figure.tex' did not match any files".
  - `git add` now skips `D ` entries. `git commit` still takes every path and records the
    deletion from HEAD.
  - **A file staged and then deleted (`AD`)** also stopped Sync. Sync looked for the missing
    file, and committing its path fails too.
    - It is now no change: Sync doesn't list it and doesn't commit it.
    - `git add` still unstages it. Left staged, it made the next merge stop with "Your local
      changes ... would be overwritten by merge" (scratch repository).
  - A git failure that no reason matches is now logged (`git sync failed`).
- **Test:** a step in the UI check's Git part.
  - **Setup:** in the project's folder:
    - commit `figure.tex`, then `git mv figure.tex old/figure.tex`;
    - `git add` a `new.tex`, then delete it; `git status` must show `AD new.tex`.
  - **Then:** Sync with Git. The summary must not list `new.tex`, the remote must hold exactly
    `main.tex` and `old/figure.tex`, and nothing may be left staged afterwards.
  - **Before the change:** the step failed with the user's message (the `git mv` part).
  - **After:** `--only=git` passed all 7 Git steps.
  - `npm test`: 144 tests, 143 pass, 1 skipped.

## 0.2.6: project text cap, Clear cached files, line numbers in the Format menu, word-accurate PDF jump (2026-11-30)

- **"Project too large".** The paper folder in 0.2.5 failed: 308 docs, 7,056,789 characters,
  over web's 7,000,000 (`compileBodySizeLimitMb`, which the desktop had not raised; clsi's cap
  was). `PROJECT_TEXT_MB` (256) in `config/overleaf.cjs` now sets web's cap, clsi's and
  document-updater's JSON limits.
  - **Before the change:** the new step in `npm run check` (five 1.9 MB `.tex` docs) failed
    with `validation-problems` / `sizeCheck`.
  - **Further failure:** with the compile cap raised, **Make a copy** of that project then
    failed in document-updater (8 MiB JSON limit). `maxJsonRequestSize` is now also raised.
  - **After both changes:** all 23 steps pass.
- **Clear cached files.** It now empties the compile folder and compiles again. The UI check
  puts a marker file in the compile folder: it goes and a new `output.pdf` appears.
- **Line numbers.** Line numbers moved from Change template to Format > Line numbers in PDF
  and the editor's right-click menu. The new GET route reads the main document's state, and
  the menu bar reads it again after each compile.
- **Go to code location in PDF** marks the cursor's word and its sentence (`sync-words.ts`).
  - **Tests:** `test/sync-words.test.mjs` uses pdf.js text and `synctex view` boxes from an
    article and a Copernicus manuscript, both with line numbers on. It checks:
    - the word;
    - a 3-line (article) or 2-line (Copernicus) sentence;
    - a word hyphenated across lines;
    - a stop before a displayed equation and none at "al.", "Fig." or "e.g.";
    - nothing in the margin numbers;
    - fallbacks.
  - **On the user's paper (read-only), ACP PDF and SyncTeX file:** at every fourth word of
    its 103 body lines (2,406 positions), the marked word was the cursor's in 99.4% of
    cases. The other 0.4% fell back to SyncTeX's lines: a display equation, and text in a
    `\codedataavailability` argument, for which SyncTeX gives only 10 pt slivers.
    This run checks which word is marked, with widths estimated from character counts.
    Where the browser places the rectangle (canvas widths) is checked by the UI step.
  - **Found there:** SyncTeX measures from the MediaBox, pdf.js from the CropBox, 8.5 pt
    lower in Copernicus. The first version matched only through its tolerance (97.6%, 2.2%
    fallback). It now finds the shift that holds most of the line's words.
- **Results:**
  - `npx electron scripts/check-editor-ui.mjs` (dev server, Xvfb): all 47 steps pass,
    among them:
    - Format > Line numbers in PDF writing `\usepackage{lineno}` + `\linenumbers` and the
      checked right-click item removing it;
    - the arrow marking MARKERWORD (its rectangle over the text layer's) and its sentence's
      3 lines.
  - `npm test`: 144 tests, 143 pass, 1 skipped.
  - `node scripts/check-copernicus.mjs`: 34 pass (the controller's line-number answers changed).

## Unreleased: authors and affiliations, line numbers in every draft (2026-11-30)

**Tools > Authors and affiliations** and the locked author block (`AuthorList.mjs`,
`author-guard.ts`), and line numbers on by default with a toggle (`setLineNumbers`).

- `npm test`: 138 tests, 137 pass, 1 skipped (as before). `test/author-list.test.mjs` covers
  each format: read and write give back the same text (locked); renumbering by first use
  after a removal, a reorder and an addition; an unused affiliation dropped; an email or name
  change keeping a `\href{mailto:..}` note; AGU's `\correspondingauthor` following a rename;
  Copernicus `\deceased`/`\equalcontrib` following their authors; a free-form article
  written as authblk with the package loaded; odd blocks left unlocked; `listProblem`.
- `node scripts/check-tex.mjs` (TeX Live 2026, lineno 5.9): all 17 cases pass, among them the
  six new ones, made from an authblk preprint (so authblk is in the bundled TeX too). lineno's
  line counter at the end of each document:

  | | on | off |
  |---|---|---|
  | preprint (`article`, `amsmath`, `authblk`) | 20 | 0 |
  | AGU (`agujournal2019`) | 32 | 1 |
  | GMD (`copernicus`, `manuscript`) | 15 | 1 |

  By hand (pdftotext): with numbering on, the paragraphs before and after an `align` are
  numbered in the preprint and AGU (lineno 5.9 patches `amsmath` itself); captions are not.
  Copernicus prints every fifth number (its `modulo` option). `\nolinenumbers` first in the
  body stays off through `\maketitle`, whose `nolinenumbers` environments are groups.
- `npx electron scripts/check-editor-ui.mjs --authors-only` (dev server, Xvfb), 4 runs in a
  row before the last two steps were added, then again with them: the title is edited by hand; a letter typed in `\author[1,2]{Bob Ross}` is dropped and
  the dialog opens; adding an affiliation and an author there and removing Bob Ross saves
  `\author[1]{..}`, `\author[2]{Carl Sagan}`, `\affil[1]{University of Bergen}`,
  `\affil[2]{Geophysical Institute}` (the Nansen Center, now unused, goes); Save stays off
  while the new author has no affiliation; the Line numbers box writes
  `\usepackage{lineno}` + `\linenumbers` before `\begin{document}` and removes it again;
  Shift+Alt+F formats a list in the body with the block locked; after a switch to AGU,
  `main_agu.tex`'s block is marked and guarded before any edit, and so is `main.tex`'s once
  it is set as main document again (and not before: a file that is not main is not guarded).
- Found by review: the guard's block was found for the main document of the moment and kept
  when another file became main. It now records which main document it was found for and
  looks again when that changes.
  The first runs failed in the check itself: `insertText` can overtake the click before it,
  so the check now waits for the caret or focus before typing.
- Found by the UI check: an authblk author without marks (`\author{Carl Sagan}`) takes the
  next `\affil`'s number in the PDF. Save now requires an affiliation for every author
  (`listProblem`, used by the server and the dialog alike).
- The real paper (`paper_v4_arxiv.tex`, read only): its authblk author block reads as locked; 0.45 ms per scan of
  its head. It has no line numbers now; the toggle turns them on.
- `tsc` on the new and changed frontend files: no errors besides the paid modules CE lacks.
- Regressions, on the dev server: the whole `check-editor-ui.mjs` passes its 45 checks (the
  guard is in every document); `npm run check` passes its 23; `check-copernicus.mjs` passes 34,
  with its two expected manual-conversion limits. One earlier full run failed in
  `checkMergeHistories`: the app's own "1 new commit" prompt raced the check's click on Sync
  (no author block involved); the next run passed.

## 0.2.4 faster pdfLaTeX passes (from the 0.2.2 review), packaging that spares the desktop (2026-11-13)

An outside review of 0.2.2's recompile path (`local-overleaf-desktop-0.2.2-review.md` and its
patches, not committed) was checked against the code. Its claims were measured on the test
paper with the app's TeX Live 2026 (latexmk 4.88, pdfTeX 1.40.29). The paper has 31 pages,
BibTeX, 9 PDF and 2 EPS figures, and one 2240x2958 matplotlib PNG whose alpha channel is 255
throughout.

- **pdfTeX's compression level: applied, at 3.** pdfTeX re-encodes a PNG that has an alpha
  channel on every pass, at TeX Live's level 9. One pass, as latexmk runs it (7 runs,
  ±0.01 s):

  | level | pass | PDF |
  |---|---|---|
  | 9 | 1.31 s | 1,524,350 bytes |
  | 6 | 1.01 s | +2.5% |
  | 3 | 0.91 s | +16% |
  | 1 (the review's choice) | 0.92 s | +22% |

  - All 31 pages render pixel-identical at levels 3, 6 and 9. The text, the image samples
    and the SyncTeX file are identical too.
  - Level 3 was the user's choice. Level 6 would have given 3/4 of the gain for +2.5%.
  - Through the app, on the dev server, the paper alternated with a copy that its
    latexmkrc keeps at level 9 (8 rounds each):
    - a compile with nothing changed (bibtex, one pass) went from 1.63 s to 1.26 s;
    - a one-word edit that moved `output.aux` (two passes) went from 3.15 s to 2.49 s.
  - How: `LatexRunner` passes latexmk an `-e` that uses latexmk's own pre-TeX code (`%P`).
    It acts only when `$pdflatex` is latexmk's default. A latexmkrc that sets its own command
    keeps it, at level 9; a latexmkrc with other settings gets level 3.
  - Main-file names compile as before: spaces, `é`, `#`, `&`, `'`, `{}`, `^`, `[]`, `()`.
    Names with `$`, `~` or `%` fail, as they already did.
  - Windows has the same latexmk (4.88) and pdfTeX (1.40.29) under MiKTeX. It was not run
    there.
- **CLSI's load-balancer agent: removed.** It listened on ports 3048 and 3049, which
  `start.mjs` doesn't check, so a program holding either one would have crashed CLSI. The one
  local CLSI has no load balancer.
- **Not taken:**
  - Removing the PDF's 0.25 s cross-fade (`pdf.scss`; Electron 44 runs it). The fade overlaps
    the page drawing, nothing was measured, and it hides a blank flash.
  - An in-app RGB copy of fully opaque RGBA PNGs. It is a 163-line PNG codec that puts the
    paper's figure path in the app's settings. In the review's own runs a first conversion
    took 3–11 s, and a compile stopped during one would still go ahead. Saving the figure
    without its alpha channel does more: a pass takes 0.71 s at level 6 or 9 (CPU time), and
    the image samples are identical. That is the author's file, so the app leaves it.
  - Range requests for the PDF: nothing measured, and the PDF comes over loopback.
  - The review's list of things not worth changing (keep `-g`, no cap on passes, the same
    debounce, SyncTeX) agrees with earlier findings.
  - Its remark that Windows runs MiKTeX, not the brief's TeX Live, is right (`start.mjs`). It
    changes nothing here: MiKTeX has the same latexmk and pdfTeX, as noted above.
- **Checks**, on a dev server beside the installed app:
  - `npm test`: 126 pass, 1 skip.
  - `check.mjs`: all 23 steps, including the new `pdf-compression`. A document reports
    level 3, and level 9 with a latexmkrc of its own.
  - `check-main-document.mjs`, `check-folder.mjs`, `check-copernicus.mjs` (34) and the editor
    check (39) pass.
  - Mutations: without the guard, the latexmkrc case fails (3, not 9). Without the `-e`, the
    default case fails (9, not 3).
  - The dev server's CLSI no longer listens on 3048 or 3049.
- **Packaging that spares the desktop.** A new terminal took 20 s or more to open while
  `check-deb.sh` ran. A watchdog timed a new interactive shell every 15 s, and a 4 KB write
  and fsync (a save) every second on the same disk: a SATA SSD without DRAM cache, 76% full,
  ext4. At rest a shell takes 1.8–2.0 s and a save 7–20 ms. What stalls this disk:
  - dpkg syncs each file it unpacks, and check-deb unpacked the 3 GB app four times per image.
    Without those syncs (`force-unsafe-io`, in the throwaway containers only), shells stayed
    at 1.8–2.5 s.
  - Writing GBs at full speed. 5.5 GB at 110 MB/s kept saves under 0.43 s, but by 9 GB in
    3.3 minutes a save took 8.5 s and a shell 9.5 s, and the disk took 3–10 minutes to
    recover. At 20 MB/s it copied 12 GB with saves at 9–11 ms median, 0.2 s at most.
  - A Docker write limit (`--device-write-bps`, 50 MB/s) made saves worse: 1–7 s, and 23 s for
    one 3 GB file. The writes it holds back hold up the shared journal. Dropped.
  - Reading at full speed: the build's TeX check read 88 MB/s, and saves took 2.5–4 s.
  - Deleting many files: 60,000 of the build's in 25 s made a save take 6.5 s. For about 30
    minutes after, the disk was slow on its own (flushes averaging up to 0.6 s, with almost
    nothing written).
- So the bulk stays in memory, and what reaches the disk is paced:
  - check-deb installs into tmpfs (`/opt`, `/tmp`, `/home`) and mounts the baseline
    installer instead of copying it in.
  - The build stages and packs the app in `/tmp` (tmpfs; 9.5 GB at the peak, under its 12 GB
    limit), copies the .deb out at 20 MB/s, sends only the Yarn archives its container lacks,
    and stops the container when done.
  - Each container gets two CPUs and reads at idle priority.
- Results, with the watchdog:
  - The build. With staging and the .deb on the disk, saves reached 5.1 s at its end. In
    memory, they stayed under 75 ms through staging, packing and the copy out. One spike
    remains, 1.9 s during webpack, as the disk came out of that slow spell. Shells: 2.0–3.2 s.
  - check-deb, both images (13 minutes): saves at 5 ms median, over 1 s five times (2.2 s at
    most); shells at 2.0 s median, 2.3 s at most. Memory peaked at 10.8 GB of the 12 (each
    in-memory folder at most: `/opt` 6.3 GB, `/tmp` 5.9 GB, the test user's home 1.8 GB).
  - Installing it here with apt (50 s, without dpkg's per-file syncs): saves at 8 ms median,
    once 2.7 s; shells 1.8–1.9 s.
- In its first run in memory, check-deb's update step failed and the check passed. Its repack
  (`dpkg-deb -Znone -b`, which keeps a temporary copy of the packed data too) filled the 12 GB.
  dpkg-deb was killed, `dpkg -i` failed on the truncated package, and `&&` lists let the check
  go on: set -e ignores a failure inside one. The repack is compressed now, every check is a
  command of its own, and the downgrade check requires the guard's message, not just a
  failure.
- Installer: `scripts/build-deb.sh` (1.54 GB, 3.0 GB installed), then `scripts/check-deb.sh`
  with 0.2.3 as the baseline passed on Ubuntu 22.04 and 24.04: the real upgrade kept the
  project and its main document; `check.mjs` (23), the main-document, folder (14), Git (12)
  and TeX (11 compiles) checks; the same-version, update, downgrade and running-app guards; the
  window. The workstation runs 0.2.4, installed over 0.2.3, and the paper's project opens.

## 0.2.3 Open folder: one project per folder (2026-11-13)

Picking the paper's folder with New project > Existing folder had made a second project of
it, "My_Paper (1)", beside the October project, which had no folder
(0.1.x had none).

- **Open folder** (beside New project) and **Existing folder** open the project whose folder
  it is, or holds it; a folder holding a project's folder is refused. For a folder no project
  uses, Open folder asks: a new project, or one of the user's (the one named like the folder
  preselected), which takes the folder. Existing folder makes a new one, without that
  question. The desktop app opens the system's folder chooser at once.
- A project taking a folder of files follows it: docs keep their ids, files only the project
  had leave it (History keeps them), nothing is written into the folder. An empty folder gets
  the project's files. A folder of files without a `.tex` is refused, so a figures folder
  can't replace a paper.
- A new project of a folder with several full documents (`paper_gmd.tex`, `paper_arxiv.tex`)
  asks which is the main document, likeliest first (`rankRootDocs`: the order the guess
  already used), and says right-click > Set as main document changes it later.
- Found on the way:
  - The first route, `POST /project/:id/folder`, is Overleaf's new-folder route
    (`EditorHttpController.addFolder` answered 400 "Unrecognized key: path"); it is
    `/project/:id/use-folder`.
  - The checks' Mongo client took the installed app's address from `config/runtime.json`, so
    a check beside a running installed app read the user's own database. It follows
    `OVERLEAF_INTERNAL_HOST` now, as `start.mjs --dev` does. A profile's database keeps the
    address it was created at (its replica set), so a dev server beside the app needs a
    profile of its own (README, Develop).
  - A run queued while a project takes a folder (a retry, say) would watch the old folder
    under the new one's names, and the new folder would then go unwatched. The live folder
    now changes with the link. A timing race; no check reaches it.
  - The chosen path was one line cut at its end, hiding the folder's name in a deep path; it
    is cut at its start now, as in the Git settings.
- Each new check-folder step fails when its part is taken out: the project-side base (an
  empty folder stays empty), an empty base (`appendix.tex` stays in the project), no
  `unwatch` (a save in the taken folder is missed), `create: false` not returning first (a
  project is made), the old refusal of a folder inside a project's folder (the first step),
  the chosen main document ignored (the other is the main). The `unwatch` step passed without
  it at first: the take's own changes start a run 250 ms later, which read the save anyway. It
  now waits 1.5 s first, as the folder-replaced step does.
- Checks, beside the installed app (`OVERLEAF_INTERNAL_HOST=127.0.0.4`, port 8785, a fresh
  profile): `npm test` (126 pass, 1 platform skip); `check-folder.mjs` (14) three times on the
  final code; `check-git.mjs` (12); `check.mjs` (22); `check-main-document.mjs`;
  `check-copernicus.mjs` (34); the editor check (39, two runs; shots `ui-open-folder-choice`
  and `ui-open-folder-main` looked at). `tsc --noEmit`: the 14 known upstream errors, none in
  changed files.
- Installer: `scripts/build-deb.sh` (1.56 GB, 3.0 GB installed; GitHub answered over IPv4
  again, so no checksum workaround), then `scripts/check-deb.sh` with 0.2.2 as the baseline
  passed on Ubuntu 22.04 and 24.04: the real upgrade kept the project and its main document;
  `check.mjs` (22), the main-document, folder (14), Git (12) and TeX (11 compiles) checks, the
  same-version, downgrade and running-app guards, and the window. Its first run failed:
  check-deb ran the baseline's `check.mjs` as root, and 0.2.2's has a folder step, whose
  root-only temporary folder the app's user can't read (`folder_not_found`). It runs as the
  app's user now, as the check of the new version did.
- The workstation: installed over 0.2.2. "My_Paper (1)" was deleted (its
  folder stays), and the October project took the paper's folder through the new route: every
  file's hash and `git status` unchanged, and no other project uses the folder. The take left
  in the project 474 files of its October import that the sync ignores (analysis code and data:
  Geant4 sources and objects, MATLAB files, inputs, all in the folder); by the user's choice
  they left the project (History has them; no `.tex` file reads them), so it holds the
  folder's 647 LaTeX files, all synced. The take removed seven files the folder no longer has
  (three moved to `journal_versions/`, four figure files); History keeps them. Two more
  projects of the paper went to the Trash: "my_paper" (imported on Oct 12,
  never edited) and "My_paper" (a blank project).

## 0.2.2 production frontend, safer folder sync, no Redis fsync stalls (2026-11-13)

Same workstation and paper copy. Each pair measured in one session, the two variants
alternating:

| | before | 0.2.2 |
|---|---|---|
| frontend JavaScript in the manifest | 250 files, 32.5 MB | 233 files, 14.7 MB |
| opening the paper in a window: compile sent, PDF drawn | 1.0–1.3 s, 4.1–4.8 s | 0.82–0.86 s, 3.4–3.7 s |
| the window: script time, JS heap, memory | 1.03–1.17 s, 35 MB, 400 MB | 0.74–0.77 s, 30–32 MB, 360 MB |
| Node services' memory (PSS): after start, after compiles | 1.37 GB, 1.57 GB | 0.92 GB, 1.01 GB |
| fsynced Redis writes during a 3 GB copy: over 100 ms, longest | 52, 1.2 s | 0, 0.05 s |

- Frontend: webpack's production build (React's production code, minified, no source
  maps); the watcher keeps the development build. The build takes 83 s (was 36 s).
- Ctrl+Enter while an auto-compile waited compiled twice; the waiting one is now dropped.
  The new `compiler.test.ts` case fails on the old code ("called twice").
- Folder sync. Each check step below fails when its fix is taken out:
  - A file is written whole, through a temporary file renamed onto it. A read-only file
    is left alone, then written once it can be, keeping its mode (it was written in place,
    and never again after a failure).
  - A folder that couldn't be read counted as deleted: its files were deleted from the
    project. It now keeps what the project last had.
  - A run that failed or left something out counted as done; it is now tried again 1, 2,
    4 … 30 s later. Unnamed watcher events and a failed watcher start a run.
  - Linux: Node's recursive watcher follows each file by inode, so once a save replaced a
    file (renamed onto it, as many editors save, and now the app), later saves of it were
    missed: check-folder's compile step compiled the text before a save. Each folder is now
    watched on its own, and a folder replaced (a parent's event names it) is watched anew.
    Twelve writes by the app while typing started no run.
- Redis fsyncs its log once a second (was each write). In this release's checks one
  Redis command took 13.2 s, failing an editor-check step, and a lock wait timed out after
  10 s in a folder check (the retry recovered); doc-updater's profile showed the time in
  single Redis commands, not in contention. 0.2.1's failed installer check, right after
  installing 1.5 GB, fits this. A power cut or system crash may lose the last 1–2 s of the
  edits Redis holds.
- Node services: `--max-semi-space-size=4`. Ready in 4.05–4.10 s (3.96–4.23 s without);
  compiles of the paper took the same time (CLSI 1.6 s; 1.7–2.1 s end to end, 1.6–2.2 s
  without); typing to the file 0.96 s on average with it, 1.00 s without (12 each).
- Checks: `npm test` (125 pass, 1 platform skip); `compiler.test.ts` (4);
  `check-folder.mjs` (12) five times from fresh starts; `check-git.mjs` (12); `check.mjs`
  (22); `check-main-document.mjs`; `check-copernicus.mjs` (34); the editor check (37, three
  runs; one more had failed in the 13 s Redis stall above); `check-lifecycle.mjs`
  (workflows, two runs; an empty profile ready in 9.5 s).
- Installer: `scripts/build-deb.sh` (1.56 GB, 3.0 GB installed), then `scripts/check-deb.sh`
  with 0.1.8 as the baseline passed on Ubuntu 22.04 and 24.04: the real upgrade kept the
  project and its main document; `check.mjs` (22), the main-document, folder (12), Git (12)
  and TeX (11 compiles) checks, the same-version, downgrade and running-app guards, and the
  window. The network had no IPv4 that morning, so GitHub was out of reach and the
  containers had no network: the packaging step ran again with electron-builder's checksum
  download off (`-c.electronDownload.isVerifyChecksum=false`), once the cached Electron
  44.7.0 zip's SHA-256 matched the `electron` package's `checksums.json`, and check-deb's
  containers used the host's network. Installed over 0.1.8 on the workstation.

## 0.2.1 faster start, first compile and typing to the file (2026-11-12)

Measured on the Ubuntu 22.04 workstation (8 cores) with the development server and a copy
of a 31-page paper (336 files, 146 docs, three EPS figures), before and after:

| | 0.2.0 | 0.2.1 |
|---|---|---|
| start to ready | 5.5–6.4 s | 4.5–4.7 s |
| opening the paper in a window, to its PDF drawn | 4.6–5.0 s | 3.7–3.9 s |
| that first compile (a full sync) | 3.2–3.5 s | 2.3 s |
| Ctrl+Enter after typing: answer, PDF fetched | 2.2 s, 2.3 s | 1.8 s, 1.9 s |
| typing to the file, in the window | 3.4 s | 0.8–0.9 s |
| Node services' memory, a minute after ready | 1.97 GB (10) | 1.82 GB (9) |

- Start: the services start with Mongo and Redis, and web with them unless the list of
  migrations changed. Ports are polled every 25 ms (was 300), the replica set every 50 ms
  (was 500). Three launches in a row: 4.48, 4.53 and 4.74 s; the 0.2.0 order measured the
  same way the same day: 6.45 s. Mongo now takes 2.2–2.7 s to be ready, sharing the CPU with
  the services' startup, but web listens 1.5–1.8 s after it. A first launch on an empty
  profile reached ready in 9.4 s, its 184 migrations run before web; the services started
  before the replica set existed logged no errors.
- A compile's full sync (the first compile after the project is opened again) leaves files
  whose bytes are unchanged as they are. The paper's three EPS conversions kept their times
  through every reopening measured, and its LaTeX run took 1.7 s instead of 2.1 s. An EPS figure
  replaced on disk and compiled 50 ms later was converted again (19,431 bytes, the other
  figure's conversion); restored, it was converted back (8,231 bytes). CLSI's `UrlCache`
  unit tests: 10 pass; the new same-bytes case fails on the old code.
- A compile waits only for changes seen in the folder: compiles through the API took
  1.68–1.73 s with no change, 1.76–1.77 s right after typing (was 1.9–2.1 s) and
  1.95–2.13 s right after a save on disk, 0.25–0.36 s of it bringing in the save. The
  folder sync reads only the docs whose `rev` changed: listing the project took 16–47 ms
  when no doc had changed (reading every doc took 105–170 ms).
- The editor sends edits every 0.25 s (was 2 s), and the folder sync follows the editor
  0.25 s after its last edit (was 1 s), at most 1 s while typing (was 3 s).
- The notifications service no longer runs (its notices need other users), CLSI skips its
  qpdf pass and copies 8 files at a time (was 1).
- Checks: `npm test` (125 pass, 1 platform skip); `check-folder.mjs` (9; typing to file
  425 ms, save to editor 414 ms); `check-git.mjs` (12); `check.mjs` (22);
  `check-main-document.mjs`; `check-copernicus.mjs` (34); the Electron editor check
  (37 steps). That check needs an Xvfb screen at least 1600 px wide: with xvfb-run's
  default 1280 px screen its sort-menu step timed out twice, so the README and reference
  now give the screen size.
- Installer: `scripts/build-deb.sh` (1.49 GB), then `scripts/check-deb.sh` with 0.1.8 as
  the baseline, passed on Ubuntu 22.04 and 24.04: the real upgrade kept the project and its
  main document; `check.mjs` (22), the main-document, folder (9), Git (12) and TeX
  (11 compiles) checks and the window passed on both. A first run had stopped on 22.04 in
  `check-folder.mjs`: files added and deleted on disk weren't in the project within 10 s.
  document-updater couldn't take the project's lock for over 20 s (four RedisLocker
  timeouts) and the folder sync's write of `main.tex` got 409 five times. It was that
  server's first folder check; 23 more runs in the same container passed. The cause is not
  known yet.

## 0.2.0 folder-backed projects, preprint template, faster start (2026-11-12)

Each project is now a folder on disk: new projects go in `Documents/Local Overleaf`, and
New project > Existing folder opens any folder in place. The editor writes to the folder,
and saves made there by other editors or AI agents reach the open document with no popup.
Git sync works on that folder. "Preprint (arXiv, ESSOAr)" replaces "Standard article".
Checked on an Ubuntu 22.04 workstation with the development server, then the installer.

- 126 unit tests: 125 pass, 1 platform skip. The new `test/folder-link.test.mjs` covers
  the plan: an edit on either side, both edited (the disk wins, non-overlapping editor
  edits kept), modify against delete, renames both ways, the first link, the empty-side
  guard and which file types a project holds.
- `scripts/check-folder.mjs` (new), 9 checks pass: a save on disk reached the open
  document in 375 ms with source `local-folder` (no popup) and typing reached the file in
  1.1 s; edits made at once were merged on both sides, overlapping parts the disk's; 40
  keystrokes typed while another editor saved the file were all kept; renames kept the
  doc id both ways;
  Windows line endings were kept; a compile took a save made just before it and wrote
  `main.pdf` and `main.log` next to `main.tex` without importing them; an emptied folder
  never emptied the project; a deleted folder was written again when the project opened.
- `scripts/check-git.mjs`, rewritten for the folder model, 12 checks pass: a project in a
  subfolder of a repository, other and ignored files never staged, commits made in the
  folder pushed, `.gitattributes` renormalization, an empty repository cloned, Set up
  Git, unrelated histories, branch switch and stop syncing.
- `scripts/check.mjs` (22 checks), `check-main-document.mjs` and `check-copernicus.mjs`
  pass. The Electron editor check passes all 37 steps on Linux under Xvfb, including
  Existing folder with a typed path.
- The document updater's `setDoc` with an expected version answers 409 when stale and
  200 when current or absent. Quitting right after a keystroke stopped the app in 0.8 s
  with the keystroke in the file.
- Real scale, on a clone of a 1.8 GB paper repository in a temporary folder: Existing
  folder took 4.5 s and holds 336 files, 36 MB (data files stay on disk only). First
  compile 8.2 s (sync 0.7 s, LaTeX 7.2 s), next 2.75 s, after a restart 2.9 s. Typing to
  file 1.3–1.4 s, save to editor 0.5–0.6 s. That repository tracks the main PDF, so each
  compile changes a tracked file that Sync then commits.
- Start to ready: 7.1 s before, 5.5–6.1 s after (`NODE_COMPILE_CACHE` in the profile;
  migrations skipped while the list of migration files is unchanged, 0.43 s to 0.05 s).
  CLSI keeps compile folders 30 days instead of 2.5, so the first compile after a
  restart reuses them.
- Windows paths (Electron's `documents` folder, reserved names, the native folder
  dialog, `tar.exe` in the UI check) were reviewed, not run.
- Frontend ESLint passes on the changed files; `tsc --noEmit` reports the 14 known
  upstream errors and none in changed files.
- Installer: `bash scripts/check-deb.sh` with the 0.1.9 installer as the upgrade baseline
  passed in clean Ubuntu 22.04 and 24.04 containers. The 0.1.9 project and its main
  document survived the upgrade. As the app's user, `check.mjs` (22 checks),
  `check-main-document.mjs`, `check-folder.mjs` (save to editor 406 and 421 ms, typing to
  file 1.2 and 1.4 s) and `check-git.mjs` (12 checks) passed; every TeX fixture compiled;
  the same-version, update, downgrade and running-app guards held; the window opened on
  the project list (`dist/deb-window-ubuntu-22-04.png`, `dist/deb-window-ubuntu-24-04.png`,
  not committed). The checks now run as the app's user because Existing folder reads and
  writes the folders they make.
- The same check with 0.1.8 as the baseline (the version installed on the workstation)
  first failed the keystroke step: 26 of 40 keystrokes were kept. Typing was slower in
  that container, so the app had written some keystrokes to the file before the check's
  save, and the check saved the copy it had read before typing. That older copy changed
  line 1 back, so on line 1 it won, as the clash rule says. Reproduced on the development
  server with keystrokes 300 ms apart: 29 of 40 kept with the older copy, 40 of 40 when
  the save is of the file as it is. The check now saves the file as it is, the docs state
  the per-line rule, and the final installer, built from the uncommitted working tree,
  passed the whole check on Ubuntu 22.04 with the 0.1.8 upgrade.

## 0.1.8 review of recent changes — 14 October 2026

Reviewed the changes after 5394400, including inline bibliography export, journal
switching and moved-workspace Git sync. Reproduced and fixed no-conflict wording
replacement inside comments, verbatim examples and unrelated body text. Wording
now changes only a complete declaration. Added export guards for existing files
and multiple active bibliography commands; identical exports remain a no-op.

- Opus follow-up identified overbroad declaration headings and stale bibliography
  export after changing the main document. Heading matches are now anchored and
  the export checks existing compile path/status metadata before writing.
- 117 unit tests pass with no skips. A focused preservation reproduction failed
  before the fix; active declarations still change wording in both directions.
- Production frontend build and focused frontend ESLint pass. The review also
  found the heading-pair inference error in standalone converter type checking;
  the pair list now has an explicit tuple type.
- The new folder-collision fixture exposed an existing ZIP-import failure for
  directories ending in `.tex`. The root-document scan now uses the options
  supported by pinned globby 5 (`nodir`, `nocase`, `follow`); the live regression
  retains that ZIP and checks uppercase `.TEX` root-document selection too.
- A fresh Debian build exposed Windows CRLF endings in the portable TeX package
  list. The Linux setup strips carriage returns before passing names to tlmgr;
  package versions and dependency lists are unchanged.
- The baseline live server suite passed all 22 checks; the full local Git suite
  passed, including the moved-workspace regression. No external repository was
  modified or pushed by these synthetic Git tests.
- Baseline Copernicus tests produced 27 successful compilations and the two
  expected manual-conversion failures. Expanded release checks also compile
  exported submission copies without a bibliography database, reject conflicting
  export paths and retain existing project files.
- Native Windows computer use verified the real desktop menu, inline export,
  AGU-to-GMD conversion and rendered PDF. Full release results, packaged desktop
  checks, Linux checks, source recovery and hashes are recorded in the release
  report beside the installers. A successful PDF is not submission certification.

The inherited AGENTS.md pointer names a missing parent file on this recovered
machine; the user-provided minimal-change instructions were followed. No private
manuscript data, identifying details or artifacts were added to this repository.

## GMD/AGU compliance and inline-bibliography export — 14 October 2026

Checked against GMD's manuscript composition and LaTeX instructions (Copernicus package
7.16, the bundled version) and AGU's text-graphics requirements, submission checklists
and LaTeX submission guidelines (`agujournal2019.cls`, byte-identical to AGU's September
2025 download). Development server, not a new installer.

- 114 unit tests pass, 1 skipped (as before). New cases cover a longer Conclusions
  heading, Open Research after the appendices, no template packages added to a former
  AGU document, the no-conflict sentences, the extended Plain Language Summary journals,
  the new warnings and the export. The new Copernicus-file cases fail on the previous
  converter.
- `scripts/check-copernicus.mjs`: every conversion compiles, the two agreed
  manual-conversion limits fail as expected, and the export writes `main_agu_submit.tex`
  from a real compile's `.bbl`. `scripts/check.mjs` passes all 22 checks.
- The Electron editor check passes all steps, including Tools > Export with inline
  bibliography. Its figure step now opens `main.tex` first: the journal steps added in
  0.1.7 leave another document open, and the 0.1.7 run had used `--journal-tools-only`.
- `tsc --noEmit` reports the 14 known upstream errors and none in changed files; ESLint
  passes on the changed frontend files; production frontend build passes.
- A private AGU manuscript (outside the repository) was converted in memory: GMD/ACP → AGU
  now compile against its January 2019 class (before: "Option clash for package
  trackchanges"); the GMD output compiles; the inline-bibliography export compiles with
  the `.bib` removed, without BibTeX and with no undefined citations.

## 0.1.7 conversion fixes — 14 October 2026

- 109 unit tests pass, with no failures or skips. New synthetic cases cover native
  AGU/GMD/ACP cycles, author prefixes/suffixes, visible unmatched and legacy
  correspondence, populated summaries, availability child sections, early/late
  statements, appendix environments (including local subappendices), saved styles,
  persistent warnings, unrelated-package false positives, both AGU draft modes,
  multiple local appendix blocks and non-exact citation variants.
- The expanded 25-case audit produces 23 successful PDFs. Its two compiler failures
  are explicitly accepted manual-conversion limits: journal citations inside unchanged
  included files and Copernicus-only commands when leaving that class. They are not
  counted as successful automatic conversions. Separate manually corrected controls
  compile through the app. Correspondence and marked manuscript content were checked
  in extracted PDF text; representative pages were visually inspected.
- The Electron journal-tools check passes AGU/GMD/ACP selection, main-document/file-tree
  changes, recompilation, warning persistence after reopening, no-op wording, History
  and revert. Direct browser inspection confirmed the warning and guidance layout.
- Production frontend build, focused frontend ESLint and standalone converter type
  checking pass. Full backend ESLint remains unavailable because the recovered source
  lacks `upstream/tsconfig.backend.json`.
- Claude Opus 5.5 at xhigh reviewed the implementation through the Claude subscription.
  Its appendix-environment boundary and unrelated-command warning findings were fixed;
  its targeted follow-up confirmed both resolved without release-blocking regressions.
  Its further local-subappendix observation was fixed with a dedicated unit regression.
- Earlier failed runs are retained as evidence: an outdated included-boundary assertion
  was corrected to test the agreed preservation behavior, a short-title regression
  introduced during implementation was fixed, and the UI test launch was corrected
  after its logging pipe closed prematurely. None is presented as a passing run.
- The complete development HTTP run and final extracted-installer checks are recorded
  in the release validation report beside the installer, including offline compilation,
  warning responses, collision protection, History/revert and source recovery.
- The completed development HTTP run has 27 successful compilations and two explicitly
  expected manual-conversion failures; the manually corrected controls are included
  in the successful count. Earlier partial runs do not replace this full run.
- Remaining supported boundaries and manual workarounds are documented in
  [REMAINING-LIMITATIONS.md](REMAINING-LIMITATIONS.md), also shipped beside the installed
  README. No private manuscript material or identifying test evidence is included in
  the repository, source snapshot or installer.

The 0.1.7 record qualifies the earlier 0.1.6 results below; the earlier test selection
did not expose all conversion limitations. No Linux release is validated here.

## Earlier validation

Windows 11 x64, 10 October 2026. Development release; acceptance work is recorded
here as it completes. The original WSL installation on port 8084 is stopped and
retained as a recovery snapshot.

Completed so far:

- Actual Windows MongoDB replica set, Redis, and all ten Overleaf services start
  on loopback. Redis MULTI/EXEC, Lua EVAL and AOF recovery exercised.
- Full Chrome editor: create, edit, compile, PDF preview, reload after restart.
- HTTP workflow: no login, entry-page redirects, CSRF and Origin rejection,
  multi-file ZIP import, nested-file compilation, PDF download, ZIP export,
  history revisions, SyncTeX in both directions and texcount.
- pdfLaTeX article with TikZ/PGFPlots, Beamer, bibliography with Biber, XeLaTeX
  Unicode and LuaLaTeX Unicode: all five compile with installation disabled.
- Paths with spaces and an accent exercised by the TeX tests.
- Deliberate looping TeX: manual cancellation and timeout both terminate the
  latexmk process tree (about 2.2 and 2.5 seconds respectively).
- Graceful shutdown flushes document/history queues without errors; saved work
  survives restart. A forced development process interruption also recovered.
- Electron starts the same service launcher, loads `/project` and uses a
  sandboxed renderer. Full interactive Electron UI parity still needs a pass;
  the later desktop checks below cover startup, compilation and exit.
- Path containment checks pass under Windows Node and Linux Node in WSL.

Additional completed checks:

- Windows frontend watch build succeeds; an incremental build completed in
  2.7 seconds. The rebuilt editor and PDF preview were checked in Chrome.
- Private relocated MiKTeX in `LocalOverleafDesktop-Test-é`: all five offline
  examples pass. Automatic `tikzducks` installation succeeds; a deliberately
  unreachable proxy produces an error, and a subsequent compile with package
  installation disabled succeeds. Only the private test copy was changed.
- Packaged Electron loads `/project`; all HTTP workflow checks pass against its
  services with system PATH stripped to Windows System32. This exercises the
  pruned dependencies, bundled binaries and accented profile path.
- Occupied ports are rejected before starting any services.
- WSL editing queues were flushed and its services stopped before export.
  Windows restore: 93 documents, zero failures; all 43 collection receipts and
  all 45 project/history/output file hashes match the snapshot exactly.
  The original WSL installation remains intact.

Installer and migrated workspace:

- Unsigned per-user NSIS installer: 925,998,907 bytes (883 MiB). Actual installation
  completed with exit code 0 and created the Start Menu shortcut/uninstaller.
- The installed app loaded the migrated project and compiled a 94,820-byte PDF.
  Its original source, history revisions, identity and access from a fresh browser
  session were verified. Word count returned 28 text words.
- Uninstall completed with exit code 0. All 259 recorded database, project,
  identity and package files remained byte-for-byte unchanged, including the
  downloaded package in the private test profile.
- Reinstalled the same release successfully (exit code 0); all 259 recorded files
  were still unchanged before relaunch. This is a reinstall test, not a test of
  upgrading between different versions.
- Confirmed another 23 common package/class files in the bundled seed, including
  bm, subcaption, REVTeX, IEEEtran, memoir, KOMA-Script and algorithm packages.
- After reinstall, the original project again compiled successfully, retained
  history and word count, and opened in two fresh sessions. Chrome's Recompile
  button produced the PDF preview. CSRF, Origin, Host and private API checks pass.

Cleanup removed 15.29 GB of generated staging copies, downloaded archives,
development test data and duplicate vendor sources (retained in the source ZIP).
Automatic approval review blocked the final cleanup command, so the synthetic
`LocalOverleafDesktop-Test-é` profile and small remaining build logs remain.

Still outstanding: full interactive Electron parity and a clean Windows VM
acceptance run. A clean VM is unavailable here.
This machine has other developer runtimes installed; stripping
PATH does not constitute a clean Windows VM test. No Linux desktop release is
claimed. Offline examples use MiKTeX's disabled package installer; network adapters
were not disabled. Extra external tools such as Python/Pygments are not bundled.

Desktop follow-up, 10 October 2026:

- The close handler checks No/Yes, cancellation defaults, repeat close during
  shutdown, and waiting for the backend to exit before the window closes.
- Compiled NSIS checks exercise missing, different and matching installed versions
  and stale registry entries whose executable has been removed;
  silent same-version setup exits with code 2. The interactive page offers
  Overwrite/Abort before installation. Native dialog interaction remains manual.
- Original multi-resolution app and installer icons replace the Electron artwork;
  the installer uses the same design with a download badge.
- The stock example now includes original EPS, PDF and PNG graphics. All three
  engines compile it with package downloads disabled; EPS conversion is repeated
  from its source. Added the missing grfext dependency to the bundled package set.
- Created "Local images example" through the installed app's normal example
  endpoint. Its ZIP contains all three images; it compiled to a 285,387-byte PDF,
  with history, a fresh session and 640 text words verified.
- Updated installer: approximately 881 MiB. Reinstallation completed with exit 0.
  Running it again silently returned exit 2 and left the installed app unchanged.

Startup and exit UI, 10 October 2026:

- The installed Electron app displays the new startup card and advances through
  actual launcher phases. The bar counts completed steps, not elapsed time.
- Native Computer Use clicked the top-right cross. No was the default; clicking
  No continued startup to the project list. Escape also dismissed the dialog
  while editing without losing the visible edit.
- Clicking Yes flushed one edited project with zero failures and closed the app
  after 23 seconds. No processes from the installation remained running.
- Reopened the image example in Electron: the test edit survived and its PDF
  rendered. Removed the temporary comment afterwards.
- The final closing modal appears immediately, blocks new edits, and advances
  through saving, editor shutdown and local storage shutdown. The editor remains
  connected underneath it to finish sending changes. Native UI verified both
  visible phases and automatic closure of both windows.
- Stopping the stateless proxy after service shutdown removes an idle-connection
  wait. Measured final exit: 14.7 seconds versus 23.1 seconds before this change;
  all installed app processes exited. The upstream 10-second editor drain remains.
- Exported main.tex after restart exactly matches the original example template;
  the temporary persistence-check comment was removed.
- All five runnable checks pass, including startup status rendering, close
  confirmation, repeat close during shutdown, path checks and installer checks.

Performance update 0.1.1, 10 October 2026:

- Five launches of the same installed runtime/profile: baseline HTTP readiness
  27.808 / 27.469 / 27.808 / 28.741 / 30.299 seconds; updated readiness
  18.231 / 20.598 / 18.103 / 17.793 / 18.682 seconds. Medians: 27.808 -> 18.231.
  These measure the real project HTTP response after service readiness, not the
  splash appearing or a precise browser-paint benchmark. Filesystem caches were
  not forcibly cleared; this is a development machine, not an isolated VM.
- Complete idle exit medians: 14.978 -> 1.060 seconds. Updated individual exits:
  0.968 / 1.245 / 1.060 / 1.113 / 0.898 seconds. No hidden backend is kept running.
- Startup CPU profiling identified repeated PnP/Node filesystem resolution.
  Native relative imports now resolve once; validated PnP paths are not resolved
  again. Module-resolution checks cover packaged imports and missing-file errors.
- Web and private API now share one process. The full HTTP check passed login-free
  access, CSRF/Origin rejection, ZIP import/export, nested-file compilation, PDF,
  history, SyncTeX in both directions, and word count.
- Two real WebSocket clients exercised a refused shutdown with one unresponsive
  client, successful resume, delayed edits in two files, and a looping compilation.
  Saving and cancelling the compile took 3.053 seconds through complete exit.
  Restart verified exact contents, history and PDF; the synthetic project was removed.
- Native Windows close-button tests passed No, Escape and Yes. Simultaneous Chrome
  and Electron edits were acknowledged; all application processes stopped in
  2.087 seconds. Chrome received the completed-shutdown message.
- Repeated shutdown requests during startup stopped all started services cleanly.
- A clean profile with an accented path initialized in 59.432 seconds; its next
  launch took 21.246 seconds. The native TeX copy itself took 12 seconds for 24,885
  files. The earlier JavaScript copy exceeded the three-minute test deadline.
- Ten unit/integration checks pass. No dependencies or language runtime were added.

Automatic approval review blocked removing the incomplete first-copy test profile.
It remains under `.dev-profile`, outside the installed app and release archives.

Installed release verification and cleanup, 10 October 2026:

- Upgraded 0.1.0 to 0.1.1 with installer exit 0. The first attempt exposed a
  262-character native-addon build-object path that the old NSIS uninstaller
  could not rename. A standalone NSIS probe reproduced the failure. Removing
  that one generated file allowed the upgrade; user data was not involved.
  Packaging now excludes native build objects and rejects paths that exceed
  NSIS's limit at the default installation location. All 53,793 packaged server
  paths passed this check. This upgrade required that one-time repair.
- All 625 recorded database, project, identity and package files remained
  byte-for-byte unchanged before relaunch. Installed app/EXE versions are 0.1.1;
  the desktop source and twelve changed server files match the working source.
- Same-version silent setup returned 2 without overwriting the installation.
- The migrated project and image example compiled to 94,820-byte and
  285,387-byte PDFs, respectively; both retained history and fresh-session access.
- The final installed-app UI close repetition was interrupted by the user's
  physical Escape key. The earlier native Yes/No/Escape checks above still apply.
  Subsequently, the normal save-and-stop command closed Electron and all backend
  services in 735 ms (saving: 45 ms). Independent Windows process and listener
  checks found zero remaining application processes and zero listening ports.
- Removed 2,499,146,257 bytes of redundant archives, profiling output and 186
  obsolete frontend bundles. The previous installer/source release is retained.
  Automatic approval review also blocked deleting the completed disposable test
  profile. Both test profiles remain available for user-managed cleanup.
- `scripts/cleanup.ps1` previews by default and requires `-Apply` to delete its
  fixed list of build-cache/test folders. Windows PowerShell preview passed;
  active-app protection refused cleanup while Electron was running. Source,
  runtimes, release installers and the installed workspace are preserved.

Final native close-button retest, 10 October 2026:

- The user opened the installed 0.1.1 app. Clicking its top-right close button
  opened the confirmation; No and Escape each dismissed it and kept the workspace
  open. Clicking Yes closed the app. Independent Windows checks found no remaining
  application processes, windows or listeners on the application's loopback ports.
- The installed desktop source matches the committed source. A close-button
  failure was not reproduced. The earlier cleanup warning occurred while the
  verification instance was still open after interrupted automation.


## 0.1.6 GMD / ACP development validation (14 October 2026)

- Restored original source and preserved the pre-existing othello manifest removal.
- Unit suite after review fixes: 94 passed, 0 failed, 0 skipped.
- Existing HTTP regression suite passed: imports, compilation, PDF/ZIP, history,
  SyncTeX, formatting, AGU switching, file rules and cancellation.
- Focused Copernicus HTTP checks passed 18 real compilation paths: article to
  GMD/ACP, each back to article and AGU, AGU back to each, and GMD/ACP between each
  other, plus GMD/ACP preamble-bibliography and included-appendix cases and their
  return to article with geometry/hyperref/bibliography options restored, plus numeric
  plain-style bibliography round trips for both journals. Automatic
  TeX package installation was disabled for the successful runs.
- Class file insertion, nested source paths, original preservation, populated
  metadata, idempotence, project-owned files, missing assets, collisions and
  History/revert checked. Representative PDFs visually inspected for author blocks,
  single-column layout, line/page numbers, equation/appendix numbering and references.
- Focused real-input Electron journal-tools suite passed, including the existing AGU
  workflow and publication-unit UI, EGU/Copernicus journal dropdown, both PDF previews,
  reopened selection, switching back and History/revert. Earlier broad UI checks
  passed folder import/sorting, Git workflows, SyncTeX, formatting and PDF zoom;
  their initial journal-dialog failure led to the scrollable-dialog fix.
- Screenshot review caught missing frontend translation-whitelist entries. These were
  added, and both journal guidance texts and the submission link are now asserted by
  the passing UI check.
- Frontend production build and focused frontend ESLint passed. Standalone converter
  TypeScript check passed. Full backend ESLint cannot resolve the recovered source's
  missing upstream/tsconfig.backend.json; no successful full backend lint is claimed.
- A real aborted-static-request crash was reproduced in the existing send patch;
  a closed-response guard and a regression test now prevent the crash.
- Additional Copernicus TeX dependencies are listed in config/tex-packages.txt and
  added to the installed manifest. No runtime/dependency version was upgraded.
- Existing upstream development-mode React warnings about an optional settings
  component still appear; the tested editor workflows complete successfully.

Packaged-installer and source-restoration verification results are recorded beside
this release's installer after the build. No Linux installer was built for 0.1.6.

Independent static review: Claude Opus 5.5, xhigh, via the user's Claude subscription.
The initial review identified H1 and M1-M4. Regression tests and fixes cover preamble
bibliography positioning, package/style restoration, corresponding-author metadata,
statement boundaries and conflicting Copernicus packages. Further cases cover nested
citations, compound family names, class options and appendix metadata. The source
snapshot includes these fixes; final review reports are delivered with the installer.

Claude's targeted follow-up confirmed H1 and M1-M4 fixed and identified R1 (included
appendix ordering) and R2 (plain numeric bibliography restoration). R1 is fixed by
keeping combined availability at the first original statement. R2 is fixed by loading
numeric natbib mode for restored standard numeric styles; unknown incompatible styles
remain in comments with an explicit warning. Both have passing unit and offline live
compile regressions. Corresponding-author email is asserted in the native Author field.


## 0.1.9 main-document and compile-diagnostics regression checks (2026-10-15)

The release fixes manuscript-versus-supplement selection, preview invalidation and
recompilation on main-document changes, obsolete compile responses, and missing
errors after a repeated failed build. Explicit root declarations and valid saved
main-document choices remain authoritative. Template corrections made in place
also request a new preview.

Checked against an isolated development profile, with the installed user profile
untouched:

- Folder import selects `paper_full.tex` from the original folder.
  Synthetic longer/newer supplements, reversed upload order, supplementary-only
  projects and explicit supplementary roots are covered by regression tests.
- API integration checks compare extracted PDF text before and after GMD
  conversion; two unchanged failed builds both contain the actual TeX diagnostic.
  A failure in `.latexmkrc` exercises compiler output without a TeX log.
- Browser inspection confirms that changing from the supplement to the GMD
  manuscript replaces the rendered content with auto compile both off and on.
  An in-place GMD correction also refreshed the PDF with auto compile off. Selecting a
  broken root and recompiling twice shows `Undefined control sequence` at the
  correct file and line, with no previous-document PDF offered.
- Compiler unit tests cover unavailable root paths, queued root switches,
  A → B → A races. Sequential local compiles have no extra cooldown. Log tests cover missing
  TeX logs, failed log downloads and cancellation.
- Root-selection/update and invalid-root recovery tests: 31 passed; compile-manager tests: 25 passed; CLSI runner tests: 11 passed.
  Frontend compiler/log tests: 6 passed. Desktop unit suite: 118 passed, one platform-specific skip.
  Frontend compilation and the standard API integration suite passed.

Run `OVERLEAF_CHECK_URL=<test server> node scripts/check-main-document.mjs [folder main.tex]`
for the new API regression checks. This creates test projects, so use a test profile.
The optional folder is read and imported, and must get `main.tex` as its main document; its
files are not modified or committed.


Final installer checks passed on **Ubuntu 22.04 and Ubuntu 24.04**, using the
0.1.8 installer as the upgrade baseline. Both preserved the existing test project
and its main document, passed the standard application and new main-document API
checks, Git sync checks, and all bundled TeX-engine fixtures. Same-version overwrite
and downgrade protection, refusal to replace a running app, and desktop launch
were checked. The screenshots are in `dist/deb-window-ubuntu-22-04.png` and
`dist/deb-window-ubuntu-24-04.png` (generated, not committed).

The final installer was built from commit `29c65c6` and includes that source history.
Only this validation record was updated after packaging. No installation or project
changes were made to the user's installed application.

## 0.2.5 Windows installer candidate (2026-11-13)

Windows packaging now uses ZIP/Deflate level 1 and the builder's direct extraction
path, instead of extracting a 7z tree into temporary storage and copying it again.
The Windows build wrapper removes only this version's intermediate ZIP/7z archives
before building, so an interrupted archive cannot be reused by timestamp.
Linux packaging is unchanged apart from the shared release version.

The two Perl compiler-only trees are omitted (2,874 files, approximately 386 MB).
All TeX programs, fonts, packages and conversion support remain; a package check
compares every TeX installation file's size and checks Perl DLLs, licenses and
required modules. The prepared app has roughly 47,200 files instead of 50,100.
Setup refuses a running app with exit 3, preserving unsaved work; silent same-version
setup retains exit 2. No application API or project-data format changed.

Validation on Windows:

- 127 tests passed, including real NSIS probes for version handling and refusal to
  kill a running process, plus corrupt-data rejection by the actual ZIP plugin.
- Packaged API, folder synchronization, Git and Copernicus journal-conversion suites
  passed with an isolated profile.
- All eleven TeX fixtures passed using the app-prepared profile TeX tree and trimmed
  Perl runtime. Direct staging-tree XeTeX tests initially failed because the font
  cache is intentionally generated at first launch; the prepared-profile rerun passed.
- The candidate reached its project screen after approximately 34 seconds on its
  fresh test profile while packaging was active. This is not a controlled timing comparison.
- The existing installed 0.2.4 executable still matches the preserved baseline hash.

Follow-up installation checks used a separate app identity, installer cache,
registry key and destination, with shortcuts and automatic app launch disabled:

- Fresh installation of the 0.2.4 baseline and upgrade to the 0.2.5 payload both
  exited successfully. All 47,204 installed files matched the prepared payload's
  sizes; the old Perl compiler directories were absent after the upgrade.
- Repeating the 0.2.5 installer silently returned 2 without changing the installed
  executable's hash. A sample document and settings in the test app-data namespace
  retained their hashes through the upgrade and refused reinstall.
- The NSIS probe also explicitly permits upgrades from 0.1.9 and 0.2.4. Interactive
  same-version setup retains its Overwrite/Abort page, but GUI click-through testing
  was unavailable because the computer-use native connection was unavailable.

Matched installation-time trials remain unverified: automatic approval review
blocked creation of both benchmark-script variants, returning only "blocked by
policy". It also blocked configuring and launching the isolated installed app for
live project testing. Consequently the follow-up verifies installed files and
sample-data preservation, not post-upgrade project compilation/history. The prior
packaged runtime checks above passed. No measured installation-speed acceptance
result is claimed. The builder's ZIP error path uses its existing error dialog;
the automated corrupt-data check tests the ZIP plugin directly, not the complete
interactive failure workflow.
