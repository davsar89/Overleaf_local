import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { getUserFacingMessage, postJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useModalsContext } from '@/features/ide-react/context/modals-context'
import { debugConsole } from '@/utils/debugging'
import { useRootDoc } from '@/shared/hooks/use-root-doc'

/**
 * Tools ▸ Export with inline bibliography: sends the last compile's .bbl to
 * POST /project/:id/journal-template/export (JournalTemplateController.mjs),
 * which writes main_submit.tex next to the main document.
 */
export function useExportInlineBibliography() {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { fileList, lastCompileOptions, compiling, uncompiled, error } =
    useCompileContext()
  const getRootDocInfo = useRootDoc()
  const { openDocs } = useEditorManagerContext()
  const { showGenericMessageModal } = useModalsContext()

  return useCallback(async () => {
    const title = t('export_inline_bibliography')
    const bbl = [...(fileList?.top ?? []), ...(fileList?.other ?? [])].find(
      file => file.path === 'output.bbl'
    )
    if (
      !bbl ||
      compiling ||
      uncompiled ||
      error ||
      lastCompileOptions.rootResourcePath !== getRootDocInfo().rootResourcePath
    ) {
      showGenericMessageModal(title, t('export_inline_bibliography_compile'))
      return
    }
    try {
      const response = await fetch(bbl.url)
      if (!response.ok) throw new Error(`${response.status} for output.bbl`)
      // The server reads its copy of the document: send every keystroke
      await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
      const { path } = await postJSON(
        `/project/${projectId}/journal-template/export`,
        { body: { bbl: await response.text() } }
      )
      showGenericMessageModal(
        title,
        t('export_inline_bibliography_done', { path })
      )
    } catch (error) {
      debugConsole.error(error)
      showGenericMessageModal(
        title,
        getUserFacingMessage(error as Error) ??
          t('generic_something_went_wrong')
      )
    }
  }, [
    t,
    projectId,
    fileList,
    lastCompileOptions,
    compiling,
    uncompiled,
    error,
    getRootDocInfo,
    openDocs,
    showGenericMessageModal,
  ])
}
