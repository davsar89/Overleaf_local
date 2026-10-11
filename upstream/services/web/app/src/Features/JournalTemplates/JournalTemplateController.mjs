// @ts-check

import fs from 'node:fs/promises'
import Path from 'node:path'
import settings from '@overleaf/settings'
import { expressify } from '@overleaf/promise-utils'
import {
  fetchJson,
  fetchNothing,
  fetchString,
  RequestFailedError,
} from '@overleaf/fetch-utils'
import { z, zz, parseReq } from '../../infrastructure/Validation.mjs'
/** @type {any} */
import SessionManager from '../Authentication/SessionManager.mjs'
/** @type {any} */
import ProjectGetter from '../Project/ProjectGetter.mjs'
/** @type {any} */
import ProjectEntityHandler from '../Project/ProjectEntityHandler.mjs'
/** @type {any} */
import ProjectLocator from '../Project/ProjectLocator.mjs'
/** @type {any} */
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
/** @type {any} */
import EditorController from '../Editor/EditorController.mjs'
import Errors from '../Errors/Errors.js'
import {
  AGU_JOURNALS,
  TEMPLATES,
  TemplateError,
  convertDocument,
  detectTemplate,
} from './JournalTemplateConverter.mjs'

// The editor shows no "updated externally" popup for this source
// (editor-manager-context.tsx).
const SOURCE = 'journal-template'
// Every switch first labels the version before it in History; these labels
// are the undo stack that revert pops.
const LABEL_PREFIX = 'Template change: '
const TEMPLATE_DIR = Path.join(
  import.meta.dirname,
  '../../../templates/journal-templates'
)
const NO_ROOT_DOC =
  'Choose a main document first: File → Settings → Compiler → Main document.'

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {{id: string, comment: string, version: number, created_at: string}} Label
 */

const projectSchema = z.object({
  params: z.object({ Project_id: zz.objectId() }),
})

const switchSchema = z.object({
  params: z.object({ Project_id: zz.objectId() }),
  body: z
    .object({
      template: z.enum(['article', 'agu']),
      journal: z
        .string()
        .refine(journal => AGU_JOURNALS.includes(journal))
        .optional(),
    })
    .refine(body => body.template !== 'agu' || body.journal, {
      message: 'an AGU journal is required',
    }),
})

const revertSchema = z.object({
  params: z.object({ Project_id: zz.objectId() }),
  body: z.object({ labelId: zz.objectId() }),
})

/** @param {string} projectId */
async function getRootDoc(projectId) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    rootDoc_id: 1,
  })
  if (!project?.rootDoc_id) return null
  const path =
    await ProjectEntityHandler.promises.getDocPathByProjectIdAndDocId(
      projectId,
      project.rootDoc_id
    )
  const { lines } = await DocumentUpdaterHandler.promises.getDocument(
    projectId,
    project.rootDoc_id,
    -1
  )
  // History paths have no leading slash
  return { id: project.rootDoc_id, path: path.slice(1), text: lines.join('\n') }
}

/**
 * This feature's labels, newest first.
 * @param {string} projectId
 * @returns {Promise<Label[]>}
 */
