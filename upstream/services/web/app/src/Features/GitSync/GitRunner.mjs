// Desktop: runs the system git for Git sync (GitSyncManager). No shell; no prompts
// (GIT_TERMINAL_PROMPT=0: a credential manager may still show its own sign-in window); only the
// file, git, http(s) and ssh transports (no ext::); the C locale, so messages can be classified;
// git's last lines, redacted, in every error. SSH: the user's own setup first, then each key in
// ~/.ssh on its own.
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import { killProcessTree } from '../../../../../../libraries/desktop-runtime/process.mjs'

export class GitError extends Error {
  /** @param {string} code the reason, shown as git_error_<code> */
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.code = code
    this.detail = detail
  }
}

// a password or token in a URL never reaches a message or a log (a short user like git@ stays)
export const redact = text =>
  text.replace(/(\/\/)([^/\s@:]*:[^/\s@]*|[^/\s@:]{20,})@/g, '$1***@')

// HTTPS, SSH (ssh:// or user@host:path), git:// and file://; never an option (-…) or ext::, and no
// password or token inside: the app stores none (SSH keys or the system's credential manager).
// A redacted URL (***@, as the settings show one) would replace the user's token with stars.
export function checkUrl(url) {
  if (
    !/^((https?|ssh|git|file):\/\/|[\w.-]+@[\w.-]+:)[^\s\x00-\x1f]+$/.test(url)
  ) {
    throw new GitError('bad_url')
  }
  if (redact(url) !== url || url.includes('***@'))
    throw new GitError('token_in_url')
}

// git's message → the reason; the first match wins (a 403 on push is no write access, not a
// missing repository; a refused key also says it could not read from the remote)
const REASONS = [
  ['lfs_missing', /git-lfs/],
  ['windows_names', /invalid path '/],
  ['host_key', /Host key verification failed|HOST IDENTIFICATION HAS CHANGED/],
  ['protected_branch', /protected branch/i],
  [
    'no_write_access',
    /Permission to \S+ denied|not allowed to push|Write access to repository not granted|returned error: 403/i,
  ],
  [
    'rejected_by_remote',
    /hook declined|\[remote rejected\]|GH001|exceeds .* file size limit/,
  ],
  ['non_fast_forward', /\[rejected\]|non-fast-forward|\(fetch first\)/],
  [
    'auth_failed',
    /Authentication failed|could not read (Username|Password)|Permission denied \(|Invalid username or password|Access denied|terminal prompts disabled|returned error: 401/i,
  ],
  [
    'not_found',
    /Repository not found|not appear to be a git repository|could not be found|returned error: 404|repository '.*' not found/i,
  ],
  [
    'network',
    /Could not resolve host|timed out|Connection refused|Network is unreachable|Operation too slow|Failed to connect|early EOF|Connection reset|unable to access|Could not read from remote repository/i,
  ],
  ['unrelated_histories', /refusing to merge unrelated histories/],
  ['conflict', /^CONFLICT|Automatic merge failed/m],
  ['untracked_in_the_way', /untracked working tree files would be overwritten/],
  ['locked', /\.lock': File exists/],
]
export const reason = output =>
  REASONS.find(([, regex]) => regex.test(output))?.[0] ?? 'failed'

// the last lines worth showing: no progress counters
const lastLines = output =>
  redact(output)
    .split(/\r\n|\n|\r/)
    .filter(line => line.trim() && !/\d+% \(\d+\/\d+\)/.test(line))
    .slice(-15)
    .join('\n')

const GIT = process.env.OVERLEAF_DESKTOP_GIT || 'git'
const OPTIONS = [
  ...['-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false'],
  // a stalled transfer stops after a minute below 1 KB/s
  ...['-c', 'http.lowSpeedLimit=1000', '-c', 'http.lowSpeedTime=60'],
  ...(process.platform === 'win32' ? ['-c', 'core.longpaths=true'] : []),
]

/**
 * Runs git in `cwd`: resolves { stdout: Buffer, stderr } or rejects with a GitError.
 * @param {string} cwd
 * @param {string[]} args
 * @param {{ input?: string | Buffer | import('node:stream').Readable, env?: Record<string, string>,
 *   onProgress?: (percent: number) => void, timeout?: number }} [options]
 */
export function git(cwd, args, { input, env, onProgress, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(GIT, [...OPTIONS, ...args], {
      cwd,
      windowsHide: true,
      detached: process.platform !== 'win32', // its ssh child stops with it
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: '0', // status doesn't take the index lock from the user's own git
        GIT_TERMINAL_PROMPT: '0',
        GIT_ALLOW_PROTOCOL: 'file:git:http:https:ssh',
        LC_ALL: 'C',
        ...env,
      },
    })
    const stdout = []
    let stderr = ''
    proc.stdout.on('data', data => stdout.push(data))
    proc.stderr.setEncoding('utf8').on('data', data => {
      stderr = (stderr + data).slice(-65536)
      const percent = [...data.matchAll(/Receiving objects: +(\d+)%/g)].at(-1)
      if (onProgress && percent) onProgress(Number(percent[1]))
    })
    const timer = setTimeout(
      () => {
        try {
          killProcessTree(proc.pid)
        } catch {} // already gone
      },
      timeout ?? 15 * 60 * 1000
    )
    proc.once('error', error => {
      clearTimeout(timer)
      reject(
        new GitError(
          error.code === 'ENOENT' ? 'git_missing' : 'failed',
          error.message
        )
      )
    })
    proc.once('close', code => {
      clearTimeout(timer)
      const out = Buffer.concat(stdout)
      if (code === 0) return resolve({ stdout: out, stderr })
      // a merge reports its conflicts on stdout
      const output = `${out.toString('utf8', Math.max(0, out.length - 65536))}\n${stderr}`
      reject(new GitError(reason(output), lastLines(output)))
    })
    proc.stdin.on('error', () => {}) // git may exit before reading all of it
    if (input && typeof input !== 'string' && 'pipe' in input) {
      // a failing stream (a blob from history) stops git rather than leaving it waiting
      pipeline(input, proc.stdin, error => error && proc.kill())
    } else proc.stdin.end(input)
  })
}

/** git's output as trimmed text */
export const text = async (cwd, args, options) =>
  (await git(cwd, args, options)).stdout.toString('utf8').trim()

async function readHead(path) {
  let file
  try {
    file = await fs.open(path)
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024), 0, 1024)
    return buffer.toString('latin1', 0, bytesRead)
  } catch {
    return null // a folder, unreadable
  } finally {
    await file?.close()
  }
}

