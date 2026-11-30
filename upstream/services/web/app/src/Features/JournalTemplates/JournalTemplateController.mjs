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
import CompileManager from '../Compile/CompileManager.mjs'
import {
  AGU_JOURNALS,
  TEMPLATES,
  TemplateError,
  convertDocument,
  detectTemplate,
  freeFormAuthors,
  inlineBibliography,
  lineNumbers,
  setLineNumbers,
  templateFileName,
} from './JournalTemplateConverter.mjs'
import { listProblem, readAuthors, renderAuthors } from './AuthorList.mjs'

// The editor shows no "updated externally" popup for this source
// (editor-manager-context.tsx).
const SOURCE = 'journal-template'
// A switch that overwrites a document first labels the version before it in
// History, naming the file at the end ("... [main_agu.tex]"); these labels are
// the undo stack that revert pops.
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
      template: z.enum(['article', 'agu', 'gmd', 'acp']),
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

const exportSchema = z.object({
  params: z.object({ Project_id: zz.objectId() }),
  body: z.object({ bbl: z.string() }),
})

const lineNumbersSchema = z.object({
  params: z.object({ Project_id: zz.objectId() }),
  body: z.object({ on: z.boolean() }),
})

// An author list (AuthorList.mjs) from Tools > Authors and affiliations, with
// the block it was read from; listProblem checks what it says
const authorsSchema = z.object({
  params: z.object({ Project_id: zz.objectId() }),
  body: z.object({
    block: z.string(),
    list: z.object({
      authors: z.array(
        z.object({
          name: z.array(z.string()),
          notes: z.string(),
          affiliations: z.array(z.number().int().min(0)),
          email: z.string(),
          emailNote: z.string(),
          deceased: z.string().optional(),
          equal: z.number().int().optional(),
        })
      ),
      affiliations: z.array(z.string()),
    }),
  }),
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
  return {
    id: project.rootDoc_id,
    path: path.slice(1),
    text: lines.join('\n'),
  }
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

/** The file a label names, or null for labels made before they named one. */
function labelPath(/** @type {Label} */ label) {
  const at = label.comment.lastIndexOf(' [')
  return at !== -1 && label.comment.endsWith(']')
    ? label.comment.slice(at + 2, -1)
    : null
}

/** @param {ReturnType<typeof detectTemplate>} detected */
function describe({ template, documentClass, journal }) {
  if (template === 'gmd' || template === 'acp') return TEMPLATES[template].name
  if (template === 'agu') {
    const notes = [
      journal,
      documentClass !== 'agujournal2019' && `${documentClass} class`,
    ].filter(Boolean)
    return notes.length
      ? `${TEMPLATES.agu.name} (${notes.join(', ')})`
      : TEMPLATES.agu.name
  }
  return documentClass === 'article'
    ? TEMPLATES.article.name
    : `${documentClass}`
}

/**
 * The doc, file or folder at a path (matched as ProjectLocator does, ignoring
 * case, so main_AGU.tex is found for main_agu.tex), or null.
 * @param {string} projectId
 * @param {string} path
 * @returns {Promise<{id: string, type: 'doc'|'file'|'folder'} | null>}
 */
async function findEntity(projectId, path) {
  try {
    const { element, type } = await ProjectLocator.promises.findElementByPath({
      project_id: projectId,
      path,
    })
    return { id: element._id.toString(), type }
  } catch (err) {
    if (err instanceof Errors.NotFoundError) return null
    throw err
  }
}

/**
 * Where a switch of the main document to `template` writes: main_agu.tex
 * next to main.tex, or the document itself when that is it already.
 * @param {string} projectId
 * @param {{id: string, path: string}} doc
 * @param {'agu'|'article'|'gmd'|'acp'} template
 */
async function findTarget(projectId, doc, template) {
  const path = templateFileName(doc.path, template)
  const entity = await findEntity(projectId, `/${path}`)
  return entity?.id === doc.id.toString()
    ? { path: doc.path, entity, inPlace: true }
    : { path, entity, inPlace: false }
}

/**
 * The main document's template, where each switch would write, what an AGU
 * document lacks or does differently from AGU's template, the journals and the
 * newest change to revert.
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
  const current = doc ? detectTemplate(doc.text) : null
  /** @type {Record<string, {path: string, exists: boolean, inPlace: boolean}>} */
  const targets = {}
  if (doc) {
    for (const template of /** @type {const} */ ([
      'agu',
      'article',
      'gmd',
      'acp',
    ])) {
      const { path, entity, inPlace } = await findTarget(
        projectId,
        doc,
        template
      )
      targets[template] = { path, exists: entity != null, inPlace }
    }
  }
  let corrections = null
  let warnings = []
  if (
    doc &&
    current?.template &&
    (current.template !== 'agu' || current.journal)
  ) {
    try {
      const result = convertDocument(doc.text, {
        template: current.template,
        journal: current.journal ?? undefined,
      })
      corrections = result.changes
      warnings = result.warnings
      for (const name of TEMPLATES[current.template].files) {
        if (
          !(await findEntity(
            projectId,
            Path.posix.join('/', Path.posix.dirname(doc.path), name)
          ))
        )
          corrections.push(`Add missing ${name}`)
      }
    } catch (err) {
      if (!(err instanceof TemplateError)) throw err
    }
  }
  res.json({
    rootDocPath: doc?.path ?? null,
    current,
    targets: doc ? targets : null,
    corrections,
    warnings,
    journals: AGU_JOURNALS,
    lastChange: formatLabel(labels[0]),
  })
}

/**
 * Converts the main document to another template or AGU journal. The result
 * goes to main_agu.tex (main_article.tex) next to it, which becomes the main
 * document, so the original stays as it is; a document named so already is
 * edited in place. A document that is overwritten is first labelled in
 * History.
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
  const unchangedText = result.text === doc.text
  const { path, entity, inPlace } = unchangedText
    ? {
        path: doc.path,
        entity: { id: doc.id.toString(), type: 'doc' },
        inPlace: true,
      }
    : await findTarget(projectId, doc, body.template)
  if (entity && entity.type !== 'doc') {
    return res.status(409).json({
      message: `The project already has a ${entity.type === 'file' ? 'file' : 'folder'} named ${path}; rename it, then switch again.`,
    })
  }

  // Bibliography aux files from another class can fail before BibTeX gets a
  // chance to rebuild them (apacite versus natbib). Use the existing clean path.
  if (!unchangedText)
    await CompileManager.promises.deleteAuxFiles(
      projectId,
      settings.disablePerUserCompiles ? null : userId
    )

  // The revert point comes first: if it cannot be made, nothing changes.
  // /version processes the queued updates, so it includes the latest edits.
  if (entity && !unchangedText) {
    const historyUrl = `${settings.apis.project_history.url}/project/${projectId}`
    const { version } = await fetchJson(`${historyUrl}/version`)
    const [from, to] = [doc.text, result.text].map(text =>
      describe(detectTemplate(text))
    )
    await fetchJson(`${historyUrl}/labels`, {
      method: 'POST',
      json: {
        // the same template and journal: only corrections
        comment: `${LABEL_PREFIX}${from === to ? `${to}: ${result.changes.join('; ')}` : `${from} → ${to}`} [${path}]`,
        version,
        user_id: userId,
      },
    })
  }

  // The class and package files go next to the document, where latexmk -cd
  // makes TeX look; a file the project already has there is kept.
  const folder = Path.posix.dirname(`/${path}`)
  const added = []
  const kept = []
  for (const name of TEMPLATES[body.template].files) {
    const filePath = Path.posix.join(folder, name)
    if (await findEntity(projectId, filePath)) {
      kept.push(name)
      continue
    }
    const text = await fs.readFile(
      Path.join(
        TEMPLATE_DIR,
        body.template === 'gmd' || body.template === 'acp'
          ? 'copernicus'
          : body.template,
        name
      ),
      'utf8'
    )
    await EditorController.promises.upsertDocWithPath(
      projectId,
      filePath,
      text.split('\n'),
      SOURCE,
      userId
    )
    added.push(name)
  }

  if (unchangedText) {
    if (!added.length)
      return res.json({
        unchanged: true,
        changes: [],
        warnings: result.warnings,
      })
    return res.json({
      changes: [
        `Added ${added.join(' and ')}`,
        ...(kept.length
          ? [`Kept the project's own ${kept.join(' and ')}`]
          : []),
      ],
      warnings: result.warnings,
      path: doc.path,
      docId: doc.id,
      created: false,
      previous: null,
    })
  }

  // ponytail: the document is read above and written here, a few calls apart;
  // an edit landing in between is overwritten. Fine for a single-user app with
  // the dialog open; a version-checked setDocument would close the gap.
  // trackChanges false: the switch never becomes a tracked change.
  const lines = result.text.split('\n')
  let docId = entity?.id
  if (docId) {
    await DocumentUpdaterHandler.promises.setDocument(
      projectId,
      docId,
      userId,
      lines,
      SOURCE,
      false
    )
  } else {
    const created = await EditorController.promises.upsertDocWithPath(
      projectId,
      `/${path}`,
      lines,
      SOURCE,
      userId
    )
    docId = created.doc._id.toString()
  }
  // emits rootDocUpdated, which moves the editor's main document too
  if (!inPlace) await EditorController.promises.setRootDoc(projectId, docId)

  const changes = [...result.changes]
  if (added.length) changes.push(`Added ${added.join(' and ')}`)
  if (kept.length) changes.push(`Kept the project's own ${kept.join(' and ')}`)
  res.json({
    changes,
    warnings: result.warnings,
    path,
    docId,
    created: !entity,
    previous: inPlace ? null : doc.path,
  })
}

/**
 * Restores the document a template change overwrote to its text at that
 * change's label, then removes the label, so the next revert reaches the
 * change before it. Added files, and the main document setting, stay.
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
  // labels made before they named their file changed the main document
  let path = labelPath(label)
  let entity = path && (await findEntity(projectId, `/${path}`))
  if (!path) {
    const doc = await getRootDoc(projectId)
    if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })
    path = doc.path
    entity = { id: doc.id.toString(), type: 'doc' }
  }
  if (!entity || entity.type !== 'doc') {
    return res.status(409).json({
      message: `${path} is no longer in the project; restore it from History instead.`,
    })
  }

  const historyUrl = `${settings.apis.project_history.url}/project/${projectId}`
  let text
  try {
    text = await fetchString(
      `${historyUrl}/version/${label.version}/${encodeURIComponent(path)}`
    )
  } catch (err) {
    if (err instanceof RequestFailedError && err.response.status === 404) {
      return res.status(409).json({
        message: `${path} did not exist at that change; restore it from History instead.`,
      })
    }
    throw err
  }
  await CompileManager.promises.deleteAuxFiles(
    projectId,
    settings.disablePerUserCompiles ? null : userId
  )
  await DocumentUpdaterHandler.promises.setDocument(
    projectId,
    entity.id,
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

/**
 * Writes main_submit.tex next to the main document: the main document with the
 * last compile's bibliography (.bbl, sent by the editor) written in, for a
 * journal that takes one .tex file. The main document keeps \bibliography; an
 * identical export is reused; a different existing file is preserved.
 * @param {Request} req
 * @param {Response} res
 */
async function exportInlineBibliography(req, res) {
  const { params, body } = parseReq(req, exportSchema)
  const projectId = params.Project_id
  const doc = await getRootDoc(projectId)
  if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })
  let text
  try {
    text = inlineBibliography(doc.text, body.bbl)
  } catch (err) {
    if (err instanceof TemplateError) {
      return res.status(422).json({ message: err.message })
    }
    throw err
  }
  const path = doc.path.replace(/(\.[^./]*)?$/, '_submit$1')
  const existing = await findEntity(projectId, `/${path}`)
  if (existing) {
    if (existing.type === 'doc') {
      const { lines } = await DocumentUpdaterHandler.promises.getDocument(
        projectId,
        existing.id,
        -1
      )
      if (lines.join('\n') === text)
        return res.json({ path, docId: existing.id })
    }
    return res.status(409).json({
      message: `The project already has a different file or folder named ${path}; rename it before exporting again. Nothing was overwritten.`,
    })
  }
  const { doc: written } = await EditorController.promises.upsertDocWithPath(
    projectId,
    `/${path}`,
    text.split('\n'),
    SOURCE,
    SessionManager.getLoggedInUserId(req.session)
  )
  res.json({ path, docId: written._id.toString() })
}

