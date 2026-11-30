import { useCallback, useSyncExternalStore } from 'react'
import { getJSON, postJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { debugConsole } from '@/utils/debugging'

// Whether the main document numbers its lines (JournalTemplateConverter's lineNumbers), shared by
// Format > Line numbers in PDF and the editor's context menu: null when its class has no switch.
// The menu bar refreshes it after each compile.
let on: boolean | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const store = (value: boolean | null) => {
  on = value
  for (const listener of listeners) listener()
}

export default function useLineNumbers() {
  const { projectId } = useProjectContext()
  const { openDocs } = useEditorManagerContext()
  const { startCompile } = useDetachCompileContext()
  const url = `/project/${projectId}/journal-template/line-numbers`

  const refresh = useCallback(() => {
    getJSON(url).then(answer => store(answer.on), debugConsole.error)
  }, [url])

  const toggle = useCallback(async () => {
    try {
      // the server switches its copy of the document: send every keystroke first
      await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
      store((await postJSON(url, { body: { on: !on } })).on)
      startCompile()
    } catch (error) {
      debugConsole.error(error)
    }
  }, [url, openDocs, startCompile])

  return { on: useSyncExternalStore(subscribe, () => on), refresh, toggle }
}
