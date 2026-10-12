import {
  createContext,
  FC,
  PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { getJSON } from '@/infrastructure/fetch-json'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import {
  FileTreeSort,
  FileTreeSortData,
  FileTreeSortMode,
} from '../util/sorted-entries'

// Desktop: the file tree's sort mode (remembered) and the server's Auto/Last modified data,
// fetched again when files are added, renamed or removed, when the main document changes, and
// every minute (edits move files in Last modified, a new \input moves them in Auto).
type Context = FileTreeSort & { setMode: (mode: FileTreeSortMode) => void }

const FileTreeSortContext = createContext<Context | undefined>(undefined)

export const FileTreeSortProvider: FC<PropsWithChildren> = ({ children }) => {
  const [mode, setMode] = usePersistedState<FileTreeSortMode>(
    'file-tree.sort',
    'auto',
    { listen: true }
  )
  const { projectId, project } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const [data, setData] = useState<FileTreeSortData>()

  useEffect(() => {
    if (mode === 'name') return
    let cancelled = false
    const load = () =>
      getJSON<FileTreeSortData>(`/project/${projectId}/file-tree-order`)
        .then(result => cancelled || setData(result))
        .catch(() => {}) // keeps the last order (or name order)
    const timeout = window.setTimeout(load, 500) // a burst of tree changes loads once
    const interval = window.setInterval(load, 60_000)
    return () => {
      cancelled = true
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [mode, projectId, project?.rootDocId, fileTreeData])

  const value = useMemo(() => ({ mode, data, setMode }), [mode, data, setMode])
  return (
    <FileTreeSortContext.Provider value={value}>
      {children}
    </FileTreeSortContext.Provider>
  )
}

// without the provider (a test rendering part of the tree alone): name order
export const useFileTreeSort = (): FileTreeSort =>
  useContext(FileTreeSortContext) ?? { mode: 'name' }

export const useFileTreeSortMode = () => useContext(FileTreeSortContext)
