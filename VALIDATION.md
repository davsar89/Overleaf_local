# Validation record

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

Run `OVERLEAF_CHECK_URL=<test server> node scripts/check-main-document.mjs [folder]`
for the new API regression checks. This creates test projects, so use a test profile.
The optional folder is read and imported; its files are not modified or committed.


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
