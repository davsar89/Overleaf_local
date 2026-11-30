// Desktop: Git sync works in the project's own folder (FolderLink). It is on when that folder is
// inside a Git repository and the user hasn't stopped it (`syncOff`). Sync commits the project's
// changes (only its files, `mirrored`: other files of the repository are never staged), merges
// the remote's branch in the folder, and pushes; FolderLink brings the merged files into the
// project. Nothing is force-pushed, reset or deleted; a conflict is aborted unless the user
// chose a side.
import fs from 'node:fs/promises'
import Path from 'node:path'
import Settings from '@overleaf/settings'
import {
  git,
  text,
  GitError,
  checkUrl,
  withSsh,
  redact,
  sshKeys,
  sshHost,
} from './GitRunner.mjs'
import FolderLinkManager from '../FolderLink/FolderLinkManager.mjs'
import UserGetter from '../User/UserGetter.mjs'

const MAX_FILE = 100 * 1024 * 1024 // a changed file (GitHub's limit)
const hostsFile = () => Path.join(Settings.path.gitSyncDir, 'ssh-hosts.json')
// paths in groups whose characters (with a separator each) stay within `limit`
function batches(paths, limit) {
  const groups = []
  let group = []
  let size = 0
  for (const path of paths) {
    if (group.length && size + path.length + 1 > limit) {
      groups.push(group)
      group = []
      size = 0
    }
    group.push(path)
    size += path.length + 1
  }
  if (group.length) groups.push(group)
  return groups
}
// HEAD's commit, null before the first commit
const headOf = repo =>
  text(repo, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => null)

// a folder's repository: top, prefix (the folder inside it), branch ('' when detached), HEAD,
// whether a merge, rebase … is in progress
async function folderState(folder) {
  const [top, prefix, gitDir] = (
    await text(folder, [
      'rev-parse',
      '--show-toplevel',
      '--show-prefix',
      '--absolute-git-dir',
    ])
  ).split('\n')
  // a folder its repository ignores (a build or profile folder) isn't part of it
  if (
    prefix &&
    (await git(folder, ['check-ignore', '-q', '--', '.']).then(
      () => true,
      () => false
    ))
  )
    throw new GitError('not_linked')
  const busy = await Promise.all(
    [
      'MERGE_HEAD',
      'rebase-merge',
      'rebase-apply',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
    ].map(name => fs.access(Path.join(gitDir, name)).then(Boolean, () => false))
  )
  return {
    top: Path.resolve(top),
    prefix, // '' at the top
    branch: await text(folder, ['symbolic-ref', '--short', '-q', 'HEAD']).catch(
      () => ''
    ),
    head: await headOf(folder),
    busy: busy.some(Boolean),
  }
}

// The project's repository, ready for a Sync: on a branch, nothing in progress.
async function repository(projectId) {
  const link = await FolderLinkManager.getLink(projectId)
  if (!link || link.syncOff) throw new GitError('not_linked')
  if (!(await fs.stat(link.folder).catch(() => null)))
    throw new GitError('folder_missing', link.folder)
  const state = await folderState(link.folder).catch(error => {
    throw error.code === 'git_missing' ? error : new GitError('not_linked')
  })
  return { ...state, folder: link.folder }
}

async function remotes(repo) {
  return (await text(repo, ['remote', '-v']))
    .split('\n')
    .filter(line => line.endsWith('(fetch)'))
    .map(line => {
      const [name, url] = line.split(/\s+/)
      return { name, url: redact(url) }
    })
}

// the branches one can switch to: local ones, and remote ones without a local branch of that name
async function branches(repo) {
  const refs = (
    await text(repo, [
      'for-each-ref',
      '--format=%(refname)',
      'refs/heads',
      'refs/remotes',
    ])
  ).split('\n')
  const local = refs
    .filter(ref => ref.startsWith('refs/heads/'))
    .map(ref => ref.slice(11))
  const remote = refs
    .filter(ref => ref.startsWith('refs/remotes/') && !ref.endsWith('/HEAD'))
    .map(ref => ref.slice(13))
    .filter(name => !local.includes(name.slice(name.indexOf('/') + 1)))
  return { local, remote }
}

