#!/usr/bin/env bash
# Git sync's SSH layer (GitRunner.withSsh) against a real sshd in a clean Ubuntu container. The
# user has seven files in ~/.ssh: the default id_ed25519 and id_rsa (not authorised), three more
# keys of which only work_key is authorised, a passphrase-protected key and a token file. Checked:
# the authorised key is found on its own and remembered (the next connection uses it first), the
# host key is accepted on first use and a changed one refused, a refused login lists the keys
# tried (never the token file) and names the passphrase-protected one, and a read-only account
# (GitLab's refusal) is "no write access". Syncing itself is the same over any transport:
# scripts/check-git.mjs covers it over file://.
#   bash scripts/check-git-ssh.sh [ubuntu:24.04]
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite the container paths below
src="$(pwd -W 2>/dev/null || pwd)" # Docker Desktop wants C:/... for a mount
name=overleaf-desktop-git-ssh-check
docker rm -f "$name" >/dev/null 2>&1 || true
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$name" -v "$src:/src:ro" "${1:-ubuntu:24.04}" sleep infinity >/dev/null
docker exec -i "$name" bash -s <<'EOF'
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq git openssh-server nodejs >/tmp/apt.log 2>&1 || { tail -20 /tmp/apt.log; exit 1; }
git config --system --add safe.directory '*' # the server's accounts read a repository owned by git

# the client: alice and her ~/.ssh
useradd -m alice
su alice -c 'bash -s' <<'KEYS'
set -e
mkdir -m 700 ~/.ssh && cd ~/.ssh
for key in id_ed25519 other_a other_b work_key; do ssh-keygen -q -t ed25519 -N '' -f $key; done
ssh-keygen -q -t rsa -b 2048 -N '' -f id_rsa
ssh-keygen -q -t ed25519 -N 'secret' -f locked_key
echo 'glpat-abcdefghijklmnopqrstuvwx' > gitlab_token
KEYS

# the server: git may push; reader may only fetch (a forced command refusing pushes as GitLab does)
mkdir -p /run/sshd && ssh-keygen -A >/dev/null
for user in git reader; do useradd -m -p '*' $user; install -d -m 700 -o $user /home/$user/.ssh; done
cp /home/alice/.ssh/work_key.pub /home/git/.ssh/authorized_keys
cat > /usr/local/bin/read-only <<'SH'
#!/bin/sh
case "$SSH_ORIGINAL_COMMAND" in
  git-upload-pack*) exec git-shell -c "$SSH_ORIGINAL_COMMAND" ;;
  *) echo 'GitLab: You are not allowed to push code to this project.' >&2; exit 1 ;;
esac
SH
chmod 755 /usr/local/bin/read-only
echo "command=\"/usr/local/bin/read-only\",no-pty $(cat /home/alice/.ssh/work_key.pub)" > /home/reader/.ssh/authorized_keys
chown git /home/git/.ssh/authorized_keys; chown reader /home/reader/.ssh/authorized_keys
git init -q --bare -b main /srv/paper.git
git -C /tmp init -q -b main start && echo 'first' > /tmp/start/main.tex
git -C /tmp/start add -A && git -C /tmp/start -c user.name=S -c user.email=s@example.org commit -qm Start
git -C /tmp/start push -q /srv/paper.git main && chown -R git /srv/paper.git
/usr/sbin/sshd

su alice -c 'cd /tmp && node --input-type=module' <<'JS'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { git, text, withSsh } from '/src/upstream/services/web/app/src/Features/GitSync/GitRunner.mjs'

const hosts = '/tmp/ssh-hosts.json', ssh = '/home/alice/.ssh'
const url = 'git@localhost:/srv/paper.git', reader = 'ssh://reader@localhost/srv/paper.git'
let tries
const counted = run => env => { tries++; return run(env) }
const attempt = (cwd, remote, args) => { tries = 0; return withSsh(cwd, remote, hosts, counted(env => git(cwd, args, { env }))) }

await attempt('/tmp', url, ['clone', '-q', '--', url, '/tmp/paper'])
assert.equal(tries, 6) // plain ssh, id_ed25519, id_rsa, other_a, other_b, then work_key
assert.equal(JSON.parse(fs.readFileSync(hosts, 'utf8')).localhost, `${ssh}/work_key`)
assert.equal(spawnSync('ssh-keygen', ['-F', 'localhost', '-f', `${ssh}/known_hosts`]).status, 0)
console.log('PASS the clone finds the one authorised key among six, remembers it, and accepts the host key on first use')

fs.writeFileSync('/tmp/paper/main.tex', 'edited\n')
await git('/tmp/paper', ['-c', 'user.name=A', '-c', 'user.email=a@example.org', 'commit', '-qam', 'Edit'])
await attempt('/tmp/paper', url, ['push', '-q', '--', url, 'HEAD:refs/heads/main'])
assert.equal(tries, 1)
const remote = await withSsh('/tmp', url, hosts, env => text('/tmp', ['ls-remote', '--', url, 'main'], { env }))
assert.equal(remote.split('\t')[0], await text('/tmp/paper', ['rev-parse', 'HEAD']))
console.log('PASS the push uses the remembered key first, and the commit is on the server')

const refused = await attempt('/tmp', 'stranger@localhost:/srv/paper.git', ['ls-remote', '--', 'stranger@localhost:/srv/paper.git']).catch(error => error)
assert.equal(refused.code, 'auth_failed', refused.message)
assert.match(refused.detail, /Keys tried: id_ed25519, id_rsa, other_a, other_b, work_key/)
assert.match(refused.detail, /Passphrase-protected, add them to ssh-agent: locked_key/)
assert.doesNotMatch(refused.detail, /token/)
console.log('PASS a refused login lists the keys tried and the passphrase-protected one, not the token file')

await attempt('/tmp/paper', reader, ['ls-remote', '--', reader])
const readOnly = await attempt('/tmp/paper', reader, ['push', '--', reader, 'HEAD:refs/heads/other']).catch(error => error)
assert.equal(readOnly.code, 'no_write_access', readOnly.message)
assert.match(readOnly.detail, /not allowed to push/)
console.log('PASS a read-only account can fetch, and its push is "no write access" with the server\'s words')

const other = fs.readFileSync(`${ssh}/other_a.pub`, 'utf8').split(' ').slice(0, 2).join(' ')
fs.writeFileSync(`${ssh}/known_hosts`, `localhost ${other}\n`)
const changed = await attempt('/tmp', url, ['ls-remote', '--', url]).catch(error => error)
assert.equal(changed.code, 'host_key', changed.message)
assert.equal(tries, 1) // not retried with other keys
console.log('PASS a changed host key is refused at once')
JS
echo 'All Git SSH checks passed'
EOF
