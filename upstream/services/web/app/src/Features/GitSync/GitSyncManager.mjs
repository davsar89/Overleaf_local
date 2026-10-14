// Desktop: projects linked to a Git repository: cloned (the app owns the repository), opened from a
// folder (linked in place), or set up for an existing project. The state of a project is
// <gitSyncDir>/<projectId>.json: { worktree, prefix, branch, syncedCommit, owned }. syncedCommit
// (S) is the commit whose files the project held after the last sync. Sync commits the project on
// top of S without touching the folder, lets git merge that, any commits made outside the app and
// the remote's in the folder, brings the result into the project, then pushes. Only the project's
// own files (managedPath) are ever changed; nothing is force-pushed, reset or deleted outside them.
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import Path from 'node:path'
import Settings from '@overleaf/settings'
import pLimit from 'p-limit'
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
import ProjectUploadManager from '../Uploads/ProjectUploadManager.mjs'
import FileSystemImportManager from '../Uploads/FileSystemImportManager.mjs'
import FileTypeManager from '../Uploads/FileTypeManager.mjs'
import SafePath from '../Project/SafePath.mjs'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import ProjectEntityHandler from '../Project/ProjectEntityHandler.mjs'
import ProjectLocator from '../Project/ProjectLocator.mjs'
import ProjectRootDocManager from '../Project/ProjectRootDocManager.mjs'
import EditorController from '../Editor/EditorController.mjs'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import HistoryManager from '../History/HistoryManager.mjs'
import UserGetter from '../User/UserGetter.mjs'

const MAX_FILE = 100 * 1024 * 1024 // a changed file (GitHub's limit)
const MAX_TOTAL = 1000 * 1024 * 1024 // the project's files in the repository
const SOURCE = 'git-bridge' // the editor shows no "updated externally" popup for it
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904' // ponytail: SHA-1 repositories
const root = () => Settings.path.gitSyncDir
const hostsFile = () => Path.join(root(), 'ssh-hosts.json')
const exists = path =>
  fs.access(path).then(
    () => true,
    () => false
  )
// a folder with links and junctions resolved, as git reports a repository's (--show-toplevel)
const realPath = path => fs.realpath(path).catch(() => Path.resolve(path))
const temp = prefix => fs.mkdtemp(Path.join(Settings.path.dumpFolder, prefix))
// HEAD's commit, null before the first commit
const headOf = repo =>
  text(repo, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => null)

// ---- state ----

const statePath = projectId => Path.join(root(), `${projectId}.json`)

