Read `..\AGENTS.md` first: its workspace and folder rules apply to this repo.

- Whenever code is updated and a new installer (`.deb` or Windows `.exe`) is built, always increment the version number in `package.json`, `package-lock.json`, and `README.md` first.
- **Never build the Windows installer on Linux.** This holds on every machine, including the
  Ubuntu workstation: there, build and release only the `.deb`, and leave the `.exe` to a
  Windows PC. `scripts/build-windows-from-release.mjs` (Wine plus the runtime and native addons of an older
  Windows release, now disabled) produces a broken installer: the Windows `.exe` of release 0.2.15, built that
  way, was broken (reported by the user, 2026-12-04) and the release was withdrawn. Build the
  `.exe` on Windows only, with `npm run dist` (`scripts/build-windows.mjs`), and install and run
  it on Windows before publishing it.
