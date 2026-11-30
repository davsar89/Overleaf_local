// TODO: This file was created by bulk-decaffeinate.
// Fix any style issues and re-enable lint.
/*
 * decaffeinate suggestions:
 * DS102: Remove unnecessary code created because of implicit returns
 * DS207: Consider shorter variations of null checks
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import ProjectEntityHandler from './ProjectEntityHandler.mjs'
import ProjectEntityUpdateHandler from './ProjectEntityUpdateHandler.mjs'
import ProjectGetter from './ProjectGetter.mjs'
import FileTypeManager from '../Uploads/FileTypeManager.mjs'
import { archived, pickRootDoc, rankRootDocs } from './TexStructure.mjs'
import EditorRealTimeController from '../Editor/EditorRealTimeController.mjs'
import Path from 'node:path'
import fs from 'node:fs'
import pLimit from 'p-limit'
import globby from 'globby'
import { callbackify, callbackifyMultiResult } from '@overleaf/promise-utils'
import logger from '@overleaf/logger'
import { BackgroundTaskTracker } from '../../infrastructure/GracefulShutdown.mjs'

const rootDocResets = new BackgroundTaskTracker('root doc resets')

function setRootDocAutomaticallyInBackground(projectId) {
  rootDocResets.add()
  setTimeout(async () => {
    try {
      await ProjectRootDocManager.promises.setRootDocAutomatically(projectId)
    } catch (err) {
      logger.warn({ err }, 'failed to set root doc automatically in background')
    } finally {
      rootDocResets.done()
    }
  }, 30 * 1000)
}

// Desktop: the main document is the best-looking full document (TexStructure.pickRootDoc), not
// the first or smallest file with a \documentclass. Its doc, if any.
async function bestDoc(projectId) {
  const docs = await ProjectEntityHandler.promises.getAllDocs(projectId)
  const rootPath = pickRootDoc(
    Object.entries(docs).map(([path, doc]) => ({
      path: path.slice(1),
      content: doc.lines.join('\n'),
    }))
  )
  return rootPath ? docs[`/${rootPath}`] : undefined
}

async function setRootDocAutomatically(projectId) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    rootFolder: 1,
    rootDoc_id: 1,
  })
  if (!project) throw new Error('project not found')
  if (project.rootDoc_id) {
    const rootResourcePath =
      await ProjectEntityHandler.promises.getDocPathFromProjectByDocId(
        project,
        project.rootDoc_id
      )
    if (rootResourcePath)
      return { rootDocId: project.rootDoc_id, rootResourcePath }
  }
  const doc = await bestDoc(projectId)
  if (doc?._id) {
    const result = await ProjectEntityUpdateHandler.promises.setRootDoc(
      projectId,
      doc._id,
      project.rootDoc_id ?? null
    )
    // A manual/template choice made while reading the files wins the race.
    return result ?? (await ensureRootDocumentIsValid(projectId))
  }
}

/**
 * The main document: { path, content }, and the `candidates` it was picked from, likeliest
 * first (rankRootDocs; Open folder asks when there are several).
 * @param {string} directoryPath
 * @param {Record<string, number>} [mtimes] real modification times by path, when known (a
 *   zip or an upload only has the times the files were written here, in arbitrary order)
 */
async function findRootDocFileFromDirectory(directoryPath, mtimes = {}) {
  const paths = await globby(['**/*.{tex,Rtex,Rnw,ltx}'], {
    cwd: directoryPath,
    follow: false,
    nodir: true,
    nocase: true,
  })
  const limit = pLimit(5)
  const files = await Promise.all(
    paths
      .filter(path => !FileTypeManager.shouldIgnore(path))
      .map(path =>
        limit(async () => {
          const content = await fs.promises.readFile(
            Path.join(directoryPath, path),
            'utf8'
          )
          return {
            path,
            content: content.replace(/\r/g, ''),
            mtime: mtimes[path],
          }
        })
      )
  )
  const latexmkrc = await fs.promises
    .readFile(Path.join(directoryPath, '.latexmkrc'), 'utf8')
    .catch(() => null)
  const candidates = rankRootDocs(
    latexmkrc == null
      ? files
      : [...files, { path: '.latexmkrc', content: latexmkrc }]
  )
  // if no file has a \documentclass: the first file in the root folder, main.tex first
  const rootPath =
    candidates[0] ??
    files
      .map(file => file.path)
      .filter(path => !path.includes('/'))
      .sort(
        (a, b) =>
          Number(b === 'main.tex') - Number(a === 'main.tex') ||
          a.localeCompare(b)
      )[0]
  const doc = files.find(file => file.path === rootPath)
  return { path: doc?.path, content: doc?.content, candidates }
}

