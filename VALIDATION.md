# Validation record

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