/**
 * Whether a document numbers its lines, or null when its class has no switch (no \documentclass)
 * @param {string} text
 */
function numbered(text) {
  try {
    return lineNumbers(text)
  } catch (err) {
    if (err instanceof TemplateError) return null
    throw err
  }
}

/**
 * Whether the main document numbers its lines (Format > Line numbers in PDF): `{on}`, null
 * without a main document or a class to switch.
 * @param {Request} req
 * @param {Response} res
 */
async function getLineNumbersOf(req, res) {
  const { params } = parseReq(req, projectSchema)
  const doc = await getRootDoc(params.Project_id)
  res.json({ on: doc && numbered(doc.text) })
}

/**
 * Turns the main document's line numbers on or off, and answers what it now says
 * @param {Request} req
 * @param {Response} res
 */
async function setLineNumbersOf(req, res) {
  const { params, body } = parseReq(req, lineNumbersSchema)
  const projectId = params.Project_id
  const doc = await getRootDoc(projectId)
  if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })
  let result
  try {
    result = setLineNumbers(doc.text, body.on)
  } catch (err) {
    if (err instanceof TemplateError)
      return res.status(422).json({ message: err.message })
    throw err
  }
  if (result.change)
    await DocumentUpdaterHandler.promises.setDocument(
      projectId,
      doc.id,
      SessionManager.getLoggedInUserId(req.session),
      result.text.split('\n'),
      SOURCE,
      false
    )
  res.json({ on: numbered(result.text) })
}

