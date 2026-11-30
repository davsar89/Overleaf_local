#!/usr/bin/env bash
# Builds dist/local-overleaf-desktop_<version>_amd64.deb in an Ubuntu 20.04 container, the
# oldest Ubuntu it supports: what is compiled there (Redis, Nginx, native Yarn packages)
# then runs on 20.04 and newer. Needs Docker (on Windows, Docker Desktop runs it in WSL 2).
# The container is kept with its downloads, TeX Live and Yarn install, so a rebuild repeats
# only what changed; --clean starts from an empty one. On Ubuntu itself, the same steps are
# scripts/prepare-runtime.sh, npm run build:frontend and npm run dist:linux.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would turn /build into C:/Program Files/Git/build
name=overleaf-desktop-deb-2004 # named by its Ubuntu: a container from 22.04 builds would link a newer glibc
if [ "${1:-}" = --clean ]; then docker rm -f $name >/dev/null 2>&1 || true; fi
# Stopped after the build, which empties /tmp and ends whatever an interrupted build left running.
trap 'docker stop -t 1 $name >/dev/null 2>&1' EXIT
if ! docker container inspect $name >/dev/null 2>&1; then
  # 12 GB, file cache included: a build otherwise fills the WSL 2 VM with cache. /tmp is in that
  # memory (the app is packed there, below). dpkg needn't sync each file. Two CPUs: a container's
  # share is otherwise that of the user's whole session.
  # Docker with less memory (a capped WSL 2 VM) keeps /tmp on the container's disk instead.
  tmpfs=(); [ "$(docker info --format '{{.MemTotal}}')" -lt 14000000000 ] || tmpfs=(--tmpfs /tmp:exec)
  docker run -d --name $name --memory 12g --memory-swap 12g --cpus 2 "${tmpfs[@]}" ubuntu:20.04 sleep infinity >/dev/null
  # g++-10: Node 24's headers need C++20, which 20.04's g++ 9 doesn't take. libssl1.1 ships beside
  # mongod (prepare-runtime.sh).
  docker exec $name bash -c 'echo force-unsafe-io >/etc/dpkg/dpkg.cfg.d/unsafe-io && apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends ca-certificates curl xz-utils perl gpg build-essential g++-10 python3 git libpcre2-dev zlib1g-dev libssl1.1 libfontconfig1 ghostscript zstd pv >/dev/null'
fi
docker start $name >/dev/null
# zstd compresses the .deb (package.json deb.compression): xz took 16 of the build's 22 minutes.
# pv paces the copy out, below. A container from an older build gets them here.
docker exec $name bash -c 'command -v zstd >/dev/null && command -v pv >/dev/null || { apt-get update -qq && apt-get install -y -qq zstd pv >/dev/null; }'
# The steps in the container read at idle disk priority, so the desktop's reads and saves go first:
# a build reading TeX Live held them up for seconds.
# The checkout's files (tracked or new, not ignored) and .git, for the source bundle staging ships;
# its index is rebuilt there (this Git may write a newer format than 20.04's reads)
{ git ls-files -z -co --exclude-standard; find .git -type f ! -name index ! -name '*.lock' -print0; } |
  tar --null --ignore-failed-read -T - -cf - | docker exec -i $name ionice -c 3 bash -c 'mkdir -p /build && rm -rf /build/.git && tar --no-same-owner -xf - -C /build && git -C /build reset -q'
# The offline Yarn cache (a fresh clone has only the six packages kept in Git: Yarn downloads the
# others yarn.lock pins). An archive's name holds its checksum: only those not there yet are sent,
# not 1.5 GB each build.
if [ -d upstream/.yarn/cache ]; then
  comm -23 <(ls upstream/.yarn/cache | sort) <(docker exec $name ls /build/upstream/.yarn/cache 2>/dev/null | sort) |
    tar -C upstream/.yarn/cache -T - -cf - | docker exec -i $name bash -c 'mkdir -p /build/upstream/.yarn/cache && tar --no-same-owner -xf - -C /build/upstream/.yarn/cache'
fi
docker exec -w /build -e CC=gcc-10 -e CXX=g++-10 $name ionice -c 3 bash scripts/prepare-runtime.sh
# The app is staged and packed in memory, in /tmp (staged/ points there): the 3 GB app, fpm's copy
# of it and the 1.5 GB .deb, about 9 GB at the peak. USE_HARD_LINKS (package.json) spares a third
# copy. Written to the disk, they stalled the desktop's own saves for seconds; and out of /tmp the
# .deb goes at 20 MB/s, which the disk takes in its stride.
docker exec -w /build -e CC=gcc-10 -e CXX=g++-10 $name ionice -c 3 bash -c 'export PATH=/build/runtime/node/node-v24.20.0-linux-x64/bin:$PATH && npm run build:frontend && rm -rf dist staged /tmp/dist /tmp/staged && mkdir /tmp/staged && ln -s /tmp/staged staged && npm run dist:linux -- -c.directories.output=/tmp/dist'
deb=$(docker exec $name bash -c 'ls /tmp/dist/*.deb')
mkdir -p dist && docker exec $name pv -q -L 20m "$deb" > "dist/$(basename "$deb")"
echo "Built dist/$(basename "$deb")"
