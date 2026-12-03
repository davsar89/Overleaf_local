import type { Folder } from '../../../../../types/folder'
import type { FileTreeEntity } from '../../../../../types/file-tree-entity'
import type { Doc } from '../../../../../types/doc'
import type { FileRef } from '../../../../../types/file-ref'
import type { PreviewPath } from '../../../../../types/preview-path'

type DocFindResult = {
  entity: Doc
  type: 'doc'
}

type FolderFindResult = {
  entity: Folder
  type: 'folder'
}

type FileRefFindResult = {
  entity: FileRef
  type: 'fileRef'
}

export type FindResult = DocFindResult | FolderFindResult | FileRefFindResult

// Finds the entity with a given ID in the tree represented by `folder` and
// returns a path to that entity, represented by an array of folders starting at
// the root plus the entity itself
function pathComponentsInFolder(
  folder: Folder,
  id: string,
  ancestors: FileTreeEntity[] = []
): FileTreeEntity[] | null {
  const docOrFileRef =
    folder.docs.find(doc => doc._id === id) ||
    folder.fileRefs.find(fileRef => fileRef._id === id)
  if (docOrFileRef) {
    return ancestors.concat([docOrFileRef])
  }

  for (const subfolder of folder.folders) {
    if (subfolder._id === id) {
      return ancestors.concat([subfolder])
    } else {
      const path = pathComponentsInFolder(
        subfolder,
        id,
        ancestors.concat([subfolder])
      )
      if (path !== null) {
        return path
      }
    }
  }

  return null
}

// Finds the entity with a given ID in the tree represented by `folder` and
// returns a path to that entity as a string
export function pathInFolder(folder: Folder, id: string): string | null {
  return (
    pathComponentsInFolder(folder, id)
      ?.map(entity => entity.name)
      .join('/') || null
  )
}

export function findEntityByPath(
  folder: Folder,
  path: string
): FindResult | null {
  if (path === '') {
    return { entity: folder, type: 'folder' }
  }

  const parts = path.split('/')
  const name = parts.shift()
  const rest = parts.join('/')

  if (name === '.') {
    return findEntityByPath(folder, rest)
  }

  const doc = folder.docs.find(doc => doc.name === name)
  if (doc) {
    return { entity: doc, type: 'doc' }
  }

  const fileRef = folder.fileRefs.find(fileRef => fileRef.name === name)
  if (fileRef) {
    return { entity: fileRef, type: 'fileRef' }
  }

  for (const subfolder of folder.folders) {
    if (subfolder.name === name) {
      if (rest === '') {
        return { entity: subfolder, type: 'folder' }
      } else {
        return findEntityByPath(subfolder, rest)
      }
    }
  }

  return null
}

const LATEX_GRAPHIC_SUFFIXES = [
  '',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.mps',
  '.eps',
  '.epsi',
  '.epsf',
  '.ps',
  '.svg',
  '.tif',
  '.tiff',
  '.gif',
  '.bmp',
  '.webp',
]

function findFileRefCaseInsensitive(
  folder: Folder,
  path: string
): FileRefFindResult | null {
  const exact = findEntityByPath(folder, path)
  if (exact?.type === 'fileRef') return exact
  const slash = path.lastIndexOf('/')
  const dir = slash >= 0 ? path.slice(0, slash) : ''
  const target = (slash >= 0 ? path.slice(slash + 1) : path).toLowerCase()
  const parent = dir ? findEntityByPath(folder, dir) : { entity: folder, type: 'folder' as const }
  if (parent?.type !== 'folder') return null
  const match = parent.entity.fileRefs.find(f => f.name.toLowerCase() === target)
  return match ? { entity: match, type: 'fileRef' } : null
}

export function previewByPath(
  folder: Folder,
  projectId: string,
  path: string,
  searchPaths: string[] = []
): PreviewPath | null {
  const cleaned = path.trim().replace(/^\.\//, '')
  const candidates = [cleaned]
  for (const dir of searchPaths) {
    const prefix = dir.trim().replace(/^\.\//, '').replace(/\/+$/, '')
    if (prefix) candidates.push(`${prefix}/${cleaned}`)
  }

  for (const candidate of candidates) {
    for (const suffix of LATEX_GRAPHIC_SUFFIXES) {
      const result = findFileRefCaseInsensitive(folder, candidate + suffix)
      if (result) {
        const { name, hash } = result.entity
        const dot = name.lastIndexOf('.')
        const extension = dot >= 0 ? name.slice(dot + 1) : ''
        const url = `/project/${projectId}/blob/${hash}`
        return { url, extension }
      }
    }
  }
  return null
}

export function dirname(fileTreeData: Folder, id: string) {
  const path = pathInFolder(fileTreeData, id)
  return path?.split('/').slice(0, -1).join('/') || null
}