async function getState(projectId) {
  try {
    const state = JSON.parse(await fs.readFile(statePath(projectId), 'utf8'))
    // the app's own repository is in <gitSyncDir>/repos, wherever the workspace has moved since
    // (win32's basename splits at / and \: a state written on either system)
    if (state.owned)
      state.worktree = Path.join(
        root(),
        'repos',
        Path.win32.basename(state.worktree)
      )
    return state
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function saveState(projectId, state) {
  await fs.mkdir(root(), { recursive: true })
  const partial = `${statePath(projectId)}.tmp` // a crash never leaves half a state
  await fs.writeFile(partial, JSON.stringify(state, null, 2))
  await fs.rename(partial, statePath(projectId))
}

// the linked project of a folder, if any (a deleted project's link doesn't count)
async function linkedProject(top, prefix) {
  const names = await fs.readdir(root()).catch(() => [])
  for (const name of names.filter(name => /^[0-9a-f]{24}\.json$/.test(name))) {
    const projectId = name.slice(0, 24)
    const state = await getState(projectId)
    const overlap =
      state &&
      (await realPath(state.worktree)) === (await realPath(top)) &&
      (state.prefix.startsWith(prefix) || prefix.startsWith(state.prefix))
    if (
      overlap &&
      (await ProjectGetter.promises.getProject(projectId, { _id: 1 }))
    ) {
      return projectId
    }
  }
  return null
}

// ---- the project's files in a repository ----

const WINDOWS_NAME = /[<>:"|?*\\]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/**
 * A path the project holds, which Sync may change: no dot-folder (.github/), not git's own files
 * (.gitignore …), a name the import keeps as it is (and Windows can hold), not a build file.
 */
function managedPath(path) {
  const parts = path.split('/')
  return (
    !parts.slice(0, -1).some(part => part.startsWith('.')) &&
    !parts.at(-1).startsWith('.git') &&
    SafePath.isCleanPath(path) &&
    SafePath.isAllowedLength(path) &&
    !FileTypeManager.shouldIgnore(`/${path}`) &&
    (process.platform !== 'win32' ||
      !parts.some(part => WINDOWS_NAME.test(part)))
  )
}

// a commit's (or tree's) files: [{ mode, sha, size, path }], submodules and links included
async function lsTree(repo, treeish) {
  if (!treeish) return []
  const { stdout } = await git(repo, [
    'ls-tree',
    '-r',
    '-l',
    '-z',
    '--full-tree',
    treeish,
  ])
  return stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map(line => {
      const [, mode, sha, size, path] = line.match(
        /^(\d+) \w+ ([0-9a-f]+) +(\S+)\t(.*)$/s
      )
      return { mode, sha, size: Number(size) || 0, path }
    })
}

// the project's part of a tree: regular files under the prefix, by project path
const projectFiles = (entries, prefix) =>
  new Map(
    entries
      .filter(
        ({ mode, path }) =>
          (mode === '100644' || mode === '100755') &&
          path.startsWith(prefix) &&
          managedPath(path.slice(prefix.length))
      )
      .map(entry => [entry.path.slice(prefix.length), entry])
  )

// Writes `paths` of `commit` under `dir` through git's filters (line endings, LFS), without
// touching the repository's index or folder (a temporary index; checkout-index runs no hooks)
async function exportFiles(repo, commit, paths, dir) {
  const env = { GIT_INDEX_FILE: `${dir}.index` }
  try {
    await git(repo, ['read-tree', commit], { env })
    if (paths.length) {
      await git(
        repo,
        [
          'checkout-index',
          '-z',
          '--stdin',
          `--prefix=${dir.replaceAll('\\', '/')}/`,
        ],
        { env, input: paths.join('\0') }
      )
    }
  } finally {
    await fs.rm(env.GIT_INDEX_FILE, { force: true })
  }
}

// blobs by id, read by one git process
async function readBlobs(repo, shas) {
  const blobs = new Map()
  if (!shas.length) return blobs
  const { stdout } = await git(repo, ['cat-file', '--batch'], {
    input: shas.join('\n') + '\n',
  })
  for (let at = 0; at < stdout.length; ) {
    const end = stdout.indexOf(10, at)
    const [sha, type, size] = stdout.toString('latin1', at, end).split(' ')
    if (type === 'missing') {
      at = end + 1
      continue
    }
    blobs.set(sha, stdout.subarray(end + 1, end + 1 + Number(size)))
    at = end + 1 + Number(size) + 1
  }
  return blobs
}

// How the import reads a file (FileTypeManager), so an unchanged doc is recognised and an edited
// one keeps its encoding and line endings. Latin-1 can't hold every character: then UTF-8.
function decode(bytes) {
  const encoding = FileTypeManager.detectEncoding(bytes)
  const raw = bytes.toString(encoding)
  return {
    encoding,
    crlf: raw.includes('\r\n'),
    text: raw.split(/\r\n|\n|\r/).join('\n'),
  }
}
function encode(text, like) {
  const encoding =
    like && (like.encoding !== 'latin1' || !/[^\x00-\xff]/.test(text))
      ? like.encoding
      : 'utf-8'
  return Buffer.from(
    like?.crlf ? text.replaceAll('\n', '\r\n') : text,
    encoding
  )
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

// ---- creating linked projects ----

// each .tex file's last commit time, for the main document guess (newest wins a near tie)
async function texTimes(repo, commit, prefix) {
  const log = await text(repo, [
    'log',
    '--max-count=1000',
    '--format=@%ct',
    '--name-only',
    commit,
    '--',
    `${prefix}*.tex`,
  ])
  const times = {}
  let time
  for (const line of log.split('\n')) {
    if (line.startsWith('@')) time = Number(line.slice(1)) * 1000
    else if (line) times[line.slice(prefix.length)] ??= time
  }
  return times
}

// A new project from `commit`'s files under `prefix` (no commit: an empty repository, a blank
// project). Files the project can't hold stay in the repository only.
async function importCommit(userId, name, repo, commit, prefix) {
  const files = projectFiles(await lsTree(repo, commit), prefix)
  const total = [...files.values()].reduce((sum, file) => sum + file.size, 0)
  if (total > MAX_TOTAL) {
    throw new GitError('too_large', `${Math.ceil(total / 2 ** 20)} MB`)
  }
  const tmp = await temp('git-import-')
  try {
    const dir = Path.join(tmp, 'files')
    await fs.mkdir(Path.join(dir, prefix), { recursive: true })
    if (commit) {
      await exportFiles(
        repo,
        commit,
        [...files.values()].map(file => file.path),
        dir
      )
    }
    return await ProjectUploadManager.promises.createProjectFromDirectory(
      userId,
      name,
      Path.join(dir, prefix),
      {
        useTitle: false,
        requireTex: files.size > 0,
        stripTopLevel: false,
        mtimes: commit ? await texTimes(repo, commit, prefix) : {},
      }
    )
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
}

// a repository the app owns: <gitSyncDir>/repos/<uuid>, kept even after unlinking
const newRepoPath = () => Path.join(root(), 'repos', crypto.randomUUID())

/** New project ▸ Git repository: clones `url` and opens its files as a new project. */
export async function clone(userId, url, branch, onProgress) {
  checkUrl(url)
  const repo = newRepoPath()
  await fs.mkdir(Path.dirname(repo), { recursive: true }) // also git's working folder below
  if (branch)
    await text(root(), ['check-ref-format', '--branch', branch]).catch(() => {
      throw new GitError('bad_branch')
    })
  const run = url =>
    withSsh(root(), url, hostsFile(), env =>
      git(
        root(),
        [
          'clone',
          '--progress',
          ...(branch ? ['--branch', branch] : []),
          '--',
          url,
          repo,
        ],
        {
          env,
          onProgress,
        }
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
      url = `git@${https[1]}:${https[2]}.git`
      await run(url)
    }
    const head = await headOf(repo)
    const name = url
      .replace(/[/\\]+$/, '')
      .split(/[/:\\]/)
      .at(-1)
      .replace(/\.git$/, '')
    const project = await importCommit(
      userId,
      name || 'Git project',
      repo,
      head,
      ''
    )
    await saveState(project._id, {
      worktree: repo,
      prefix: '',
      branch: await text(repo, ['symbolic-ref', '--short', 'HEAD']),
      syncedCommit: head,
      owned: true,
    })
    return { projectId: project._id }
  } catch (error) {
    await fs.rm(repo, { recursive: true, force: true })
    throw error
  }
}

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
  const busy = await Promise.all(
    [
      'MERGE_HEAD',
      'rebase-merge',
      'rebase-apply',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
    ].map(name => exists(Path.join(gitDir, name)))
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

// The project's tracked files changed in the folder but not committed (Sync must not overwrite
// them), and apart, `unnormalized`: files git lists only because they're stored with other line
// endings than .gitattributes asks (a "text" rule added later, a commit made elsewhere). Their
// bytes are exactly the committed blob; git lists them until they're committed as it asks (its
// own fix: add --renormalize).
async function uncommitted(repo, prefix) {
  const { stdout } = await git(repo, [
    'status',
    '--porcelain=v1',
    '-z',
    '--no-renames',
    '--untracked-files=no',
    '--',
    prefix || '.',
  ])
  // "XY path": not trimmed, X may be a space (" M": changed in the folder only)
  const entries = stdout.toString('utf8').split('\0').filter(Boolean)
  const modified = entries
    .filter(entry => entry.startsWith(' M ') && !entry.includes('\n'))
    .map(entry => entry.slice(3))
  // their blob in the index (HEAD's: nothing staged), for regular files whose mode didn't change
  // (a mode change, chmod +x, is a change)
  const blobs = new Map()
  if (modified.length) {
    const raw = (
      await git(repo, ['diff-files', '--raw', '-z', '--', prefix || '.'])
    ).stdout
      .toString('utf8')
      .split('\0')
    // ":<index mode> <folder mode> <index blob> <0…> M", then the path
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const [from, to, blob] = raw[i].slice(1).split(' ')
      if (from === to && from.startsWith('100')) blobs.set(raw[i + 1], blob)
    }
  }
  const files = modified.filter(path => blobs.has(path))
  const bytes = files.length
    ? (
        await text(repo, ['hash-object', '--no-filters', '--stdin-paths'], {
          input: files.join('\n'),
        })
      ).split('\n')
    : []
  const unnormalized = files.filter((path, i) => bytes[i] === blobs.get(path))
  return {
    changed: entries
      .map(entry => entry.slice(3))
      .filter(path => !unnormalized.includes(path)),
    unnormalized,
  }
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

/** What the Existing-folder dialog shows: null when the folder isn't in a Git repository. */
export async function folderInfo(folder) {
  let state
  try {
    state = await folderState(folder)
  } catch {
    return null // not a repository, a bare one, or no git: the folder is copied
  }
  // no committed file in it (ignored, untracked, no commit yet): linked, the project would start
  // empty, so the folder is copied
  const committed =
    state.head &&
    (await text(state.top, [
      'ls-tree',
      '--name-only',
      'HEAD',
      '--',
      state.prefix || '.',
    ]))
  if (!committed) return null
  return {
    ...state,
    remotes: await remotes(state.top),
    uncommitted: (await uncommitted(state.top, state.prefix)).changed.length,
    linkedProjectId: await linkedProject(state.top, state.prefix),
  }
}

/** Existing folder ▸ Open linked: the project stays linked to that folder. */
export async function openLinked(userId, folder) {
  const info = await folderInfo(folder)
  if (!info) throw new GitError('not_a_repository')
  if (!info.branch) throw new GitError('detached_head')
  if (info.busy) throw new GitError('operation_in_progress')
  if (info.linkedProjectId)
    throw new GitError('already_linked', info.linkedProjectId)
  const project = await importCommit(
    userId,
    Path.basename(folder),
    info.top,
    info.head,
    info.prefix
  )
  await saveState(project._id, {
    worktree: info.top,
    prefix: info.prefix,
    branch: info.branch,
    syncedCommit: info.head,
    owned: false,
  })
  return { projectId: project._id }
}

/** Tools ▸ Set up Git: a repository of the app's for the project; the first Sync commits it all. */
export async function setUp(projectId, url) {
  if (await getState(projectId))
    throw new GitError('already_linked', String(projectId))
  if (url) checkUrl(url)
  const repo = newRepoPath()
  await fs.mkdir(repo, { recursive: true })
  await git(repo, ['init', '--initial-branch=main'])
  if (url) await git(repo, ['remote', 'add', '--', 'origin', url])
  await saveState(projectId, {
    worktree: repo,
    prefix: '',
    branch: 'main',
    syncedCommit: null,
    owned: true,
  })
}

// ---- sync ----

// The folder must be the linked repository, on its branch (unless following another one), with no
// merge or rebase in progress and no uncommitted changes to the project's files (`unnormalized`
// ones aren't changes: see uncommitted).
async function checkFolder(state, { anyBranch = false } = {}) {
  if (!(await exists(state.worktree)))
    throw new GitError('folder_missing', state.worktree)
  const folder = await folderState(state.worktree)
  if ((await realPath(folder.top)) !== (await realPath(state.worktree)))
    throw new GitError('folder_missing', state.worktree)
  if (folder.busy) throw new GitError('operation_in_progress')
  if (!folder.branch) throw new GitError('detached_head')
  if (!anyBranch && folder.branch !== state.branch)
    throw new GitError('branch_changed', folder.branch)
  const { changed, unnormalized } = await uncommitted(
    state.worktree,
    state.prefix
  )
  if (changed.length)
    throw new GitError('uncommitted_changes', changed.slice(0, 20).join('\n'))
  return { ...folder, unnormalized }
}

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

/**
 * The project as a commit on top of S. `write`: its new files go into the repository and the
 * commit is made; otherwise only the changes are listed (the summary). A doc equal to S's file
 * keeps its exact bytes (encoding, line endings, BOM); a file is compared by hash (a project
 * file's hash is its git blob id). Ponytail: one git process per changed file (~30 ms each).
 */
async function build(projectId, state, { write = false, message, env } = {}) {
  const { worktree: repo, prefix, syncedCommit } = state
  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  const docs = await ProjectEntityHandler.promises.getAllDocs(projectId)
  const files = await ProjectEntityHandler.promises.getAllFiles(projectId)
  const old = projectFiles(await lsTree(repo, syncedCommit), prefix)
  const oldDocs = Object.keys(docs)
    .map(key => old.get(key.slice(1)))
    .filter(Boolean)
  const blobs = await readBlobs(
    repo,
    oldDocs.map(entry => entry.sha)
  )
  const changes = []
  const texts = new Map() // doc path → the text this commit holds
  const writes = [] // () => index line
  // the blob git stores for these bytes at that path (its filters: line endings, LFS)
  const hash = (path, input) =>
    text(
      repo,
      [
        'hash-object',
        ...(write ? ['-w'] : []),
        '--stdin',
        `--path=${prefix}${path}`,
      ],
      { input }
    )
  const fileBlob = async (path, file) =>
    hash(
      path,
      (
        await HistoryManager.promises.requestBlobWithProjectId(
          projectId,
          file.hash
        )
      ).stream
    )
  const limit = pLimit(4)
  for (const [key, doc] of Object.entries(docs)) {
    const path = key.slice(1)
    if (!managedPath(path)) continue
    const now = doc.lines.join('\n')
    texts.set(path, now)
    const before =
      old.has(path) && blobs.has(old.get(path).sha)
        ? decode(blobs.get(old.get(path).sha))
        : null
    if (before?.text === now) continue
    changes.push({ status: old.has(path) ? 'M' : 'A', path })
    writes.push(
      async () =>
        `${old.get(path)?.mode ?? '100644'} ${await hash(path, encode(now, before))}\t${prefix}${path}`
    )
  }
  // A file differing from its blob may differ only by git's filters: the project holds what a
  // checkout gives (CRLF, LFS content). Ponytail: such a file is hashed again at each Sync (~50 ms,
  // more for a big LFS file); remembering project hash → blob id in the state would avoid it.
  await Promise.all(
    Object.entries(files).map(([key, file]) =>
      limit(async () => {
        const path = key.slice(1)
        const entry = old.get(path)
        if (!managedPath(path) || entry?.sha === file.hash) return
        const sha = entry && (await fileBlob(path, file))
        if (entry && sha === entry.sha) return
        changes.push({ status: entry ? 'M' : 'A', path })
        writes.push(
          async () =>
            `${entry?.mode ?? '100644'} ${sha ?? (await fileBlob(path, file))}\t${prefix}${path}`
        )
      })
    )
  )
  for (const [path, entry] of old) {
    if (docs[`/${path}`] || files[`/${path}`]) continue
    changes.push({ status: 'D', path })
    writes.push(
      async () => `0 ${'0'.repeat(entry.sha.length)}\t${prefix}${path}`
    )
  }
  changes.sort((a, b) => a.path.localeCompare(b.path))
  if (!write || !changes.length) return { commit: syncedCommit, changes, texts }

  const lines = await Promise.all(writes.map(line => limit(line)))
  const index = Path.join(
    Settings.path.dumpFolder,
    `git-index-${crypto.randomUUID()}`
  )
  const withIndex = { ...env, GIT_INDEX_FILE: index }
  try {
    await git(
      repo,
      syncedCommit ? ['read-tree', syncedCommit] : ['read-tree', '--empty'],
      { env: withIndex }
    )
    await git(repo, ['update-index', '-z', '--index-info'], {
      env: withIndex,
      input: lines.join('\0') + '\0',
    })
    const tree = await text(repo, ['write-tree'], { env: withIndex })
    const now = projectFiles(await lsTree(repo, tree), prefix)
    const total = [...now.values()].reduce((sum, file) => sum + file.size, 0)
    const big = changes
      .filter(c => now.get(c.path)?.size > MAX_FILE)
      .map(c => c.path)
    if (big.length || total > MAX_TOTAL) {
      throw new GitError(
        'too_large',
        big.length ? big.join('\n') : `${Math.ceil(total / 2 ** 20)} MB`
      )
    }
    const commit = await text(
      repo,
      [
        'commit-tree',
        tree,
        ...(syncedCommit ? ['-p', syncedCommit] : []),
        '-m',
        message || commitMessage(changes),
      ],
      { env }
    )
    return { commit, changes, texts }
  } finally {
    await fs.rm(index, { force: true })
  }
}

// Merges `commit` into the folder's branch; files git ignores in the folder are never overwritten.
// A conflict is aborted (never a reset) and its files returned, unless `side` ('ours' | 'theirs')
// settles it: clashing parts with -X, then whole files for what that leaves (one side deleted the
// file, binary files). The folder is never left in the middle of a merge.
async function merge(repo, commit, options, side, env) {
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

// a rename keeps the entity, and its history and open tab: moved to the new folder, then renamed
async function moveEntity(projectId, userId, from, to) {
  const found = await ProjectLocator.promises
    .findElementByPath({
      project_id: projectId,
      path: `/${from}`,
      exactCaseMatch: true,
    })
    .catch(() => null)
  if (!found?.element) return false
  const dir = Path.posix.dirname(to)
  if (dir !== Path.posix.dirname(from)) {
    const folderId =
      dir === '.'
        ? (
            await ProjectGetter.promises.getProject(projectId, {
              rootFolder: 1,
            })
          ).rootFolder[0]._id
        : (await EditorController.promises.mkdirp(projectId, `/${dir}`, userId))
            .lastFolder._id
    await EditorController.promises.moveEntity(
      projectId,
      found.element._id,
      folderId,
      found.type,
      userId,
      SOURCE
    )
  }
  const name = Path.posix.basename(to)
  if (name !== Path.posix.basename(from)) {
    await EditorController.promises.renameEntity(
      projectId,
      found.element._id,
      found.type,
      name,
      userId,
      SOURCE
    )
  }
  return true
}

// the editor's edits made since the sync began, kept on top of the folder's version (overlapping
// edits: the editor's)
async function mergeText(base, mine, theirs) {
  const dir = await temp('git-merge-')
  try {
    await Promise.all(
      Object.entries({ base, mine, theirs }).map(([name, text]) =>
        fs.writeFile(Path.join(dir, name), text)
      )
    )
    return (
      await git(dir, ['merge-file', '-p', '--ours', 'mine', 'base', 'theirs'])
    ).stdout.toString('utf8')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

/**
 * Brings the folder's changes from `from` to `to` into the project, with the import's rules for
 * text and binary files. A doc edited in the editor since `texts` was taken is merged three ways
 * instead of overwritten.
 */
async function apply(projectId, userId, state, from, to, texts = new Map()) {
  if (from === to) return
  const { worktree: repo, prefix } = state
  const fields = (
    await git(repo, [
      'diff',
      '--name-status',
      '-z',
      '-M',
      from ?? EMPTY_TREE,
      to,
      '--',
      prefix || '.',
    ])
  ).stdout
    .toString('utf8')
    .split('\0')
  // what the project may hold at `to`: a path that became a link or a submodule leaves it, so the
  // next Sync can't turn it back into a regular file
  const kept = projectFiles(await lsTree(repo, to), prefix)
  const changes = []
  for (let i = 0; i < fields.length - 1; ) {
    const status = fields[i++]
    const old = /^[RC]/.test(status) ? fields[i++].slice(prefix.length) : null
    const path = fields[i++].slice(prefix.length)
    if (status[0] === 'R' && managedPath(old)) {
      changes.push(
        kept.has(path)
          ? { status: 'R', path, old, same: status === 'R100' }
          : { status: 'D', path: old }
      )
    } else if (managedPath(path))
      changes.push({ status: kept.has(path) ? 'M' : 'D', path })
  }
  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  const docs = await ProjectEntityHandler.promises.getAllDocs(projectId)
  const tmp = await temp('git-apply-')
  try {
    const dir = Path.join(tmp, 'files')
    await exportFiles(
      repo,
      to,
      changes.filter(c => c.status !== 'D').map(c => prefix + c.path),
      dir
    )
    for (const change of changes) {
      const target = `/${change.path}`
      if (change.status === 'D') {
        await EditorController.promises
          .deleteEntityWithPath(projectId, target, SOURCE, userId)
          .catch(() => {}) // already gone
        continue
      }
      if (change.status === 'R') {
        const moved = await moveEntity(
          projectId,
          userId,
          change.old,
          change.path
        )
        if (moved && change.same) continue
      }
      const fsPath = Path.join(dir, prefix, change.path)
      const entry = await FileSystemImportManager.promises.importFile(
        fsPath,
        target
      )
      if (entry.type === 'file') {
        await EditorController.promises.upsertFileWithPath(
          projectId,
          target,
          entry.fsPath,
          null,
          SOURCE,
          userId
        )
        continue
      }
      let lines = entry.lines
      const base = texts.get(change.path)
      const current = docs[target]?.lines.join('\n')
      if (base != null && current != null && current !== base) {
        lines = (await mergeText(base, current, lines.join('\n'))).split('\n')
      }
      await EditorController.promises.upsertDocWithPath(
        projectId,
        target,
        lines,
        SOURCE,
        userId
      )
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
  await ProjectRootDocManager.promises.ensureRootDocumentIsValid(projectId) // main document deleted
}

/**
 * Sync: the project's edits as a commit, merged with commits made outside the app, then with the
 * remote's; the result comes back into the project; then push. `resolve` ('mine' | 'theirs')
 * settles conflicting parts; `allowUnrelated` merges a remote that has a history of its own.
 * Returns { changes, pulled, pushed, conflict, remote }. Ponytail: a push that someone beat is
 * retried twice.
 */
export async function sync(
  projectId,
  userId,
  { message, resolve, allowUnrelated } = {},
  onPhase = () => {}
) {
  const state = await getState(projectId)
  if (!state) throw new GitError('not_linked')
  const repo = state.worktree
  const { unnormalized } = await checkFolder(state)
  const env = await identity(repo, userId)
  // committed as .gitattributes asks (only those files, through git's filters): the folder is then
  // clean for the merges. Ponytail: an edit to such a file in this same Sync can clash on every line
  // (Keep my version settles it; merge.renormalize would avoid it)
  if (unnormalized.length)
    await git(
      repo,
      [
        'commit',
        '-q',
        '-m',
        'Normalize line endings (.gitattributes)',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      { env, input: unnormalized.join('\0') }
    )
  const remote = await syncRemote(repo, state.branch)
  const tracking = remote && `refs/remotes/${remote}/${state.branch}`
  const result = {
    changes: [],
    pulled: 0,
    pushed: false,
    conflict: null,
    remote,
  }
  for (let attempt = 0; ; attempt++) {
    if (remote) {
      onPhase('fetch')
      await remoteGit(repo, remote, ['fetch', '--prune', '--', remote])
    }
    onPhase('commit')
    const built = await build(projectId, state, { write: true, message, env })
    result.changes.push(...built.changes)
    onPhase('merge')
    const remoteHead =
      tracking &&
      (await text(repo, ['rev-parse', '--verify', '-q', tracking]).catch(
        () => null
      ))
    // the project's commit is in the folder's branch: only then do the folder's changes come back
    // (otherwise they would undo the project's edits)
    let landed = built.commit === state.syncedCommit
    let failure
    try {
      if (!landed) {
        // "mine" is the project's commit here, and the branch (holding it) in the remote's merge
        const mine = { mine: 'theirs', theirs: 'ours' }[resolve]
        result.conflict = await merge(
          repo,
          built.commit,
          (await headOf(repo)) === state.syncedCommit ? ['--ff-only'] : [],
          mine,
          env
        )
        landed = !result.conflict
      }
      if (landed && remoteHead) {
        const pulled = Number(
          await text(repo, ['rev-list', '--count', `HEAD..${tracking}`])
        )
        const mine = { mine: 'ours', theirs: 'theirs' }[resolve]
        result.conflict = await merge(
          repo,
          tracking,
          allowUnrelated ? ['--allow-unrelated-histories'] : [],
          mine,
          env
        )
        if (!result.conflict) result.pulled += pulled
      }
    } catch (error) {
      failure = error // what was merged still comes into the project
    }
    if (!landed) {
      if (failure) throw failure
      return result
    }
    onPhase('update')
    const now = await headOf(repo)
    await apply(projectId, userId, state, built.commit, now, built.texts)
    state.syncedCommit = now
    await saveState(projectId, state)
    if (failure) throw failure
    if (result.conflict || !remote || !now) return result
    if (
      remoteHead &&
      (await text(repo, ['rev-list', '--count', `${tracking}..HEAD`])) === '0'
    )
      return result
    onPhase('push')
    try {
      await remoteGit(repo, remote, [
        'push',
        '-u',
        '--',
        remote,
        `HEAD:refs/heads/${state.branch}`,
      ])
      return { ...result, pushed: true }
    } catch (error) {
      if (error.code !== 'non_fast_forward' || attempt >= 2) {
        error.committed = true // the edits are committed in the folder; the next Sync pushes them
        throw error
      }
    }
  }
}

/**
 * The Git settings: everything about the link, without changes. `summary` (the Sync dialog): also
 * what stops a Sync, and the changes it would commit.
 */
export async function info(projectId, summary = false) {
  const state = await getState(projectId)
  if (!state) {
    const version = await text(Settings.path.dumpFolder, ['--version']).catch(
      () => null
    )
    return { linked: false, gitMissing: !version }
  }
  const repo = state.worktree
  let problem = null
  let changes = []
  try {
    if (!(await exists(repo))) throw new GitError('folder_missing', repo)
    if (summary) {
      await checkFolder(state)
      changes = (await build(projectId, state)).changes
    }
  } catch (error) {
    problem = {
      key: `git_error_${error.code ?? 'failed'}`,
      code: error.code,
      detail: error.detail ?? '',
    }
  }
  const reachable =
    problem?.code !== 'folder_missing' && problem?.code !== 'git_missing'
  const { local = [], remote = [] } = reachable
    ? await branches(repo).catch(() => ({}))
    : {}
  return {
    linked: true,
    owned: state.owned,
    folder: Path.join(repo, state.prefix),
    branch: state.branch,
    branches: [...local, ...remote],
    remote: reachable
      ? await syncRemote(repo, state.branch).catch(() => null)
      : null,
    remotes: reachable ? await remotes(repo).catch(() => []) : [],
    problem,
    changes,
    message: commitMessage(changes),
  }
}

/**
 * The background check while the project is open: the commits it doesn't have yet, in the remote's
 * branch or in the folder (committed outside the app), newest first. A fetch with nothing new only
 * compares branch heads; it never changes the project or the folder's files. No sign-in window
 * (GCM_INTERACTIVE; SSH runs in BatchMode): a failure is reported, and the next Sync asks.
 */
export async function incoming(projectId) {
  const state = await getState(projectId)
  if (!state) throw new GitError('not_linked')
  const repo = state.worktree
  const remote = await syncRemote(repo, state.branch)
  if (remote) {
    await remoteGit(repo, remote, ['fetch', '--prune', '--', remote], {
      GCM_INTERACTIVE: 'never',
    })
  }
  // a ref that isn't there (no commit yet, a branch not pushed yet) is skipped; no synced commit
  // yet (Set up Git): everything is new
  const range = [
    '--ignore-missing',
    'HEAD',
    ...(remote ? [`refs/remotes/${remote}/${state.branch}`] : []),
    ...(state.syncedCommit ? [`^${state.syncedCommit}`] : []),
  ]
  const log = await text(repo, [
    'log',
    '-n3',
    '--format=%H%x00%an%x00%cr%x00%s',
    ...range,
  ])
  return {
    count: Number(await text(repo, ['rev-list', '--count', ...range])),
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

/** The folder switched to another branch outside the app: the project follows it. */
export async function followBranch(projectId, userId) {
  const state = await getState(projectId)
  if (!state) throw new GitError('not_linked')
  const { branch } = await checkFolder(state, { anyBranch: true })
  // unsynced edits are kept in Git first, on a ref of their own
  const built = await build(projectId, state, {
    write: true,
    message: `Project before following branch ${branch}`,
    env: await identity(state.worktree, userId),
  })
  if (built.commit && built.commit !== state.syncedCommit) {
    await git(state.worktree, [
      'update-ref',
      `refs/overleaf-desktop/${projectId}/before-switch`,
      built.commit,
    ])
  }
  const now = await headOf(state.worktree)
  await apply(projectId, userId, state, built.commit, now, built.texts)
  await saveState(projectId, { ...state, branch, syncedCommit: now })
}

/** Git settings ▸ Switch to: a full Sync first, then the project takes the branch's files. */
export async function switchBranch(projectId, userId, branch, onPhase) {
  const synced = await sync(projectId, userId, {}, onPhase)
  if (synced.conflict) return synced
  const state = await getState(projectId)
  const repo = state.worktree
  // edited during that sync: synced too (edits made from now on are merged into the branch's files)
  const { changes, texts } = await build(projectId, state)
  if (changes.length) return switchBranch(projectId, userId, branch, onPhase)
  const { local, remote } = await branches(repo)
  if (!local.includes(branch) && !remote.includes(branch))
    throw new GitError('bad_branch')
  const before = state.syncedCommit
  await git(repo, [
    'switch',
    '--no-overwrite-ignore',
    ...(local.includes(branch) ? [branch] : ['--track', branch]),
  ])
  onPhase('update')
  const now = await text(repo, ['rev-parse', 'HEAD'])
  await apply(projectId, userId, state, before, now, texts)
  await saveState(projectId, {
    ...state,
    branch: await text(repo, ['symbolic-ref', '--short', 'HEAD']),
    syncedCommit: now,
  })
  return synced
}

/** Git settings ▸ remote: add or change (url) or remove (no url). */
export async function setRemote(projectId, name, url) {
  const state = await getState(projectId)
  if (!state) throw new GitError('not_linked')
  const names = (await remotes(state.worktree)).map(remote => remote.name)
  if (!url) {
    if (names.includes(name))
      await git(state.worktree, ['remote', 'remove', name])
    return
  }
  checkUrl(url)
  if (!/^[\w.-]+$/.test(name) || name.startsWith('-'))
    throw new GitError('bad_remote')
  await git(state.worktree, [
    'remote',
    names.includes(name) ? 'set-url' : 'add',
    '--',
    name,
    url,
  ])
}

/** Git settings ▸ Test connection: read and write access, and the SSH key that worked. */
export async function testRemote(projectId) {
  const state = await getState(projectId)
  if (!state) throw new GitError('not_linked')
  const repo = state.worktree
  const remote = await syncRemote(repo, state.branch)
  if (!remote) throw new GitError('no_remote')
  await remoteGit(repo, remote, ['ls-remote', '--heads', '--', remote])
  let write = true
  let detail = ''
  const head = await headOf(repo)
  if (head) {
    try {
      await remoteGit(repo, remote, [
        'push',
        '--dry-run',
        '--',
        remote,
        `HEAD:refs/heads/${state.branch}`,
      ])
    } catch (error) {
      // behind the remote is still write access
      write = error.code === 'non_fast_forward'
      detail = write ? '' : `${error.code}\n${error.detail}`
    }
  }
  const url = await text(repo, ['remote', 'get-url', remote])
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

/** Stop syncing: forgets the link; the folder (or the app's repository) is kept as it is. */
export async function unlink(projectId) {
  await fs.rm(statePath(projectId), { force: true })
}

/** File ▸ Show project folder: the linked folder, else the compile folder (as last compiled). */
export async function projectFolder(projectId, userId) {
  const state = await getState(projectId)
  if (state)
    return { kind: 'git', path: Path.join(state.worktree, state.prefix) }
  for (const name of [`${projectId}-${userId}`, String(projectId)]) {
    const path = Path.join(Settings.path.compilesDir, name)
    if (await exists(path)) return { kind: 'compile', path }
  }
  return null
}