/**
 * The main document's authors and affiliations (AuthorList.mjs), for Tools >
 * Authors and affiliations; a free-form article's as the converter reads them.
 * @param {Request} req
 * @param {Response} res
 */
async function getAuthors(req, res) {
  const { params } = parseReq(req, projectSchema)
  const doc = await getRootDoc(params.Project_id)
  if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })
  const read = readAuthors(doc.text)
  if (!read)
    return res.json({
      path: doc.path,
      format: null,
      documentClass: detectTemplate(doc.text).documentClass,
    })
  const { list, unmatched } = read.list ? read : freeFormAuthors(doc.text)
  res.json({
    path: doc.path,
    format: read.format,
    list,
    unmatched,
    locked: read.locked,
    block: read.block,
  })
}

/**
 * Writes the dialog's author list into the main document, numbering the
 * affiliations by first use. Refused when the block changed since the dialog
 * read it (an edit in the folder, say), so that edit is not lost.
 * @param {Request} req
 * @param {Response} res
 */
async function saveAuthors(req, res) {
  const { params, body } = parseReq(req, authorsSchema)
  const projectId = params.Project_id
  const doc = await getRootDoc(projectId)
  if (!doc) return res.status(422).json({ message: NO_ROOT_DOC })
  const read = readAuthors(doc.text)
  if (!read)
    return res
      .status(422)
      .json({ message: 'The main document has no author format to write.' })
  if (read.block !== body.block)
    return res.status(409).json({
      message:
        'The authors changed in the document while this dialog was open; open it again.',
    })
  const problem = listProblem(body.list, read.format)
  if (problem) return res.status(422).json({ message: problem })
  const text = renderAuthors(doc.text, body.list)
  if (text !== doc.text)
    await DocumentUpdaterHandler.promises.setDocument(
      projectId,
      doc.id,
      SessionManager.getLoggedInUserId(req.session),
      text.split('\n'),
      SOURCE,
      false
    )
  res.json({ changed: text !== doc.text })
}

export default {
  getState: expressify(getState),
  getLineNumbers: expressify(getLineNumbersOf),
  setLineNumbers: expressify(setLineNumbersOf),
  getAuthors: expressify(getAuthors),
  saveAuthors: expressify(saveAuthors),
  switchTemplate: expressify(switchTemplate),
  revert: expressify(revert),
  exportInlineBibliography: expressify(exportInlineBibliography),
}
