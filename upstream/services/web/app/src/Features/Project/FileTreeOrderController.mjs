// Desktop: the file tree's Auto and Last modified orders, by entity id
// (GET /project/:Project_id/file-tree-order).
import { fetchJson } from '@overleaf/fetch-utils'
import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import ProjectGetter from './ProjectGetter.mjs'
import ProjectEntityHandler from './ProjectEntityHandler.mjs'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import HistoryManager from '../History/HistoryManager.mjs'
import { fileTreeOrder } from './TexStructure.mjs'

// every entity with its path (no leading /)
function* entities(folder, prefix = '') {
  for (const sub of folder.folders) {
    yield { id: sub._id, path: prefix + sub.name, folder: true }
    yield* entities(sub, `${prefix}${sub.name}/`)
  }
  for (const doc of folder.docs) yield { id: doc._id, path: prefix + doc.name }
  for (const file of folder.fileRefs) {
    yield { id: file._id, path: prefix + file.name, created: file.created }
  }
}

// Each path's last change (docs have no timestamp elsewhere), newest first through history-v1's
// chunks, where every change keeps its own time (project history's /updates gives one time to
// all of a user's edits less than 5 minutes apart). Ponytail: at most 10 chunks of up to 2000
// changes; a path changed only before them counts as unknown (a file then uses its creation).
async function lastChanges(projectId, historyId, paths) {
  const times = new Map()
  try {
    await HistoryManager.promises.flushProject(projectId)
    const { url, user, pass } = Settings.apis.v1_history
    let at = 'latest'
    for (let n = 0; n < 10 && times.size < paths.size; n++) {
      const { chunk } = await fetchJson(
        `${url}/projects/${historyId}/${at}/history`,
        { basicAuth: { user, password: pass } }
      )
      for (const change of chunk.history.changes.toReversed()) {
        for (const op of change.operations) {
          const path = op.newPathname ?? op.pathname // a move to '' is a delete
          if (paths.has(path) && !times.has(path)) {
            times.set(path, Date.parse(change.timestamp))
          }
        }
      }
      if (!chunk.startVersion) break
      at = `versions/${chunk.startVersion}` // the chunk that ends there
    }
  } catch (err) {
    logger.warn({ err, projectId }, 'no history times for the file tree order')
  }
  return times
}

async function getFileTreeOrder(req, res) {
  const projectId = req.params.Project_id
  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  const project = await ProjectGetter.promises.getProject(projectId, {
    rootFolder: 1,
    rootDoc_id: 1,
    'overleaf.history.id': 1,
  })
  const docs = await ProjectEntityHandler.promises.getAllDocs(projectId)
  const all = [...entities(project.rootFolder[0])]
  const items = all.filter(entity => !entity.folder)
  const rootPath = items.find(
    entity => String(entity.id) === String(project.rootDoc_id)
  )?.path
  const order = fileTreeOrder(
    items.map(({ path }) => ({
      path,
      content: docs[`/${path}`]?.lines.join('\n'),
    })),
    rootPath
  )
  const position = new Map(order.map((path, index) => [path, index]))
  const changes = await lastChanges(
    projectId,
    project.overleaf?.history?.id,
    new Set(order)
  )
  const rank = {}
  const modified = {}
  for (const { id, path, created } of items) {
    rank[id] = position.get(path)
    modified[id] = Math.max(
      changes.get(path) || 0,
      created ? new Date(created).getTime() : 0
    )
  }
  // a folder sorts by its best entry (an empty one last: Infinity becomes null in JSON)
  for (const folder of all.filter(entity => entity.folder)) {
    const inside = items.filter(({ path }) =>
      path.startsWith(`${folder.path}/`)
    )
    rank[folder.id] = Math.min(...inside.map(({ id }) => rank[id]))
    modified[folder.id] = Math.max(0, ...inside.map(({ id }) => modified[id]))
  }
  res.json({ rank, modified })
}

export default { getFileTreeOrder: expressify(getFileTreeOrder) }
