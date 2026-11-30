#!/usr/bin/env bash
# Linux counterpart of prepare-runtime.ps1: fills runtime/ with Node, MongoDB, Redis,
# Nginx and TeX Live, installs the Yarn and desktop dependencies, and checks TeX.
# Redis, Nginx and native Yarn packages are compiled here and need this glibc or newer,
# so build a .deb on the oldest Ubuntu it should run on (scripts/build-deb.sh uses 20.04).
# Needs: curl ca-certificates xz-utils perl gpg build-essential python3 git libpcre2-dev zlib1g-dev
# libssl1.1 (20.04's, copied beside mongod), a C++20 compiler for Node 24's native packages (on 20.04
# g++-10, given as CC/CXX),
# libfontconfig1 (XeTeX links it) ghostscript (EPS figures, for the TeX check), and zstd for
# npm run dist:linux
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
mkdir -p downloads runtime

fetch() { # name url sha256
  [ -f "downloads/$1" ] || { curl -fL --retry 3 -o "downloads/$1.part" "$2" && mv "downloads/$1.part" "downloads/$1"; }
  echo "$3  downloads/$1" | sha256sum -c --quiet
}
fetch node-linux.tar.xz https://nodejs.org/dist/v24.20.0/node-v24.20.0-linux-x64.tar.xz 2f2c0da162318f0de47665410c7c8c2ed3d36c8f3105de4bbc61176c70a7cbf2
fetch mongo-linux.tgz https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2004-8.0.32.tgz db3533f4fdeeb9f590b2b4e8219007bc3d5ae65b5b5c843aecca3f730cf0eb41
fetch redis.tar.gz https://download.redis.io/releases/redis-7.4.11.tar.gz 3c266ece0abd54ed3b1c912c6eb86b7508cf382cb690ee6649d3843f018f6357
fetch nginx.tar.gz https://nginx.org/download/nginx-1.31.6.tar.gz 974ed5298a5e398e008704ed5db284e655fc270c596493dbccada452448fc9f1
fetch yarn.tgz https://registry.npmjs.org/@yarnpkg/cli-dist/-/cli-dist-4.18.0.tgz 606e7e2dfc8bcc24e1b3a70a1043288a271ad2cc71cf42248fadc25f5938a497

[ -d runtime/node/node-v24.20.0-linux-x64 ] || { mkdir -p runtime/node && tar -xJf downloads/node-linux.tar.xz -C runtime/node; }
[ -d runtime/mongo/mongodb-linux-x86_64-ubuntu2004-8.0.32 ] || { mkdir -p runtime/mongo && tar -xzf downloads/mongo-linux.tgz -C runtime/mongo; }
# MongoDB's 20.04 build links OpenSSL 1.1, which 22.04 and newer don't carry: 20.04's copy goes in
# its lib folder, which start.mjs gives mongod as LD_LIBRARY_PATH (Mongo uses no TLS here).
if [ ! -f runtime/mongo/mongodb-linux-x86_64-ubuntu2004-8.0.32/lib/libssl.so.1.1 ]; then
  mkdir -p runtime/mongo/mongodb-linux-x86_64-ubuntu2004-8.0.32/lib
  cp -L /usr/lib/x86_64-linux-gnu/libssl.so.1.1 /usr/lib/x86_64-linux-gnu/libcrypto.so.1.1 runtime/mongo/mongodb-linux-x86_64-ubuntu2004-8.0.32/lib/
fi
[ -f runtime/yarn/package/bin/yarn.js ] || { mkdir -p runtime/yarn && tar -xzf downloads/yarn.tgz -C runtime/yarn; }
if [ ! -x runtime/redis/redis-7.4.11/redis-server ]; then
  build=$(mktemp -d) && tar -xzf downloads/redis.tar.gz -C "$build"
  make -C "$build/redis-7.4.11" -j"$(nproc)" BUILD_TLS=no >"$build/make.log"
  mkdir -p runtime/redis/redis-7.4.11 && cp "$build"/redis-7.4.11/src/redis-{server,cli} runtime/redis/redis-7.4.11/
  rm -rf "$build"
fi
if [ ! -x runtime/nginx/nginx-1.31.6/nginx ]; then
  build=$(mktemp -d) && tar -xzf downloads/nginx.tar.gz -C "$build"
  # Relative paths resolve against -p (the profile's nginx folder), as in the Windows build.
  (cd "$build/nginx-1.31.6" && ./configure --conf-path=nginx.conf --pid-path=nginx.pid --error-log-path=logs/error.log --http-log-path=logs/access.log \
    --http-client-body-temp-path=temp/client_body_temp --http-proxy-temp-path=temp/proxy_temp --http-fastcgi-temp-path=temp/fastcgi_temp \
    --http-uwsgi-temp-path=temp/uwsgi_temp --http-scgi-temp-path=temp/scgi_temp --without-http_gzip_module >"$build/configure.log" && make -j"$(nproc)" >"$build/make.log")
  mkdir -p runtime/nginx/nginx-1.31.6/conf && cp "$build/nginx-1.31.6/objs/nginx" runtime/nginx/nginx-1.31.6/ && cp "$build/nginx-1.31.6/conf/mime.types" runtime/nginx/nginx-1.31.6/conf/
  rm -rf "$build"
fi

export PATH="$root/runtime/node/node-v24.20.0-linux-x64/bin:$PATH"
node scripts/patch-upstream.mjs
(cd upstream && CYPRESS_INSTALL_BINARY=0 node ../runtime/yarn/package/bin/yarn.js install)
npm ci

if [ ! -x runtime/tex/bin/x86_64-linux/pdflatex ]; then
  # The current TeX Live; install-tl checks each package against the signed package database.
  build=$(mktemp -d) && curl -fL --retry 3 https://mirror.ctan.org/systems/texlive/tlnet/install-tl-unx.tar.gz | tar -xz -C "$build" --strip-components=1
  # Every tree inside TEXDIR: install-tl defaults the others to /usr/local/texlive.
  tex="$root/runtime/tex"
  { cat config/texlive.profile; printf '%s\n' "TEXDIR $tex" "TEXMFLOCAL $tex/texmf-local" "TEXMFSYSVAR $tex/texmf-var" "TEXMFSYSCONFIG $tex/texmf-config" \
    "TEXMFVAR $tex/texmf-var" "TEXMFCONFIG $tex/texmf-config" "TEXMFHOME $tex/texmf-local"; } >"$build/texlive.profile"
  perl "$build/install-tl" -profile "$build/texlive.profile"
  rm -rf "$build"
  # yb-book (collection-publishers) depends on all of collection-fontsextra: 2 GB of fonts
  # the profile leaves out. Drop both; what other packages need stays.
  "$tex/bin/x86_64-linux/tlmgr" remove --force yb-book
  "$tex/bin/x86_64-linux/tlmgr" remove collection-fontsextra
  # The packages MiKTeX installs on Windows, by their TeX Live names.
  tr -d '\r' < config/tex-packages.txt | grep -v '^\s*\(#\|$\)' | sed 's/^biber-windows-x64$/biber/;s/^latex-tools$/tools/' | xargs "$tex/bin/x86_64-linux/tlmgr" install
fi
node scripts/check-tex.mjs
