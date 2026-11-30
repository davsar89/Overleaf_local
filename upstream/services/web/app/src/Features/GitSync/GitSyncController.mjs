// Desktop: the Git sync routes (GitSyncManager), Open folder and File ▸ Show project folder
// (FolderLink). Slow operations (open or take a folder, clone, sync, switch branch, test
// connection) run as jobs: the POST answers { jobId } at once and GET /git/job/:id gives the
// phase, then the result or the error; one job per project (or per user for a new project) at a
// time.
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import Path from 'node:path'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import { z, parseReq } from '../../infrastructure/Validation.mjs'
import SessionManager from '../Authentication/SessionManager.mjs'
import { InvalidZipFileError } from '../Uploads/ArchiveErrors.mjs'
import { GitError, publicKeys } from './GitRunner.mjs'
import * as GitSyncManager from './GitSyncManager.mjs'
import FolderLinkManager, {
  FolderError,
} from '../FolderLink/FolderLinkManager.mjs'

const jobs = new Map()
// background checks in flight, per project: they fetch, so a job of the project waits for its check
const checks = new Map()

// an error as the dialogs show it: a locale key and git's own lines
function describe(error) {
  if (error instanceof GitError) {
    // git said something no reason matches: keep it for diagnosis (its URLs are redacted)
    if (error.code === 'failed') logger.warn({ err: error }, 'git sync failed')
    return {
      key: `git_error_${error.code}`,
      detail: error.detail,
      committed: error.committed,
    }
  }
  if (error instanceof FolderError)
    return { key: error.key, detail: error.detail }
  if (error instanceof InvalidZipFileError)
    return { key: error.message, detail: '' }
  logger.warn({ err: error }, 'git sync failed')
  return { key: 'git_error_failed', detail: error.message }
}

const running = key =>
  [...jobs.values()].some(job => job.key === key && !job.done)
const busy = res => res.status(409).json({ key: 'git_error_busy', detail: '' })

function startJob(req, res, key, run) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  if (running(key)) return busy(res)
  const job = {
    id: crypto.randomUUID(),
    key,
    userId,
    phase: null,
    percent: null,
    done: false,
  }
  jobs.set(job.id, job)
  Promise.resolve(checks.get(key))
    .catch(() => {})
    .then(() => run(job, userId))
    .then(
      result => (job.result = result),
      error => (job.error = describe(error))
    )
    .finally(() => {
      job.done = true
      setTimeout(() => jobs.delete(job.id), 10 * 60 * 1000).unref()
    })
  res.json({ jobId: job.id })
}

function getJob(req, res) {
  const job = jobs.get(req.params.id)
  if (!job || job.userId !== SessionManager.getLoggedInUserId(req.session)) {
    return res.sendStatus(404)
  }
  const { phase, percent, done, result, error } = job
  res.json({ phase, percent, done, result, error })
}

// the background check: { count, commits, remote }, { busy } during a job, or { error }; requests
// made while one runs share it
async function incoming(req, res) {
  const projectId = req.params.Project_id
  if (running(projectId)) return res.json({ busy: true })
  let check = checks.get(projectId)
  if (!check) {
    check = GitSyncManager.incoming(projectId).finally(() =>
      checks.delete(projectId)
    )
    checks.set(projectId, check)
  }
  try {
    res.json(await check)
  } catch (error) {
    res.json({ error: describe(error) })
  }
}

// the sign-in help: the public halves of the user's SSH keys, to copy to a Git host
async function sshKeys(req, res) {
  res.json({ keys: await publicKeys() })
}

const url = z.string().min(1).max(2048)
const folder = z.string().min(1).max(4096)

const cloneSchema = z.object({
  body: z.object({ url, branch: z.string().max(255).optional() }),
})
function clone(req, res) {
  const { body } = parseReq(req, cloneSchema)
  const userId = SessionManager.getLoggedInUserId(req.session)
  startJob(req, res, `new:${userId}`, job =>
    GitSyncManager.clone(
      userId,
      body.url.trim(),
      body.branch?.trim(),
      percent => {
        job.percent = percent
      }
    )
  )
}