// "Edit main.tex, add fig2.png" (a count beyond three files)
function commitMessage(changes) {
  const parts = Object.entries({ M: 'edit', A: 'add', D: 'delete' }).flatMap(
    ([status, verb]) => {
      const names = changes
        .filter(c => c.status === status)
        .map(c => Path.posix.basename(c.path))
      if (!names.length) return []
      return [
        `${verb} ${names.length > 3 ? `${names.length} files` : names.join(', ')}`,
      ]
    }
  )
  const message = parts.join(', ')
  return message.charAt(0).toUpperCase() + message.slice(1)
}

// The project's changes in the folder, from git status: its files (and the main document's PDF
// when the repository already tracks it, so a merge isn't stopped by a rebuilt PDF).
async function changes(projectId, { top, prefix }) {
  const { stdout } = await git(top, [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--no-renames',
    '--',
    prefix || '.',
  ])
  const mainPdf = FolderLinkManager.mainPdfOf(projectId)
  // "XY path" (X may be a space), paths from the repository's top
  return stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map(entry => ({
      xy: entry.slice(0, 2),
      file: entry.slice(3),
      path: entry.slice(3 + prefix.length),
    }))
    .filter(
      ({ xy, path }) =>
        FolderLinkManager.mirrored(path, null) &&
        (path !== mainPdf || xy !== '??')
    )
    .map(({ xy, file, path }) => ({
      status:
        xy === '??' || xy.includes('A') ? 'A' : xy.includes('D') ? 'D' : 'M',
      xy,
      file,
      path,
    }))
}

// A file staged and then deleted before Sync (AD) is no change: it is neither shown nor committed,
// but git add unstages it (a staged entry would stop the merge).
const net = ({ xy }) => xy !== 'AD'

// git needs an author: the user's own git config, else the account's name and email
async function identity(repo, userId) {
  const name = await text(repo, ['config', 'user.name']).catch(() => '')
  const email = await text(repo, ['config', 'user.email']).catch(() => '')
  if (name && email) return {}
  const user = await UserGetter.promises.getUser(userId, {
    first_name: 1,
    last_name: 1,
    email: 1,
  })
  const who = {
    name:
      name ||
      [user.first_name, user.last_name].filter(Boolean).join(' ') ||
      user.email,
    email: email || user.email,
  }
  return {
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
  }
}

// Commits the project's changes; the list of them (none: no commit).
async function commit(projectId, repo, message, env) {
  const listed = await changes(projectId, repo)
  const changed = listed.filter(net)
  const big = []
  for (const { file, status } of changed) {
    const stat = status !== 'D' && (await fs.stat(Path.join(repo.top, file)))
    if (stat && stat.size > MAX_FILE) big.push(file)
  }
  if (big.length) throw new GitError('too_large', big.join('\n'))
  const files = changed.map(({ file }) => file).join('\0')
  // a deletion the user already staged (git rm, git mv) is in neither the index nor the folder:
  // add refuses its path ("did not match any files"), and commit records it from HEAD
  const unstaged = listed.filter(({ xy }) => xy !== 'D ')
  // The paths go as arguments: add's --pathspec-from-file needs Git 2.26, and Ubuntu 20.04 has
  // 2.25. In batches, well below Windows' 32,767-character command line.
  for (const batch of batches(unstaged.map(({ file }) => file), 24000))
    await git(repo.top, ['--literal-pathspecs', 'add', '-A', '--', ...batch])
  if (!changed.length) return changed
  await git(
    repo.top,
    [
      '--literal-pathspecs',
      'commit',
      '-q',
      '-m',
      message || commitMessage(changed),
      '--pathspec-from-file=-',
      '--pathspec-file-nul',
    ],
    { env, input: files }
  )
  return changed
}

// the remote Sync pulls from and pushes to: the branch's upstream, else origin (none: commit only)
async function syncRemote(repo, branch) {
  const names = (await text(repo, ['remote'])).split('\n').filter(Boolean)
  const upstream = await text(repo, [
    'config',
    `branch.${branch}.remote`,
  ]).catch(() => '')
  return names.includes(upstream)
    ? upstream
    : names.includes('origin')
      ? 'origin'
      : (names[0] ?? null)
}

// git talking to a remote, with the SSH keys (and `env`)
const remoteGit = async (repo, remote, args, env = {}) =>
  withSsh(
    repo,
    await text(repo, ['remote', 'get-url', remote]),
    hostsFile(),
    ssh => git(repo, args, { env: { ...ssh, ...env } })
  )

