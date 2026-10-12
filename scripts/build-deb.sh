#!/usr/bin/env bash
# Builds dist/local-overleaf-desktop_<version>_amd64.deb in an Ubuntu 22.04 container, the
# oldest Ubuntu it supports: what is compiled there (Redis, Nginx, native Yarn packages)
# then runs on 22.04 and newer. Needs Docker (on Windows, Docker Desktop runs it in WSL 2).
# The container is kept with its downloads, TeX Live and Yarn install, so a rebuild repeats
# only what changed; --clean starts from an empty one. On Ubuntu itself, the same steps are
# scripts/prepare-runtime.sh, npm run build:frontend and npm run dist:linux.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would turn /build into C:/Program Files/Git/build
name=overleaf-desktop-deb
if [ "${1:-}" = --clean ]; then docker rm -f $name >/dev/null 2>&1 || true; fi
if ! docker container inspect $name >/dev/null 2>&1; then
  # 12 GB, file cache included: a build otherwise fills the WSL 2 VM with cache.
  docker run -d --name $name --memory 12g --memory-swap 12g ubuntu:22.04 sleep infinity >/dev/null
  docker exec $name bash -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends ca-certificates curl xz-utils perl gpg build-essential python3 git libpcre2-dev zlib1g-dev libfontconfig1 ghostscript zstd >/dev/null'
fi
docker start $name >/dev/null
# zstd compresses the .deb (package.json deb.compression): xz took 16 of the build's 22 minutes.
docker exec $name bash -c 'command -v zstd >/dev/null || { apt-get update -qq && apt-get install -y -qq zstd >/dev/null; }'
# The checkout's files (tracked or new, not ignored) and the offline Yarn cache (a fresh clone has
# only the six packages kept in Git: Yarn downloads the others yarn.lock pins)
# and .git, for the source bundle staging ships; its index is rebuilt there (this Git may write a
# newer format than 22.04's reads)
{ git ls-files -z -co --exclude-standard; find .git -type f ! -name index ! -name '*.lock' -print0; [ ! -d upstream/.yarn/cache ] || find upstream/.yarn/cache -type f -print0; } |
  tar --null --ignore-failed-read -T - -cf - | docker exec -i $name bash -c 'mkdir -p /build && rm -rf /build/.git && tar --no-same-owner -xf - -C /build && git -C /build reset -q'
docker exec -w /build $name bash scripts/prepare-runtime.sh
docker exec -w /build $name bash -c 'export PATH=/build/runtime/node/node-v24.20.0-linux-x64/bin:$PATH && npm run build:frontend && rm -rf dist && npm run dist:linux'
deb=$(docker exec $name bash -c 'ls /build/dist/*.deb')
mkdir -p dist && docker cp "$name:$deb" dist/
echo "Built dist/$(basename "$deb")"