async function setRootDocFromName(projectId, rootDocName) {
  const docPaths =
    await ProjectEntityHandler.promises.getAllDocPathsFromProjectById(projectId)

  let docId, path
  // strip off leading and trailing quotes from rootDocName
  rootDocName = rootDocName.replace(/^'|'$/g, '')
  // prepend a slash for the root folder if not present
  if (rootDocName[0] !== '/') {
    rootDocName = `/${rootDocName}`
  }
  // find the root doc from the filename
  let rootDocId = null
  for (docId in docPaths) {
    // docpaths have a leading / so allow matching "folder/filename" and "/folder/filename"
    path = docPaths[docId]
    if (path === rootDocName) {
      rootDocId = docId
    }
  }
  // try a basename match if there was no match
  if (!rootDocId) {
    for (docId in docPaths) {
      path = docPaths[docId]
      if (Path.basename(path) === Path.basename(rootDocName)) {
        rootDocId = docId
      }
    }
  }
  // set the root doc id if we found a match
  if (rootDocId != null) {
    return await ProjectEntityUpdateHandler.promises.setRootDoc(
      projectId,
      rootDocId
    )
  }
}

/**
 * Desktop: a main document moved or renamed into an archive folder (TexStructure.archived), by
 * itself or with its folder, stops being the main one: the automatic choice replaces it and the
 * editor follows. `from` and `to` are the moved entity's paths. One chosen there stays.
 */
async function leaveArchive(projectId, from, to) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    rootFolder: 1,
    rootDoc_id: 1,
  })
  const root =
    project?.rootDoc_id &&
    (await ProjectEntityHandler.promises.getDocPathFromProjectByDocId(
      project,
      project.rootDoc_id
    ))
  if (!root || !(root === to || root.startsWith(`${to}/`))) return
  if (!archived(root) || archived(from + root.slice(to.length))) return
  const doc = await bestDoc(projectId)
  if (!doc || String(doc._id) === String(project.rootDoc_id)) return
  const set = await ProjectEntityUpdateHandler.promises.setRootDoc(
    projectId,
    doc._id,
    project.rootDoc_id
  )
  if (set)
    EditorRealTimeController.emitToRoom(projectId, 'rootDocUpdated', doc._id)
}

/**
 * @param {ObjectId | string} projectId
 */
async function ensureRootDocumentIsValid(projectId) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    rootFolder: 1,
    rootDoc_id: 1,
  })
  if (!project) {
    throw new Error('project not found')
  }
  if (project.rootDoc_id != null) {
    const rootResourcePath =
      await ProjectEntityHandler.promises.getDocPathFromProjectByDocId(
        project,
        project.rootDoc_id
      )
    if (rootResourcePath) {
      return { rootDocId: project.rootDoc_id, rootResourcePath }
    }
    // Automatic selection replaces an invalid root conditionally. Clearing it
    // here could erase a manual choice made since this project was read.
  }
  return await ProjectRootDocManager.promises.setRootDocAutomatically(projectId)
}

const ProjectRootDocManager = {
  setRootDocAutomaticallyInBackground,
  setRootDocAutomatically: callbackify(setRootDocAutomatically),
  findRootDocFileFromDirectory: callbackifyMultiResult(
    findRootDocFileFromDirectory,
    ['path', 'content']
  ),
  setRootDocFromName: callbackify(setRootDocFromName),
  ensureRootDocumentIsValid: callbackify(ensureRootDocumentIsValid),
  promises: {
    setRootDocAutomatically,
    findRootDocFileFromDirectory,
    setRootDocFromName,
    ensureRootDocumentIsValid,
    leaveArchive,
  },
}

export default ProjectRootDocManager