// Merges `commit` into the folder's branch; files git ignores in the folder are never overwritten.
// A conflict is aborted (never a reset) and its files returned, unless `side` ('ours' | 'theirs')
// settles it: clashing parts with -X, then whole files for what that leaves (one side deleted the
// file, binary files). The folder is never left in the middle of a merge.
// Git before 2.34 merges with merge-recursive, which aborts a whole merge ("add_cacheinfo failed
// to refresh … merge aborting"), leaving the other side's files untracked in the folder, when the
// .gitattributes the merge brings in change the line endings of a file both sides added (Ubuntu
// 20.04 has Git 2.25). For it, line-ending conversion is off while merging: the merge then
// succeeds, and the files it writes keep their stored line endings. Newer Git merges with ort.
let recursiveMerges
async function mergesRecursively(repo) {
  if (recursiveMerges === undefined) {
    const [major, minor] = ((await text(repo, ['--version'])).match(/(\d+)\.(\d+)/) || [])
      .slice(1)
      .map(Number)
    recursiveMerges = major < 2 || (major === 2 && minor < 34)
  }
  return recursiveMerges
}
// The repository's own info/attributes (highest precedence) gets '* -text' last, then is restored.
async function withoutLineEndingConversion(repo, run) {
  const file = Path.resolve(
    repo,
    await text(repo, ['rev-parse', '--git-path', 'info/attributes'])
  )
  const before = await fs.readFile(file, 'utf8').catch(() => null)
  await fs.mkdir(Path.dirname(file), { recursive: true })
  await fs.writeFile(file, (before ? before.replace(/\n?$/, '\n') : '') + '* -text\n')
  try {
    return await run()
  } finally {
    if (before === null) await fs.rm(file, { force: true })
    else await fs.writeFile(file, before)
  }
}

async function merge(repo, commit, options, side, env) {
  if (await mergesRecursively(repo))
    return await withoutLineEndingConversion(repo, () =>
      mergeOnce(repo, commit, options, side, env)
    )
  return await mergeOnce(repo, commit, options, side, env)
}

async function mergeOnce(repo, commit, options, side, env) {
  try {
    await git(
      repo,
      [
        'merge',
        '--no-edit',
        '--no-overwrite-ignore',
        ...options,
        ...(side ? ['-X', side] : []),
        commit,
      ],
      { env }
    )
    return null
  } catch (error) {
    // a conflict is what left unmerged files (git's message can't tell: a file may be named so)
    const files = (
      await text(repo, ['diff', '--name-only', '--diff-filter=U', '-z'])
    )
      .split('\0')
      .filter(Boolean)
    if (!files.length) throw error
    if (!side) {
      await git(repo, ['merge', '--abort'])
      return files
    }
    try {
      for (const file of files) {
        await git(repo, ['checkout', `--${side}`, '--', file]).then(
          () => git(repo, ['add', '--', file]),
          () => git(repo, ['rm', '-q', '--', file]) // that side deleted it
        )
      }
      await git(repo, ['commit', '--no-edit'], { env })
      return null
    } catch (error) {
      await git(repo, ['merge', '--abort'])
      throw error
    }
  }
}

/** New project ▸ Git repository: clones `url` into the projects folder and opens it. */
export async function clone(userId, url, branch, onProgress) {
  checkUrl(url)
  const cwd = Settings.path.projectsDir
  await fs.mkdir(cwd, { recursive: true })
  if (branch)
    await text(cwd, ['check-ref-format', '--branch', branch]).catch(() => {
      throw new GitError('bad_branch')
    })
  const name = url
    .replace(/[/\\]+$/, '')
    .split(/[/:\\]/)
    .at(-1)
    .replace(/\.git$/, '')
  const folder = await FolderLinkManager.newFolder(name || 'Git project')
  const run = url =>
    withSsh(cwd, url, hostsFile(), env =>
      git(
        cwd,
        [
          'clone',
          '--progress',
          ...(branch ? ['--branch', branch] : []),
          '--',
          url,
          folder,
        ],
        { env, onProgress }
      )
    )
  try {
    try {
      await run(url)
    } catch (error) {
      // HTTPS needs a login the system can't give (no credential manager): SSH, when keys exist
      const https = url.match(/^https?:\/\/([^/@]+)\/(.+?)(\.git)?\/?$/)
      if (error.code !== 'auth_failed' || !https || !(await sshKeys()).length)
        throw error
      await run(`git@${https[1]}:${https[2]}.git`)
    }
    return await FolderLinkManager.open(userId, folder, { requireTex: false })
  } catch (error) {
    await fs.rm(folder, { recursive: true, force: true }) // only this clone's
    throw error
  }
}

