#!/usr/bin/env bash
# Installs the .deb with apt in clean Ubuntu containers (20.04, 22.04 and 24.04 by default) and
# checks the installed app as a normal user: the services start from /opt, the HTTP check
# passes (compile, SyncTeX, history, latexindent, template switch), a project's folder and the
# editor follow each other, Git sync works with the system git, and every TeX check passes from
# the install path with its spaces. Then, over
# the installed copy: the same
# version is refused unless confirmed, an update installs and keeps the projects, a
# downgrade is refused, and nothing is replaced while the app runs. Last, the Electron
# window opens the editor (Xvfb; screenshot in dist/). Run scripts/build-deb.sh first.
#   bash scripts/check-deb.sh [ubuntu:20.04 ubuntu:22.04 ubuntu:24.04 ...]
# Set OVERLEAF_BASELINE_DEB to additionally test upgrading a real older installer.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite the /opt paths below
mounts=(-v "$(pwd -W 2>/dev/null || pwd)/dist:/dist:ro") # Docker Desktop wants C:/... for a mount
[ -z "${OVERLEAF_BASELINE_DEB:-}" ] || mounts+=(-v "$(cd "$(dirname "$OVERLEAF_BASELINE_DEB")" && (pwd -W 2>/dev/null || pwd))/$(basename "$OVERLEAF_BASELINE_DEB"):/tmp/baseline.deb:ro")
deb=$(basename "$(ls -v dist/local-overleaf-desktop_*_amd64.deb | tail -1)")
# Docker with less memory (a capped WSL 2 VM) keeps those folders on the container's disk instead.
tmpfs=(); [ "$(docker info --format '{{.MemTotal}}')" -lt 14000000000 ] || tmpfs=(--tmpfs /opt:exec,suid --tmpfs /tmp:exec --tmpfs /home:exec)
images=("$@"); [ ${#images[@]} -gt 0 ] || images=(ubuntu:20.04 ubuntu:22.04 ubuntu:24.04)
for image in "${images[@]}"; do
  name=overleaf-desktop-deb-check-${image//[:.]/-}
  docker rm -f "$name" >/dev/null 2>&1 || true
  # seccomp=unconfined lets Chromium's sandbox create its namespaces, as on a desktop. The app's
  # installs, the repacked update and the test user's files stay in memory (at most 12 GB; 10.8 GB
  # at the peak): four 3 GB installs and a repack per image, written to the disk, stalled the
  # desktop's own writes for seconds. Nor need dpkg sync each file in a throwaway system (those
  # syncs once kept a new terminal from opening for 20 s). Two CPUs: a container's share is
  # otherwise that of the user's whole session. The check reads at idle disk priority.
  docker run -d --name "$name" --memory 12g --memory-swap 12g --cpus 2 "${tmpfs[@]}" --security-opt seccomp=unconfined "${mounts[@]}" "$image" sleep infinity >/dev/null
  docker exec "$name" sh -c 'echo force-unsafe-io >/etc/dpkg/dpkg.cfg.d/unsafe-io'
  echo "== $image: $deb"
  docker exec -i -e deb="/dist/$deb" "$name" ionice -c 3 bash -s <<'EOF'
set -euo pipefail
server='/opt/Local Overleaf Desktop/resources/server'
node="$server/runtime/node/node-v24.20.0-linux-x64/bin/node"
export DEBIAN_FRONTEND=noninteractive
install_deb="$deb"
[ ! -f /tmp/baseline.deb ] || install_deb=/tmp/baseline.deb
apt-get update -qq && apt-get install -y -qq "$install_deb" xvfb xauth imagemagick >/tmp/apt.log 2>&1 || { tail -20 /tmp/apt.log; exit 1; }
echo "installed $(dpkg-query -W -f='${Version}, ${Installed-Size} KiB' local-overleaf-desktop)"
useradd -m tester
user(){ runuser -u tester -- env HOME=/home/tester "$@"; }
start(){ user "$node" "$server/scripts/start.mjs" >/tmp/server.log 2>&1 & for i in $(seq 300); do grep -q '^READY' /tmp/server.log && break; sleep 1; done; grep '^\[timing\] workspace' /tmp/server.log || { tail -30 /tmp/server.log; exit 1; }; }
# The checks run as the app's user, who reads and writes the folders they open (in that user's
# private temp folders). check.mjs saves receipts next to the scripts, inside /opt.
mkdir -p "$server/.dev-profile/verification" && chown -R tester "$server/.dev-profile"
if [ -f /tmp/baseline.deb ]; then
  start
  old_result=$(user "$node" "$server/scripts/check.mjs" | tail -1)
  old_project=$(echo "$old_result" | sed 's/.*"projectId":"\([0-9a-f]*\)".*/\1/')
  [ -n "$old_project" ]
  old_root=$("$node" -e "fetch('http://localhost:8784/project/$old_project/journal-template').then(r=>r.json()).then(s=>console.log(s.rootDocPath))")
  user "$node" "$server/scripts/stop.mjs" | tail -1
  apt-get install -y -qq "$deb" >/tmp/upgrade.log 2>&1 || { tail -20 /tmp/upgrade.log; exit 1; }
  start
  new_root=$("$node" -e "fetch('http://localhost:8784/project/$old_project/journal-template').then(r=>r.json()).then(s=>console.log(s.rootDocPath))")
  [ "$old_root" = "$new_root" ]
  echo "real upgrade: project and main document preserved ($new_root)"
  user "$node" "$server/scripts/stop.mjs" | tail -1
fi
start
result=$(user "$node" "$server/scripts/check.mjs" | tail -1); echo "$result"
project=$(echo "$result" | sed 's/.*"projectId":"\([0-9a-f]*\)".*/\1/')
user "$node" "$server/scripts/check-main-document.mjs"
user "$node" "$server/scripts/check-folder.mjs" | sed 's/^/  /'
user "$node" "$server/scripts/check-git.mjs" | sed 's/^/  /'
user "$node" "$server/scripts/stop.mjs" | tail -1
# As root: the TeX check writes its documents next to the scripts, inside /opt.
"$node" "$server/scripts/check-tex.mjs" | sed 's/^/  /'

# The same version again, with no one to ask: refused, and the app is left as it was. Each check
# below is a command of its own: set -e ignores a failure inside an && list.
if dpkg -i "$deb" >/tmp/same.log 2>&1; then echo 'same version was overwritten without consent'; exit 1; fi
grep -q 'stays installed' /tmp/same.log; [ "$(dpkg-query -W -f='${Status}' local-overleaf-desktop)" = 'install ok installed' ]; [ -x /usr/bin/local-overleaf-desktop ]
echo 'same version: refused without consent'
echo 'local-overleaf-desktop local-overleaf-desktop/overwrite boolean true' | debconf-set-selections
dpkg -i "$deb" >/dev/null; echo 'same version: overwritten once confirmed'
# An update: this package with a higher version installs without being asked to confirm. dpkg-deb
# keeps the packed data beside the package it writes: uncompressed, the two and the unpacked tree
# beside the installed app filled the 12 GB.
dpkg-deb -R "$deb" /tmp/next; sed -i 's/^Version: .*/&.1/' /tmp/next/DEBIAN/control
dpkg-deb -Zzstd -z1 -b /tmp/next /tmp/next.deb >/dev/null; rm -rf /tmp/next
dpkg -i /tmp/next.deb >/dev/null; rm /tmp/next.deb; echo "updated to $(dpkg-query -W -f='${Version}' local-overleaf-desktop)"
start
user "$node" -e "fetch('http://localhost:8784/project/$project').then(r=>{console.log('project from before the update: HTTP '+r.status);process.exit(r.status===200?0:1)})"
if dpkg -i "$deb" >/tmp/running.log 2>&1; then echo 'replaced while running'; exit 1; fi
grep -q 'is running' /tmp/running.log; echo 'while the app runs: refused'
user "$node" "$server/scripts/stop.mjs" | tail -1
if dpkg -i "$deb" >/tmp/downgrade.log 2>&1; then echo 'downgraded without consent'; exit 1; fi
grep -q 'stays installed' /tmp/downgrade.log; echo 'downgrade: refused without consent'

# The window, as a desktop user starts it.
cd /home/tester
user xvfb-run -a -s '-screen 0 1450x980x24' local-overleaf-desktop >/tmp/electron.log 2>&1 &
log=/home/tester/.local/share/LocalOverleafDesktop/logs/desktop.log
for i in $(seq 300); do grep -q 'Loaded http://localhost:8784/project' "$log" 2>/dev/null && break; sleep 1; done
sleep 5; grep 'Loaded http' "$log" | tail -1 || { tail -20 /tmp/electron.log; exit 1; }
DISPLAY=$(ls /tmp/.X11-unix | sed 's/^X/:/' | head -1) XAUTHORITY=$(ls /tmp/xvfb-run.*/Xauthority | head -1) import -window root /window.png # outside the in-memory folders, which docker cp doesn't see
EOF
  docker cp "$name:/window.png" "dist/deb-window-${image//[:.]/-}.png"
  docker rm -f "$name" >/dev/null
  echo "== $image: passed (dist/deb-window-${image//[:.]/-}.png)"
done
