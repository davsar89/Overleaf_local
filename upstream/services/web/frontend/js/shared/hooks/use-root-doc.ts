import { useCallback } from 'react'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'

export type RootDocInfo = {
  rootDocId: string | null
  rootResourcePath: string
}

// Always the project's main document: a compile never switches to the open
// file, even one with its own \documentclass (main.tex next to main_agu.tex).
export function useRootDoc(): () => RootDocInfo {
  const { project } = useProjectContext()
  const rootDocId = project?.rootDocId ?? null
  const { pathInFolder } = useFileTreePathContext()

  return useCallback((): RootDocInfo => {
    const rootResourcePath =
      (rootDocId && pathInFolder(rootDocId)) || 'main.tex'
    return { rootDocId, rootResourcePath }
  }, [rootDocId, pathInFolder])
}