/** Tools ▸ Set up Git: the project's folder becomes (or already is) a repository. */
export async function setUp(projectId, url) {
  if (url) checkUrl(url)
  await FolderLinkManager.ensure(projectId)
  const { folder } = await FolderLinkManager.getLink(projectId)
  const inside = await folderState(folder).catch(() => null)
  if (!inside) {
    // init's --initial-branch needs Git 2.28 (Ubuntu 20.04 has 2.25): HEAD is pointed at main
    // before the first commit instead, whatever init.defaultBranch says
    await git(folder, ['init', '-q'])
    await git(folder, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
  }
  const repo = inside?.top ?? folder
  if (url && !(await remotes(repo)).length)
    await git(repo, ['remote', 'add', '--', 'origin', url])
  await FolderLinkManager.updateLink(projectId, { syncOff: undefined })
}

/**
 * Sync: the project's changes as a commit, merged with the remote's branch, then pushed; what the
 * merge brought reaches the project. `resolve` ('mine' | 'theirs') settles conflicting parts;
 * `allowUnrelated` merges a remote that has a history of its own. Returns { changes, pulled,
 * pushed, conflict, remote }. Ponytail: a push that someone beat is retried twice.
 */
export async function sync(
  projectId,
  userId,
  { message, resolve, allowUnrelated } = {},
  onPhase = () => {}
) {
  const repo = await repository(projectId)
  return await FolderLinkManager.withFolder(projectId, async () => {
    const { top, branch, busy } = await folderState(repo.folder)
    if (busy) throw new GitError('operation_in_progress')
    if (!branch) throw new GitError('detached_head')
    const env = await identity(top, userId)
    onPhase('commit')
    const result = {
      changes: await commit(projectId, repo, message, env),
      pulled: 0,
      pushed: false,
      conflict: null,
      remote: await syncRemote(top, branch),
    }
    const { remote } = result
    if (!remote) return result
    const tracking = `refs/remotes/${remote}/${branch}`
    for (let attempt = 0; ; attempt++) {
      onPhase('fetch')
      await remoteGit(top, remote, ['fetch', '--prune', '--', remote])
      onPhase('merge')
      const remoteHead = await text(top, [
        'rev-parse',
        '--verify',
        '-q',
        tracking,
      ]).catch(() => null)
      if (remoteHead) {
        const pulled = Number(
          await text(top, ['rev-list', '--count', `HEAD..${tracking}`])
        )
        result.conflict = await merge(
          top,
          tracking,
          allowUnrelated ? ['--allow-unrelated-histories'] : [],
          { mine: 'ours', theirs: 'theirs' }[resolve],
          env
        )
        if (result.conflict) return result
        result.pulled += pulled
      }
      if (!(await headOf(top))) return result // nothing committed yet
      if (
        remoteHead &&
        (await text(top, ['rev-list', '--count', `${tracking}..HEAD`])) === '0'
      )
        return result
      onPhase('push')
      try {
        await remoteGit(top, remote, [
          'push',
          '-u',
          '--',
          remote,
          `HEAD:refs/heads/${branch}`,
        ])
        return { ...result, pushed: true }
      } catch (error) {
        if (error.code !== 'non_fast_forward' || attempt >= 2) {
          error.committed = true // the edits are committed in the folder; the next Sync pushes them
          throw error
        }
      }
    }
  })
}

/**
 * The Git settings: everything about the repository, without changes. `summary` (the Sync
 * dialog): also what stops a Sync, and the changes it would commit.
 */
export async function info(projectId, summary = false) {
  const link = await FolderLinkManager.getLink(projectId)
  const repo =
    link && !link.syncOff
      ? await folderState(link.folder).catch(() => null)
      : null
  if (!repo) {
    const version = await text(Settings.path.dumpFolder, ['--version']).catch(
      () => null
    )
    return { linked: false, gitMissing: !version, folder: link?.folder ?? null }
  }
  const problem = repo.busy
    ? 'operation_in_progress'
    : !repo.branch
      ? 'detached_head'
      : null
  let changed = []
  if (summary && !problem) {
    await FolderLinkManager.sync(projectId) // the editor's last edits are in the folder
    changed = (await changes(projectId, repo)).filter(net)
  }
  const { local, remote } = await branches(repo.top)
  return {
    linked: true,
    folder: link.folder,
    branch: repo.branch,
    branches: [...local, ...remote],
    remote: await syncRemote(repo.top, repo.branch),
    remotes: await remotes(repo.top),
    problem: problem && {
      key: `git_error_${problem}`,
      code: problem,
      detail: '',
    },
    changes: changed.map(({ status, path }) => ({ status, path })),
    message: commitMessage(changed),
  }
}

/**
 * The background check while the project is open: the remote's commits the branch doesn't have
 * yet, newest first. No sign-in window (GCM_INTERACTIVE; SSH runs in BatchMode): a failure is
 * reported, and the next Sync asks.
 */
export async function incoming(projectId) {
  const { top, branch } = await repository(projectId)
  const remote = await syncRemote(top, branch)
  if (!remote) return { count: 0, commits: [], remote }
  await remoteGit(top, remote, ['fetch', '--prune', '--', remote], {
    GCM_INTERACTIVE: 'never',
  })
  // a branch not pushed yet: nothing incoming
  const range = [
    '--ignore-missing',
    `refs/remotes/${remote}/${branch}`,
    '^HEAD',
  ]
  const log = await text(top, [
    'log',
    '-n3',
    '--format=%H%x00%an%x00%cr%x00%s',
    ...range,
  ])
  return {
    count: Number(await text(top, ['rev-list', '--count', ...range])),
    commits: log
      .split('\n')
      .filter(Boolean)
      .map(line => {
        const [id, author, when, subject] = line.split('\0')
        return { id, author, when, subject }
      }),
    remote,
  }
}

/** Git settings ▸ Switch to: a full Sync first, then the folder takes the branch's files. */
export async function switchBranch(projectId, userId, branch, onPhase) {
  const synced = await sync(projectId, userId, {}, onPhase)
  if (synced.conflict) return synced
  const repo = await repository(projectId)
  const { local, remote } = await branches(repo.top)
  if (!local.includes(branch) && !remote.includes(branch))
    throw new GitError('bad_branch')
  onPhase('update')
  await FolderLinkManager.withFolder(projectId, async () => {
    // edited during that Sync: committed too
    await commit(projectId, repo, '', await identity(repo.top, userId))
    await git(repo.top, [
      'switch',
      '--no-overwrite-ignore',
      ...(local.includes(branch) ? [branch] : ['--track', branch]),
    ])
  })
  return synced
}

/** Git settings ▸ remote: add or change (url) or remove (no url). */
export async function setRemote(projectId, name, url) {
  const { top } = await repository(projectId)
  const names = (await remotes(top)).map(remote => remote.name)
  if (!url) {
    if (names.includes(name)) await git(top, ['remote', 'remove', name])
    return
  }
  checkUrl(url)
  if (!/^[\w.-]+$/.test(name) || name.startsWith('-'))
    throw new GitError('bad_remote')
  await git(top, [
    'remote',
    names.includes(name) ? 'set-url' : 'add',
    '--',
    name,
    url,
  ])
}

/** Git settings ▸ Test connection: read and write access, and the SSH key that worked. */
export async function testRemote(projectId) {
  const { top, branch } = await repository(projectId)
  const remote = await syncRemote(top, branch)
  if (!remote) throw new GitError('no_remote')
  await remoteGit(top, remote, ['ls-remote', '--heads', '--', remote])
  let write = true
  let detail = ''
  const head = await headOf(top)
  if (head) {
    try {
      await remoteGit(top, remote, [
        'push',
        '--dry-run',
        '--',
        remote,
        `HEAD:refs/heads/${branch}`,
      ])
    } catch (error) {
      // behind the remote is still write access
      write = error.code === 'non_fast_forward'
      detail = write ? '' : `${error.code}\n${error.detail}`
    }
  }
  const url = await text(top, ['remote', 'get-url', remote])
  const hosts = JSON.parse(
    await fs.readFile(hostsFile(), 'utf8').catch(() => '{}')
  )
  const key = hosts[sshHost(url)]
  return {
    read: true,
    write: head ? write : null,
    detail,
    key: key ? Path.basename(key) : null,
  }
}

/** Stop syncing: the folder and its repository stay as they are. */
export async function unlink(projectId) {
  await FolderLinkManager.updateLink(projectId, { syncOff: true })
}
