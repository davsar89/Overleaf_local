import { fileCollator } from './file-collator'
import { Folder } from '../../../../../types/folder'
import { Doc } from '../../../../../types/doc'
import { FileRef } from '../../../../../types/file-ref'

// Desktop: the file tree's orders. Name keeps folders first (as upstream); Auto (main document,
// then what it uses) and Last modified place a folder by its best entry. The server computes
// rank and modified per entity id (GET /project/:id/file-tree-order).
export type FileTreeSortMode = 'auto' | 'name' | 'modified'
export type FileTreeSortData = {
  rank: Record<string, number | null>
  modified: Record<string, number>
}
export type FileTreeSort = { mode: FileTreeSortMode; data?: FileTreeSortData }

export type FileTreeEntry =
  | { kind: 'folder'; entity: Folder }
  | { kind: 'doc'; entity: Doc }
  | { kind: 'file'; entity: FileRef }

export function sortedEntries(
  folder: Pick<Folder, 'folders' | 'docs' | 'fileRefs'>,
  { mode, data }: FileTreeSort
): FileTreeEntry[] {
  const entries: FileTreeEntry[] = [
    ...folder.folders.map(entity => ({ kind: 'folder' as const, entity })),
    ...folder.docs.map(entity => ({ kind: 'doc' as const, entity })),
    ...folder.fileRefs.map(entity => ({ kind: 'file' as const, entity })),
  ]
  const byName = (a: FileTreeEntry, b: FileTreeEntry) =>
    fileCollator.compare(a.entity.name, b.entity.name)
  // unknown entities (just added, not fetched yet) go last, by name
  const key =
    data && mode === 'auto'
      ? (entry: FileTreeEntry) => data.rank[entry.entity._id] ?? Infinity
      : data && mode === 'modified'
        ? (entry: FileTreeEntry) => -(data.modified[entry.entity._id] ?? 0)
        : null
  return entries.sort((a, b) =>
    key
      ? key(a) - key(b) || byName(a, b)
      : Number(b.kind === 'folder') - Number(a.kind === 'folder') ||
        byName(a, b)
  )
}