async function getTemplateLabels(projectId) {
  /** @type {Label[]} */
  const labels = await fetchJson(
    `${settings.apis.project_history.url}/project/${projectId}/labels`
  )
  return labels
    .filter(label => label.comment.startsWith(LABEL_PREFIX))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

/** @param {Label | undefined} label */
function formatLabel(label) {
  return label
    ? {
        id: label.id,
        description: label.comment.slice(LABEL_PREFIX.length),
        createdAt: label.created_at,
      }
    : null
}

/** @param {ReturnType<typeof detectTemplate>} detected */
function describe({ template, documentClass, journal }) {
  if (template === 'agu') {
    return journal ? `${TEMPLATES.agu.name} (${journal})` : TEMPLATES.agu.name
  }
  return template === 'article' ? TEMPLATES.article.name : `${documentClass}`
}

/**
 * @param {string} projectId
 * @param {string} path
 */
async function projectHasPath(projectId, path) {
  try {
    await ProjectLocator.promises.findElementByPath({
      project_id: projectId,
      path,
    })
    return true
  } catch (err) {
    if (err instanceof Errors.NotFoundError) return false
    throw err
  }
}

/**
 * The main document's template, the journals and the newest switch to revert.
 * @param {Request} req
 * @param {Response} res
 */
async function getState(req, res) {
  const { params } = parseReq(req, projectSchema)
  const projectId = params.Project_id
  const [doc, labels] = await Promise.all([
    getRootDoc(projectId),
    getTemplateLabels(projectId),
  ])
  res.json({
    rootDocPath: doc?.path ?? null,
    current: doc ? detectTemplate(doc.text) : null,
    journals: AGU_JOURNALS,
    lastChange: formatLabel(labels[0]),
  })
}

/**
 * Converts the main document to another template or AGU journal, after
 * labelling the version before it in History.
 * @param {Request} req
 * @param {Response} res
 */
async function switchTemplate(req, res) {
  const { params, body } = parseReq(req, switchSchema)
  const projectId = params.Project_id
  const userId = SessionManager.getLoggedInUserId(req.session)
  const doc = await getRootDoc(projectId)
  if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })
  let result
  try {
    result = convertDocument(doc.text, body)
  } catch (err) {
    if (err instanceof TemplateError) {
      return res.status(422).json({ message: err.message })
    }
    throw err
  }
  if (result.text === doc.text) {
    return res.json({ unchanged: true, changes: [], warnings: [] })
  }

  // The revert point comes first: if it cannot be made, nothing changes.
  // /version processes the queued updates, so it includes the latest edits.
  const historyUrl = `${settings.apis.project_history.url}/project/${projectId}`
  const { version } = await fetchJson(`${historyUrl}/version`)
  const [from, to] = [doc.text, result.text].map(text =>
    describe(detectTemplate(text))
  )
  const label = await fetchJson(`${historyUrl}/labels`, {
    method: 'POST',
    json: {
      // the same template and journal: only the fix block was added
      comment: `${LABEL_PREFIX}${from === to ? `${to}: ${result.changes.join('; ')}` : `${from} → ${to}`}`,
      version,
      user_id: userId,
    },
  })

  // The class and package files go next to the main document, where latexmk
  // -cd makes TeX look; a file the project already has there is kept.
  const folder = Path.posix.dirname(`/${doc.path}`)
  const added = []
  const kept = []
  for (const name of TEMPLATES[body.template].files) {
    const path = Path.posix.join(folder, name)
    if (await projectHasPath(projectId, path)) {
      kept.push(name)
      continue
    }
    const text = await fs.readFile(
      Path.join(TEMPLATE_DIR, body.template, name),
      'utf8'
    )
    await EditorController.promises.upsertDocWithPath(
      projectId,
      path,
      text.split('\n'),
      SOURCE,
      userId
    )
    added.push(name)
  }

  // ponytail: the document is read above and replaced here, two calls apart;
  // an edit landing in between is overwritten. Fine for a single-user app with
  // the dialog open; a version-checked setDocument would close the gap.
  // trackChanges false: the switch never becomes a tracked change.
  await DocumentUpdaterHandler.promises.setDocument(
    projectId,
    doc.id,
    userId,
    result.text.split('\n'),
    SOURCE,
    false
  )

  const changes = [...result.changes]
  if (added.length) changes.push(`Added ${added.join(' and ')}`)
  if (kept.length) changes.push(`Kept the project's own ${kept.join(' and ')}`)
  res.json({
    changes,
    warnings: result.warnings,
    lastChange: formatLabel(label),
  })
}

/**
 * Restores the main document to its text at a template change's label, then
 * removes the label, so the next revert reaches the change before it. Added
 * class and package files stay.
 * @param {Request} req
 * @param {Response} res
 */
async function revert(req, res) {
  const { params, body } = parseReq(req, revertSchema)
  const projectId = params.Project_id
  const userId = SessionManager.getLoggedInUserId(req.session)
  const label = (await getTemplateLabels(projectId)).find(
    label => label.id === body.labelId
  )
  if (!label) {
    return res
      .status(404)
      .json({ message: 'That template change is no longer in History.' })
  }
  const doc = await getRootDoc(projectId)
  if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })

  const historyUrl = `${settings.apis.project_history.url}/project/${projectId}`
  let text
  try {
    text = await fetchString(
      `${historyUrl}/version/${label.version}/${encodeURIComponent(doc.path)}`
    )
  } catch (err) {
    if (err instanceof RequestFailedError && err.response.status === 404) {
      return res.status(409).json({
        message: `${doc.path} did not exist at that change; restore the main document from History instead.`,
      })
    }
    throw err
  }
  await DocumentUpdaterHandler.promises.setDocument(
    projectId,
    doc.id,
    userId,
    text.split('\n'),
    SOURCE,
    false
  )
  await fetchNothing(`${historyUrl}/labels/${label.id}`, { method: 'DELETE' })
  const labels = await getTemplateLabels(projectId)
  res.json({
    reverted: label.comment.slice(LABEL_PREFIX.length),
    lastChange: formatLabel(labels[0]),
  })
}

export default {
  getState: expressify(getState),
  switchTemplate: expressify(switchTemplate),
  revert: expressify(revert),
}
