// Desktop: every project is a folder on disk, kept equal to the project both ways. What the editor
// changes reaches the file within a second; what another program saves reaches the open editor
// without a popup. When both changed the disk wins, and a doc keeps the editor's edits that don't
// overlap the disk's. FolderPlan decides what a reconcile does; this module reads and writes the
// two sides. The link of a project is <foldersDir>/<projectId>.json: { folder, syncOff?, files },
// `files` being the base (each path as both sides last agreed). Only the files LaTeX uses are
// mirrored (`mirrored`): data, archives and build files stay in the folder only.
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import { createWriteStream, watch } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import Path from 'node:path'
import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import { registerCommands } from '../../../../../../libraries/desktop-runtime/lifecycle.mjs'
import { plan, settle, LATEX_FILES } from './FolderPlan.mjs'
import { git } from '../GitSync/GitRunner.mjs'
import FileTypeManager from '../Uploads/FileTypeManager.mjs'
import ProjectUploadManager from '../Uploads/ProjectUploadManager.mjs'
import { NoTexFileError } from '../Uploads/ArchiveErrors.mjs'
import FileHashManager from '../FileStore/FileHashManager.mjs'
import SafePath from '../Project/SafePath.mjs'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import ProjectEntityHandler from '../Project/ProjectEntityHandler.mjs'
import ProjectLocator from '../Project/ProjectLocator.mjs'
import ProjectRootDocManager from '../Project/ProjectRootDocManager.mjs'
import EditorController from '../Editor/EditorController.mjs'
import DocstoreManager from '../Docstore/DocstoreManager.mjs'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import HistoryManager from '../History/HistoryManager.mjs'
import ClsiManager from '../Compile/ClsiManager.mjs'
import RedisWrapper from '../../infrastructure/RedisWrapper.mjs'
import { db } from '../../infrastructure/mongodb.mjs'

const SOURCE = 'local-folder' // the editor shows no "updated externally" popup for it
const DIR = { type: 'dir', hash: '' }
const fileHash = promisify(FileHashManager.computeHash)

/** An error the Open folder dialog shows: a locale key and a detail (a path, a count). */
export class FolderError extends Error {
  constructor(key, detail = '') {
    super(key)
    this.key = key
    this.detail = String(detail)
  }
}

// ---- which files a project holds ----