// create: false: a folder no project uses gives { projectId: null, mains } (the dialog asks
// first); main: the new project's main document, one of those
const folderSchema = z.object({
  body: z.object({
    path: folder,
    create: z.boolean().optional(),
    main: folder.optional(),
  }),
})
function openFolder(req, res) {
  const { body } = parseReq(req, folderSchema)
  const userId = SessionManager.getLoggedInUserId(req.session)
  startJob(req, res, `new:${userId}`, () =>
    FolderLinkManager.open(userId, body.path.trim(), {
      create: body.create !== false,
      main: body.main,
    })
  )
}

// Open folder ▸ an existing project takes the folder
const useFolderSchema = z.object({
  params: z.object({ Project_id: z.string() }),
  body: z.object({ path: folder }),
})
function useFolder(req, res) {
  const { params, body } = parseReq(req, useFolderSchema)
  startJob(req, res, params.Project_id, () =>
    FolderLinkManager.attach(params.Project_id, body.path.trim())
  )
}

async function getInfo(req, res) {
  try {
    res.json(
      await GitSyncManager.info(
        req.params.Project_id,
        req.query.summary === '1'
      )
    )
  } catch (error) {
    res.status(500).json(describe(error))
  }
}

const actionSchema = z.object({
  params: z.object({
    Project_id: z.string(),
    action: z.enum(['sync', 'switch', 'test', 'setup', 'remote', 'unlink']),
  }),
  body: z.object({
    message: z.string().max(10000).optional(),
    resolve: z.enum(['mine', 'theirs']).optional(),
    allowUnrelated: z.boolean().optional(),
    branch: z.string().max(255).optional(),
    name: z.string().max(255).optional(),
    url: url.optional(),
  }),
})
async function action(req, res) {
  const { params, body } = parseReq(req, actionSchema)
  const projectId = params.Project_id
  const phase = job => name => (job.phase = name)
  switch (params.action) {
    case 'sync':
      return startJob(req, res, projectId, (job, userId) =>
        GitSyncManager.sync(projectId, userId, body, phase(job))
      )
    case 'switch':
      return startJob(req, res, projectId, (job, userId) =>
        GitSyncManager.switchBranch(
          projectId,
          userId,
          body.branch ?? '',
          phase(job)
        )
      )
    case 'test':
      return startJob(req, res, projectId, () =>
        GitSyncManager.testRemote(projectId)
      )
  }
  // not during a sync: it would write the link back, or push to the old remote
  if (running(projectId)) return busy(res)
  try {
    if (params.action === 'setup')
      await GitSyncManager.setUp(projectId, body.url?.trim())
    if (params.action === 'remote') {
      await GitSyncManager.setRemote(
        projectId,
        body.name || 'origin',
        body.url?.trim()
      )
    }
    if (params.action === 'unlink') await GitSyncManager.unlink(projectId)
    res.json({ ok: true })
  } catch (error) {
    res.status(422).json(describe(error))
  }
}

// The server runs on the user's computer: it opens the folder in the file manager itself, so a
// page can only ever open this project's folder.
async function showFolder(req, res) {
  const path = await FolderLinkManager.folderOf(req.params.Project_id)
  if (!path) return res.status(404).json({ key: 'project_folder_missing' })
  const opener =
    process.platform === 'win32'
      ? Path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe')
      : 'xdg-open'
  spawn(opener, [path], { detached: true, stdio: 'ignore' })
    .on('error', err =>
      logger.warn({ err }, 'could not open the project folder')
    )
    .unref()
  res.json({ path })
}

export default {
  clone,
  openFolder,
  useFolder,
  getJob,
  getInfo: expressify(getInfo),
  incoming: expressify(incoming),
  sshKeys: expressify(sshKeys),
  action: expressify(action),
  showFolder: expressify(showFolder),
}
