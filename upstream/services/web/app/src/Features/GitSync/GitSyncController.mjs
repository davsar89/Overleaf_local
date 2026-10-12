// Desktop: the Git sync routes (GitSyncManager) and File ▸ Show project folder. Slow operations
// (clone, open linked, sync, switch branch, test connection) run as jobs: the POST answers
// { jobId } at once and GET /git/job/:id gives the phase, then the result or the error; one job
// per project (or per user for a new project) at a time.
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import Path from 'node:path'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import { z, parseReq } from '../../infrastructure/Validation.mjs'
import SessionManager from '../Authentication/SessionManager.mjs'
import { InvalidZipFileError } from '../Uploads/ArchiveErrors.mjs'
import { GitError } from './GitRunner.mjs'
import * as GitSyncManager from './GitSyncManager.mjs'

const jobs = new Map()

// an error as the dialogs show it: a locale key and git's own lines
function describe(error) {
  if (error instanceof GitError) {
    return {
      key: `git_error_${error.code}`,
      detail: error.detail,
      committed: error.committed,
    }
  }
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
  run(job, userId)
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

const folderSchema = z.object({ body: z.object({ path: folder }) })
async function folderInfo(req, res) {
  const { body } = parseReq(req, folderSchema)
  res.json({ info: await GitSyncManager.folderInfo(body.path) })
}
function openLinked(req, res) {
  const { body } = parseReq(req, folderSchema)
  const userId = SessionManager.getLoggedInUserId(req.session)
  startJob(req, res, `new:${userId}`, () =>
    GitSyncManager.openLinked(userId, body.path)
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
    action: z.enum([
      'sync',
      'follow',
      'switch',
      'test',
      'setup',
      'remote',
      'unlink',
    ]),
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
    case 'follow':
      return startJob(req, res, projectId, (job, userId) =>
        GitSyncManager.followBranch(projectId, userId)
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
  const userId = SessionManager.getLoggedInUserId(req.session)
  const found = await GitSyncManager.projectFolder(
    req.params.Project_id,
    userId
  )
  if (!found)
    return res.status(404).json({ key: 'project_folder_not_compiled' })
  const opener =
    process.platform === 'win32'
      ? Path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe')
      : 'xdg-open'
  spawn(opener, [found.path], { detached: true, stdio: 'ignore' })
    .on('error', err =>
      logger.warn({ err }, 'could not open the project folder')
    )
    .unref()
  res.json(found)
}

export default {
  clone,
  folderInfo: expressify(folderInfo),
  openLinked,
  getJob,
  getInfo: expressify(getInfo),
  action: expressify(action),
  showFolder: expressify(showFolder),
}