// names Windows can't hold beyond the characters SafePath refuses
const WINDOWS_NAME = /[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/**
 * A path a project may hold: no dot-folder (.github/), not git's own files (.gitignore …), a name
 * the import keeps as it is (and Windows can hold), not a build file.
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
const managedDir = path =>
  managedPath(path) && !Path.posix.basename(path).startsWith('.')

/** A file the project and its folder share: a text file or a file LaTeX reads, not the PDF built. */
export function mirrored(path, mainPdf) {
  return (
    path !== mainPdf &&
    managedPath(path) &&
    (FileTypeManager.isTextFilename(path) ||
      LATEX_FILES.has(Path.posix.extname(path).slice(1).toLowerCase()))
  )
}

// the PDF a compile of the main document writes next to it (saveOutput)
const pdfOf = main => main && `${main.replace(/\.[^./]*$/, '')}.pdf`

// ---- links ----

const linkPath = projectId =>
  Path.join(Settings.path.foldersDir, `${projectId}.json`)

export async function getLink(projectId) {
  try {
    return JSON.parse(await fs.readFile(linkPath(projectId), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function saveLink(projectId, link) {
  await fs.mkdir(Settings.path.foldersDir, { recursive: true })
  const partial = `${linkPath(projectId)}.tmp` // a crash never leaves half a link
  await fs.writeFile(partial, JSON.stringify(link))
  await fs.rename(partial, linkPath(projectId))
}

/** Changes the link's own settings (Git sync's `syncOff`), between reconciles. */
export function updateLink(projectId, change) {
  return serialize(projectId, async () => {
    const link = await getLink(projectId)
    if (link) await saveLink(projectId, { ...link, ...change })
  })
}

const isFolder = path =>
  fs.stat(path).then(
    stat => stat.isDirectory(),
    () => false
  )
const realPath = path => fs.realpath(path).catch(() => Path.resolve(path))
const within = (inner, outer) =>
  inner.startsWith(outer.endsWith(Path.sep) ? outer : outer + Path.sep)

// The project using `folder`: the one whose folder it is or is inside, if any. A folder holding
// another project's folder is refused: two projects would write the same files. A deleted
// project's link doesn't count.
async function linkedProject(folder) {
  const names = await fs.readdir(Settings.path.foldersDir).catch(() => [])
  for (const name of names.filter(name => /^[0-9a-f]{24}\.json$/.test(name))) {
    const projectId = name.slice(0, 24)
    const other = await realPath((await getLink(projectId)).folder)
    const holds = within(other, folder)
    if (other !== folder && !holds && !within(folder, other)) continue
    if (!(await ProjectGetter.promises.getProject(projectId, { _id: 1 }))) {
      await fs.rm(linkPath(projectId), { force: true })
      continue
    }
    if (holds) throw new FolderError('folder_overlaps_project', other)
    return projectId
  }
  return null
}

// ---- the disk side ----

// path → { size, mtime, entry, like }: what a file of that size and time holds (`like`: a doc's
// encoding and line endings, kept when it is written back)
const cache = new Map()
const gitHash = bytes =>
  crypto
    .createHash('sha1')
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest('hex')
const hashText = text => gitHash(Buffer.from(text))
const textName = (path, size) =>
  FileTypeManager.isTextFilename(path) &&
  size <= FileTypeManager.MAX_TEXT_FILE_SIZE

// a text file as the import reads it, or null (a binary file)
function readDoc(bytes) {
  const decoded = FileTypeManager.decodeText(bytes)
  return (
    decoded && {
      encoding: decoded.encoding,
      crlf: decoded.text.includes('\r\n'),
      text: decoded.text.split(/\r\n|\n|\r/).join('\n'),
    }
  )
}

async function entryOf(abs, path, stat) {
  const cached = cache.get(abs)
  if (cached?.size === stat.size && cached.mtime === stat.mtimeMs) return cached
  const bytes = textName(path, stat.size) ? await fs.readFile(abs) : null
  const doc = bytes && readDoc(bytes)
  const found = {
    size: stat.size,
    mtime: stat.mtimeMs,
    entry: doc
      ? { type: 'doc', hash: hashText(doc.text) }
      : { type: 'file', hash: bytes ? gitHash(bytes) : await fileHash(abs) },
    like: doc && { encoding: doc.encoding, crlf: doc.crlf },
  }
  cache.set(abs, found)
  return found
}

// what this module wrote to `abs` (`written`: the file it is still in)
async function remember(abs, entry, like, written = abs) {
  const stat = await fs.stat(written)
  cache.set(abs, { size: stat.size, mtime: stat.mtimeMs, entry, like })
}

// The folders of a side: those holding one of its files or an empty folder, and empty folders.
function addDirs(side, empty) {
  const dirs = new Set(empty.filter(managedDir))
  for (const path of [...Object.keys(side), ...dirs]) {
    for (
      let at = path.lastIndexOf('/');
      at > 0;
      at = path.lastIndexOf('/', at - 1)
    )
      dirs.add(path.slice(0, at))
  }
  for (const dir of dirs) side[dir] = DIR
  return side
}

// The folder's files the project holds: { side, stats, unread } (stats: each file's size and time
// when listed, so a write never replaces a file saved since). `limit`: refuse more files than
// that. What can't be read (no permission, locked) is no deletion: it keeps its `base` entry.
// `before(dir)`: called before each folder is read.
async function listDisk(
  folder,
  mainPdf,
  limit = Infinity,
  base = {},
  before = () => {}
) {
  const side = {}
  const stats = {}
  const empty = []
  const unread = []
  // Git for Windows can check out symlinks as ordinary text files.
  const links = new Set()
  if (process.platform === 'win32') {
    const index = await git(folder, ['ls-files', '--stage', '-z']).catch(() => null)
    for (const entry of index?.stdout.toString('utf8').split('\0') || []) {
      if (entry.startsWith('120000 ')) links.add(entry.slice(entry.indexOf('\t') + 1))
    }
  }
  async function walk(dir) {
    before(dir)
    let entries
    try {
      entries = await fs.readdir(Path.join(folder, dir), {
        withFileTypes: true,
      })
    } catch (error) {
      if (error.code !== 'ENOENT') unread.push(dir) // ENOENT: gone meanwhile
      return
    }
    if (entries.length === 0) empty.push(dir)
    for (const entry of entries) {
      const path = dir ? `${dir}/${entry.name}` : entry.name
      if (links.has(path)) continue
      if (entry.isDirectory()) {
        if (managedDir(path)) await walk(path)
      } else if (entry.isFile() && mirrored(path, mainPdf)) {
        const abs = Path.join(folder, path)
        let stat
        try {
          stat = await fs.stat(abs)
          side[path] = (await entryOf(abs, path, stat)).entry
        } catch (error) {
          if (error.code !== 'ENOENT') unread.push(path)
          continue
        }
        stats[path] = { size: stat.size, mtime: stat.mtimeMs }
        if (Object.keys(stats).length > limit)
          throw new FolderError('folder_has_too_many_files', limit)
      }
    }
  }
  await walk('')
  for (const [path, entry] of Object.entries(base))
    if (unread.some(at => !at || path === at || path.startsWith(`${at}/`)))
      side[path] = entry
  return { side: addDirs(side, empty.filter(Boolean)), stats, unread }
}

// ---- the project side ----

// The docs' texts and hashes by id. Only the docs changed since the last run are read again:
// docstore counts each change to a doc in its `rev` (reading all 146 docs of a paper took
// 105-170 ms).
async function docTexts(projectId, ids, state) {
  const docs = new Map()
  const stale = []
  for (const { _id, rev } of await db.docs
    .find({ _id: { $in: ids } }, { projection: { rev: 1 } })
    .toArray()) {
    const known = state.docs.get(String(_id))
    if (known?.rev === rev) docs.set(String(_id), known)
    else stale.push(_id)
  }
  for (const doc of await db.docs
    .find({ _id: { $in: stale } }, { projection: { rev: 1, lines: 1 } })
    .toArray()) {
    // an archived doc has no lines in Mongo: docstore brings it back
    const { rev, lines } = doc.lines
      ? doc
      : await DocstoreManager.promises.getDoc(projectId, doc._id)
    const text = lines.join('\n')
    docs.set(String(doc._id), { rev, text, hash: hashText(text) })
  }
  state.docs = docs
  return docs
}

async function listProject(project, state) {
  const projectId = project._id
  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  const { docs, files, folders } =
    ProjectEntityHandler.getAllEntitiesFromProject(project)
  const root = docs.find(
    ({ doc }) => String(doc._id) === String(project.rootDoc_id)
  )
  const mainPdf = pdfOf(root?.path.slice(1))
  const held = docs.filter(({ path }) => mirrored(path.slice(1), mainPdf))
  const read = await docTexts(
    projectId,
    held.map(({ doc }) => doc._id),
    state
  )
  const side = {}
  const texts = new Map()
  const ids = new Map()
  for (const { path, doc } of held) {
    const { text, hash } = read.get(String(doc._id)) ?? {}
    if (text == null) continue
    side[path.slice(1)] = { type: 'doc', hash }
    texts.set(path.slice(1), text)
    ids.set(path.slice(1), doc._id)
    state.texts.set(hash, text)
  }
  for (const { path, file } of files) {
    if (mirrored(path.slice(1), mainPdf))
      side[path.slice(1)] = { type: 'file', hash: file.hash }
  }
  const empty = folders
    .filter(
      ({ path, folder }) =>
        path !== '/' &&
        !folder.docs?.length &&
        !folder.fileRefs?.length &&
        !folder.folders?.length
    )
    .map(({ path }) => path.slice(1))
  return { side: addDirs(side, empty), texts, ids, mainPdf }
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

// The disk's text with the editor's edits since `base` kept where they don't overlap the disk's.
// Without git: the disk's text.
async function mergeText(base, project, disk) {
  const dir = await fs.mkdtemp(Path.join(Settings.path.dumpFolder, 'merge-'))
  try {
    await Promise.all(
      Object.entries({ base, project, disk }).map(([name, text]) =>
        fs.writeFile(Path.join(dir, name), text)
      )
    )
    const merged = await git(dir, [
      'merge-file',
      '-p',
      '--theirs',
      'project',
      'base',
      'disk',
    ])
    return merged.stdout.toString('utf8')
  } catch (error) {
    logger.warn({ err: error }, 'folder sync: no merge, the file on disk wins')
    return disk
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

// ---- applying a plan ----

// the file is still as listed (`before`: its size and time, none: no file)
async function unchanged(abs, before) {
  const now = await fs.stat(abs).catch(() => null)
  return before
    ? now?.size === before.size && now.mtimeMs === before.mtime
    : !now
}

// A file is written whole: `write(path)` fills a temporary file beside it (a dot name, which no
// project holds), renamed onto it, so a crash or a program reading it never sees half a file. A
// read-only file is left alone. What it holds (`entry`, `like`) is remembered before the rename:
// the watcher doesn't take the write for another program's.
async function replaceFile(abs, write, entry, like) {
  const old = await fs.stat(abs).catch(() => null)
  if (old) await fs.access(abs, fs.constants.W_OK)
  await fs.mkdir(Path.dirname(abs), { recursive: true })
  const partial = Path.join(Path.dirname(abs), `.${Path.basename(abs)}.partial`)
  try {
    await write(partial)
    if (old) await fs.chmod(partial, old.mode)
    if (entry) await remember(abs, entry, like, partial)
    await fs.rename(partial, abs)
  } finally {
    await fs.rm(partial, { force: true })
  }
}

async function writeText(abs, text, before) {
  if (!(await unchanged(abs, before))) return false
  const like = cache.get(abs)?.like
  // Latin-1 can't hold every character: then UTF-8
  const encoding =
    like && (like.encoding !== 'latin1' || !/[^\x00-\xff]/.test(text))
      ? like.encoding
      : 'utf-8'
  const crlf = Boolean(like?.crlf)
  const bytes = Buffer.from(
    crlf ? text.replaceAll('\n', '\r\n') : text,
    encoding
  )
  await replaceFile(
    abs,
    path => fs.writeFile(path, bytes),
    { type: 'doc', hash: hashText(text) },
    { encoding, crlf }
  )
  return true
}

async function writeBlob(projectId, abs, hash, before) {
  if (!(await unchanged(abs, before))) return false
  await replaceFile(
    abs,
    async path => {
      const { stream } = await HistoryManager.promises.requestBlobWithProjectId(
        projectId,
        hash
      )
      await pipeline(stream, createWriteStream(path))
    },
    { type: 'file', hash }
  )
  return true
}

// Sets a doc to the disk's text, merged with what the editor typed since the base. The version
// check makes a keystroke that lands meanwhile retry the merge instead of being overwritten.
async function setDoc(run, path, text) {
  const { projectId, userId, state } = run
  const docId = run.project.ids.get(path)
  if (!docId) {
    await EditorController.promises.upsertDocWithPath(
      projectId,
      `/${path}`,
      text.split('\n'),
      SOURCE,
      userId
    )
    return text
  }
  const base =
    run.base[path]?.type === 'doc' ? state.texts.get(run.base[path].hash) : null
  for (let attempt = 1; ; attempt++) {
    const doc = await DocumentUpdaterHandler.promises.getDocument(
      projectId,
      docId,
      -1
    )
    const current = doc.lines.join('\n')
    const next =
      base == null || current === base
        ? text
        : await mergeText(base, current, text)
    if (next === current) return next
    try {
      await DocumentUpdaterHandler.promises.setDocument(
        projectId,
        docId,
        userId,
        next.split('\n'),
        SOURCE,
        false,
        doc.version
      )
      return next
    } catch (error) {
      if (error.response?.status !== 409 || attempt === 5) throw error
    }
  }
}

async function putInProject(run, path, abs) {
  const { projectId, userId, state } = run
  const stat = await fs.stat(abs).catch(() => null)
  if (!stat?.isFile()) return undefined
  const doc = textName(path, stat.size) ? readDoc(await fs.readFile(abs)) : null
  if (!doc) {
    await EditorController.promises.upsertFileWithPath(
      projectId,
      `/${path}`,
      abs,
      null,
      SOURCE,
      userId
    )
    return (await entryOf(abs, path, stat)).entry
  }
  const text = await setDoc(run, path, doc.text)
  state.texts.set(hashText(text), text)
  // the editor's edits kept in the merge go to the file too; a save since: the next run merges
  const before = { size: stat.size, mtime: stat.mtimeMs }
  if (text === doc.text || (await writeText(abs, text, before)))
    return { type: 'doc', hash: hashText(text) }
  state.texts.set(hashText(doc.text), doc.text)
  return { type: 'doc', hash: hashText(doc.text) }
}

// One action of the plan. Returns the entry both sides now hold (null: gone from both), or
// undefined when it was skipped (a file saved meanwhile: the next run sees it).
async function apply(run, { to, op, path, type, from }) {
  const { projectId, userId, folder } = run
  const abs = Path.join(folder, path)
  if (to === 'project') {
    if (op === 'move')
      return (await moveEntity(projectId, userId, from, path))
        ? run.base[from]
        : undefined
    if (op === 'delete') {
      await EditorController.promises.deleteEntityWithPath(
        projectId,
        `/${path}`,
        SOURCE,
        userId
      )
      return null
    }
    if (type !== 'dir') return await putInProject(run, path, abs)
    await EditorController.promises.mkdirp(projectId, `/${path}`, userId)
    return DIR
  }
  const before = run.disk.stats[path]
  if (op === 'move') {
    const old = Path.join(folder, from)
    if (!(await unchanged(old, run.disk.stats[from]))) return undefined
    if (!(await unchanged(abs, undefined))) return undefined
    await fs.mkdir(Path.dirname(abs), { recursive: true })
    await fs.rename(old, abs)
    cache.set(abs, cache.get(old))
    cache.delete(old)
    return run.base[from]
  }
  if (op === 'delete') {
    if (type === 'dir') {
      await fs.rmdir(abs).catch(() => {}) // still holding other files: kept
    } else {
      if (!(await unchanged(abs, before))) return undefined
      await fs.rm(abs, { force: true })
      cache.delete(abs)
    }
    return null
  }
  if (type === 'dir') {
    await fs.mkdir(abs, { recursive: true })
    return DIR
  }
  const entry = run.project.side[path]
  const written =
    type === 'doc'
      ? await writeText(abs, run.project.texts.get(path), before)
      : await writeBlob(projectId, abs, entry.hash, before)
  return written ? entry : undefined
}

// ---- reconciling ----

// per project: the queue of runs, the texts of its base docs by hash (for merges), its docs'
// texts and revs by id, an open project's folder and its watchers by folder, the pending trigger,
// the folder changes seen and how many of them a complete run took, the next retry's wait, the
// main document's PDF
const live = new Map()
function liveOf(projectId) {
  const id = String(projectId)
  if (!live.has(id)) {
    live.set(id, {
      tail: Promise.resolve(),
      queued: null,
      texts: new Map(),
      docs: new Map(),
      folder: null,
      watchers: new Map(),
      timer: null,
      first: 0,
      changes: 0,
      synced: 0,
      retry: 0,
      mainPdf: null,
    })
  }
  return live.get(id)
}

// one run at a time per project
function serialize(projectId, task) {
  const state = liveOf(projectId)
  const run = state.tail.then(task)
  state.tail = run.catch(() => {})
  return run
}

// false: an action failed or a path couldn't be read (sync tries again). A run that can't start
// (no folder, one side empty) isn't retried.
async function reconcile(projectId) {
  const link = await getLink(projectId)
  if (!link) return
  const project = await ProjectGetter.promises.getProject(projectId, {
    rootFolder: 1,
    rootDoc_id: 1,
    owner_ref: 1,
  })
  if (!project) return await forget(projectId) // deleted
  if (!(await isFolder(link.folder))) {
    return logger.warn(
      { projectId, folder: link.folder },
      'project folder missing'
    )
  }
  const state = liveOf(projectId)
  const listed = await listProject(project, state)
  state.mainPdf = listed.mainPdf
  const base = link.files
  const disk = await listDisk(
    link.folder,
    listed.mainPdf,
    Infinity,
    base,
    dir => watchDir(projectId, dir)
  )
  if (disk.unread.length)
    logger.warn(
      { projectId, unread: disk.unread },
      'folder sync: not readable, left as last synced'
    )
  // an emptied side is a folder swapped or unplugged, never a reason to delete the other
  const hasFiles = side => Object.values(side).some(e => e.type !== 'dir')
  if (hasFiles(base) && (!hasFiles(disk.side) || !hasFiles(listed.side))) {
    return logger.warn({ projectId }, 'folder sync stopped: one side is empty')
  }
  const run = {
    projectId,
    userId: project.owner_ref,
    folder: link.folder,
    base,
    state,
    project: listed,
    disk,
  }
  const done = []
  let failed = 0
  for (const action of plan(base, disk.side, listed.side)) {
    try {
      const entry = await apply(run, action)
      if (entry !== undefined) done.push({ ...action, entry })
    } catch (error) {
      failed++
      logger.warn({ err: error, projectId, action }, 'folder sync: not applied')
    }
  }
  const files = settle(base, disk.side, listed.side, done)
  const kept = new Set(Object.values(files).map(entry => entry.hash))
  for (const hash of state.texts.keys())
    if (!kept.has(hash)) state.texts.delete(hash)
  if (JSON.stringify(files) !== JSON.stringify(base))
    await saveLink(projectId, { ...link, files })
  if (done.some(action => action.to === 'project' && action.op !== 'put'))
    await ProjectRootDocManager.promises.ensureRootDocumentIsValid(projectId)
  return failed === 0 && disk.unread.length === 0
}

/**
 * Brings the project and its folder level (runs asked for while one waits share it). A run that
 * left something out (a locked file, a busy doc) is tried again 1, 2, 4 ... 30 s later.
 */
export function sync(projectId) {
  const state = liveOf(projectId)
  state.queued ??= serialize(projectId, async () => {
    state.queued = null
    const changes = state.changes // the folder changes seen so far: this run takes them
    let level = false
    try {
      level = (await reconcile(projectId)) !== false
    } finally {
      if (level) {
        state.synced = changes
        state.retry = 0
      } else {
        state.retry = Math.min(2 * state.retry || 1000, 30000)
        if (!state.timer) schedule(projectId, state.retry, state.retry)
      }
    }
  })
  return state.queued
}

/**
 * Before a compile: a change seen in the folder reaches the project first. The editor's edits
 * are in the project already, so a run they started is not waited for.
 */
export function settled(projectId) {
  const state = live.get(String(projectId))
  if (!state || state.synced === state.changes) return
  clearTimeout(state.timer)
  state.timer = null
  state.first = 0
  return sync(projectId).catch(error =>
    logger.warn({ err: error, projectId }, 'folder sync failed')
  )
}

/** Git sync: `during` changes the folder with nothing else writing it, then the project follows. */
export function withFolder(projectId, during) {
  return serialize(projectId, async () => {
    await reconcile(projectId)
    try {
      return await during()
    } finally {
      await reconcile(projectId).catch(error =>
        logger.warn({ err: error, projectId }, 'folder sync failed')
      )
    }
  })
}

/** The main document's PDF, as last reconciled (Git sync leaves it to the user's own commits). */
export const mainPdfOf = projectId =>
  live.get(String(projectId))?.mainPdf ?? null

// stops watching `dir` and the folders in it (by default: all)
function unwatch(projectId, dir = '') {
  const watchers = live.get(String(projectId))?.watchers
  for (const [at, watcher] of watchers ?? [])
    if (!dir || at === dir || at.startsWith(`${dir}/`)) {
      watcher.close()
      watchers.delete(at)
    }
}

async function forget(projectId) {
  unwatch(projectId)
  live.delete(String(projectId))
  await fs.rm(linkPath(projectId), { force: true })
}

// ---- triggers ----

function schedule(projectId, wait, max) {
  const state = liveOf(projectId)
  const now = Date.now()
  state.first ||= now
  clearTimeout(state.timer)
  state.timer = setTimeout(
    () => {
      state.first = 0
      state.timer = null
      sync(projectId).catch(error =>
        logger.warn({ err: error, projectId }, 'folder sync failed')
      )
    },
    Math.max(0, Math.min(wait, state.first + max - now))
  )
}

// a change seen in the folder: a run follows, and a compile waits for it (settled)
function folderChanged(projectId, wait) {
  liveOf(projectId).changes++
  schedule(projectId, wait, 1000)
}

// a change in the folder that the project may not have: not one of this module's own writes
async function noticed(projectId, path) {
  const state = liveOf(projectId)
  if (!managedPath(path)) return
  const abs = Path.join(state.folder, path)
  const stat = await fs.stat(abs).catch(() => null)
  if (stat?.isFile()) {
    const cached = cache.get(abs)
    if (!mirrored(path, state.mainPdf)) return
    if (cached?.size === stat.size && cached.mtime === stat.mtimeMs) return
  } else if (stat && !stat.isDirectory()) return
  folderChanged(projectId, 300)
}

// Linux: Node watches a tree file by file, by inode, so a file is lost once a save replaces it
// (renames a new file onto it, as many editors and this module's own writes do). There each
// folder is watched on its own, which follows its files by name. Elsewhere one watcher takes all.
const eachDir = process.platform === 'linux'

// An open project's folder `dir`, watched from before a run reads it. An event without a name
// (Windows: too many changes at once) or a failed watcher may hide changes: a run looks at the
// whole folder, and watches it again.
function watchDir(projectId, dir) {
  const state = liveOf(projectId)
  if (!state.folder || state.watchers.has(dir) || (dir && !eachDir)) return
  try {
    const watcher = watch(
      Path.join(state.folder, dir),
      { recursive: !eachDir },
      (event, name) => {
        if (!name) return folderChanged(projectId, 300)
        const path = Path.posix.join(dir, name.split(Path.sep).join('/'))
        unwatch(projectId, path) // a folder added, moved or deleted: the next run watches it anew
        noticed(projectId, path).catch(() => {})
      }
    )
    watcher.on('error', () => {
      watcher.close()
      if (state.watchers.get(dir) !== watcher) return // replaced already
      state.watchers.delete(dir)
      folderChanged(projectId, 1000)
    })
    state.watchers.set(dir, watcher)
  } catch (error) {
    logger.warn({ err: error, projectId, dir }, 'cannot watch the folder')
  }
}

// edits and structure changes made in the editor (doc-updater's applied updates, web's events)
const STRUCTURE = new Set([
  'reciveNewDoc',
  'reciveNewFile',
  'reciveNewFolder',
  'reciveEntityRename',
  'reciveEntityMove',
  'removeEntity',
  'rootDocUpdated',
])
function onEditorEvent(channel, message) {
  let event
  try {
    event = JSON.parse(message)
  } catch {
    return
  }
  const projectId =
    event.message === 'otUpdateApplied'
      ? event.project_id
      : STRUCTURE.has(event.message)
        ? event.room_id
        : null
  if (!live.get(String(projectId))?.folder) return
  if (event.op?.meta?.source === SOURCE) return
  schedule(projectId, 250, 1000)
}

// Quitting: the editors' last edits reach their folders. Never holds up quitting: the project
// keeps them, and the next open writes them.
async function flush() {
  const runs = [...live.entries()]
    .filter(([, state]) => state.folder)
    .map(([projectId, state]) => {
      clearTimeout(state.timer)
      state.timer = null
      return sync(projectId).catch(error =>
        logger.warn({ err: error, projectId }, 'folder sync failed')
      )
    })
  await Promise.race([
    Promise.all(runs),
    new Promise(resolve => setTimeout(resolve, 10000).unref()),
  ])
}

export async function start() {
  if (process.env.OVERLEAF_DESKTOP_SERVICE) registerCommands({ flush })
  const client = RedisWrapper.client('pubsub')
  client.on('message', onEditorEvent)
  await client.subscribe('editor-events')
}

// ---- entry points ----

/** A new project's folder: <projectsDir>/<name>, a name every system holds, numbered when taken. */
export async function newFolder(name) {
  let base =
    name
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/^[. ]+|[. ]+$/g, '')
      .slice(0, 80) || 'Project'
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base += '_'
  for (let n = 1; ; n++) {
    const folder = Path.join(
      Settings.path.projectsDir,
      n === 1 ? base : `${base} (${n})`
    )
    if (!(await fs.stat(folder).catch(() => null))) return folder
  }
}

/**
 * Opening a project: its folder is watched and brought level. A project without one gets a new
 * folder in the projects folder; one whose folder was deleted gets it back, from the project.
 */
export async function ensure(projectId) {
  liveOf(projectId).changes++ // the folder may have changed while the project was closed
  const link = await serialize(projectId, async () => {
    const link = await getLink(projectId)
    if (link && (await isFolder(link.folder))) return link
    // its drive isn't there: left alone
    if (link && !(await isFolder(Path.dirname(link.folder)))) return null
    const project = await ProjectGetter.promises.getProject(projectId, {
      name: 1,
    })
    if (!project) return null
    const folder = link?.folder ?? (await newFolder(project.name))
    await fs.mkdir(folder, { recursive: true })
    unwatch(projectId) // a watcher of the deleted folder sees nothing more
    const fresh = { ...link, folder, files: {} }
    await saveLink(projectId, fresh)
    return fresh
  })
  if (!link) return
  liveOf(projectId).folder = link.folder // its runs watch it
  await sync(projectId)
}

/**
 * Open folder, New project ▸ Existing folder: the project using the folder (see linkedProject),
 * or else a new project whose folder it stays, with `main` as its main document if that is one of
 * the candidates (else the likeliest). With `create` false: null and the candidates, likeliest
 * first (the dialog asks first). A new project's folder must hold a .tex file, a cloned
 * repository needn't (requireTex).
 */
export async function open(
  userId,
  path,
  { requireTex = true, create = true, main } = {}
) {
  const folder = await realPath(path)
  if (!(await isFolder(folder))) throw new FolderError('folder_not_found', path)
  const linked = await linkedProject(folder)
  if (linked) {
    await ensure(linked)
    return { projectId: linked }
  }
  const max = Settings.maxEntitiesPerProject
  const { side, stats } = await listDisk(folder, null, max)
  if (Object.keys(side).length > max)
    throw new FolderError('folder_has_too_many_files', max)
  const mtimes = Object.fromEntries(
    Object.entries(stats).map(([path, stat]) => [path, stat.mtime])
  )
  const { path: likeliest, candidates } =
    await ProjectRootDocManager.promises.findRootDocFileFromDirectory(
      folder,
      mtimes
    )
  if (!create) return { projectId: null, mains: candidates }
  if (!candidates.includes(main)) main = likeliest
  const project =
    await ProjectUploadManager.promises.createProjectFromDirectory(
      userId,
      Path.basename(folder),
      folder,
      {
        useTitle: false,
        requireTex,
        stripTopLevel: false,
        mtimes,
        main,
        keep: path => mirrored(path, pdfOf(main)),
      }
    )
  await saveLink(project._id, { folder, files: {} })
  // the project exists from here on: a failed first run is retried when it opens
  await ensure(project._id).catch(error =>
    logger.warn({ err: error, projectId: project._id }, 'folder sync failed')
  )
  return { projectId: project._id }
}

/**
 * Open folder ▸ an existing project takes a folder no project uses (its old folder stays where it
 * is). A folder holding files is the project from then on: the base is the project as it is, so
 * the project follows the folder and History keeps what that drops. Such a folder must hold a
 * .tex file, as a new project's does. An empty folder gets the project's files (an empty base).
 */
export async function attach(projectId, path) {
  const folder = await realPath(path)
  if (!(await isFolder(folder))) throw new FolderError('folder_not_found', path)
  if (await linkedProject(folder))
    throw new FolderError('folder_overlaps_project', folder)
  const { side } = await listDisk(folder, null, Settings.maxEntitiesPerProject)
  const held = Object.keys(side).filter(path => side[path].type !== 'dir')
  if (held.length && !held.some(path => /\.tex$/i.test(path)))
    throw new NoTexFileError()
  await serialize(projectId, async () => {
    const state = liveOf(projectId)
    const project = await ProjectGetter.promises.getProject(projectId, {
      rootFolder: 1,
      rootDoc_id: 1,
    })
    const files = held.length ? (await listProject(project, state)).side : {}
    unwatch(projectId) // the old folder's watchers would hold the new one's names
    await saveLink(projectId, { folder, files })
    state.folder = folder // a run before ensure's watches the new folder, not the old
  })
  await ensure(projectId)
  return { projectId }
}

/** File ▸ Show project folder: null when there is none (yet), or it is gone. */
export async function folderOf(projectId) {
  const folder = (await getLink(projectId))?.folder
  return folder && (await isFolder(folder)) ? folder : null
}

/**
 * After a compile: <main>.log, and <main>.pdf when one was built, next to the main document. A
 * PDF viewer holding the file (Windows) only costs this copy.
 */
export async function saveOutput(projectId, userId, compile) {
  const state = live.get(String(projectId))
  if (!state?.folder || !state.mainPdf) return
  const outputs = [
    ['output.log', state.mainPdf.replace(/\.pdf$/, '.log')],
    ['output.pdf', state.mainPdf],
  ]
  for (const [name, path] of outputs) {
    const output = compile.outputFiles?.find(file => file.path === name)
    if (!output) continue
    try {
      await replaceFile(Path.join(state.folder, path), async partial => {
        const stream = await ClsiManager.promises.getOutputFileStream(
          projectId,
          userId,
          compile.clsiServerId,
          output.build ?? compile.buildId,
          name
        )
        await pipeline(stream, createWriteStream(partial))
      })
    } catch (error) {
      logger.warn({ err: error, projectId, path }, 'compile output not saved')
    }
  }
}

export default {
  mirrored,
  getLink,
  updateLink,
  sync,
  settled,
  withFolder,
  mainPdfOf,
  start,
  ensure,
  newFolder,
  open,
  attach,
  folderOf,
  saveOutput,
}