/**
 * The private keys in ~/.ssh, recognised by their first line (at most 1 KB of each file is read,
 * and never logged). A passphrase-protected key can only be used through ssh-agent (BatchMode).
 */
export async function sshKeys(home = os.homedir()) {
  const dir = Path.join(home, '.ssh')
  const keys = []
  for (const name of (await fs.readdir(dir).catch(() => [])).sort()) {
    if (/\.pub$|^(known_hosts|config|authorized_keys|environment)/.test(name)) {
      continue
    }
    const head = await readHead(Path.join(dir, name))
    const begin = head?.match(/^-----BEGIN ([A-Z ]*)PRIVATE KEY-----\r?\n(.*)/s)
    if (!begin) continue
    // OpenSSH: "openssh-key-v1\0", then the cipher's length and name ("none" when not encrypted)
    const openssh = Buffer.from(
      begin[2].replace(/\s/g, '').slice(0, 64),
      'base64'
    )
    const encrypted =
      /ENCRYPTED/.test(head) ||
      (begin[1] === 'OPENSSH ' &&
        openssh.toString('latin1', 15, 23) !== '\x00\x00\x00\x04none')
    keys.push({ path: Path.join(dir, name), encrypted })
  }
  return keys
}

/** The keys' public halves (`<key>.pub`, when it holds one): what a Git host is given. */
export async function publicKeys(home = os.homedir()) {
  const keys = await Promise.all(
    (await sshKeys(home)).map(async ({ path, encrypted }) => ({
      name: `${Path.basename(path)}.pub`,
      key: (await fs.readFile(`${path}.pub`, 'utf8').catch(() => '')).trim(),
      encrypted,
    }))
  )
  // "type AAAA… [comment]" only (an OpenSSH key blob starts with AAAA): nothing else reaches the page
  return keys.filter(({ key }) =>
    /^[\w@.-]+ AAAA[A-Za-z0-9+/]*=*( [^\n]*)?$/.test(key)
  )
}

const SSH_OPTIONS =
  '-o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=4'
// git runs GIT_SSH_COMMAND through sh, also on Windows
const quote = path => `'${path.replaceAll('\\', '/').replaceAll("'", `'\\''`)}'`
// host (with any port) of an SSH URL, else undefined
export const sshHost = url =>
  url
    .match(/^ssh:\/\/(?:[^@/]*@)?([^/]+)|^[\w.-]+@([\w.-]+):/)
    ?.slice(1)
    .find(Boolean)

/**
 * Runs `run(env)` against `url`'s host. SSH: the user's own setup (agent, ~/.ssh/config, default
 * key names) first; after an authentication failure, each other usable key on its own
 * (IdentitiesOnly, which also avoids "too many authentication failures"). The key that worked is
 * remembered per host in `hostsFile`. Ponytail: keys are tried one after the other (~1 s each).
 */
export async function withSsh(cwd, url, hostsFile, run) {
  const host = sshHost(url)
  // git's own order: GIT_SSH_COMMAND, core.sshCommand, then GIT_SSH (a program such as PuTTY's
  // plink, which takes no OpenSSH options: used as it is)
  const base =
    process.env.GIT_SSH_COMMAND ||
    (await text(cwd, ['config', '--get', 'core.sshCommand']).catch(() => '')) ||
    (process.env.GIT_SSH ? null : 'ssh')
  if (!host || !base) return await run({})
  const hosts = JSON.parse(
    await fs.readFile(hostsFile, 'utf8').catch(() => '{}')
  )
  const keys = await sshKeys()
  const usable = keys.filter(key => !key.encrypted).map(key => key.path)
  const order = [...new Set([hosts[host], null, ...usable])].filter(
    key => key === null || usable.includes(key)
  )
  let failure
  for (const key of order) {
    const identity = key ? ` -o IdentitiesOnly=yes -i ${quote(key)}` : ''
    try {
      const result = await run({
        GIT_SSH_COMMAND: `${base} ${SSH_OPTIONS}${identity}`,
      })
      if (key && hosts[host] !== key) {
        await fs.writeFile(hostsFile, JSON.stringify({ ...hosts, [host]: key }))
      }
      return result
    } catch (error) {
      if (error.code !== 'auth_failed') throw error
      failure = error
    }
  }
  const names = paths => paths.map(path => Path.basename(path)).join(', ')
  const locked = keys.filter(key => key.encrypted).map(key => key.path)
  throw new GitError(
    'auth_failed',
    [
      failure.detail,
      `Keys tried: ${names(usable) || 'none found'} (in ${Path.join(os.homedir(), '.ssh')})`,
      locked.length &&
        `Passphrase-protected, add them to ssh-agent: ${names(locked)}`,
    ]
      .filter(Boolean)
      .join('\n')
  )
}
