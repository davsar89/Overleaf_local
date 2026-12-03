import { memo, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLButtonGroup from '@/shared/components/ol/ol-button-group'
import Notification from '@/shared/components/notification'
import LoadingSpinner from '@/shared/components/loading-spinner'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import useAbortController from '@/shared/hooks/use-abort-controller'
import { signalWithTimeout } from '@/utils/abort-signal'
import { debugConsole } from '@/utils/debugging'
import { Folder } from '../../../../../types/folder'
import {
  CitationEntry,
  PlainTextMode,
  countAbstractStats,
  extractAbstractLatex,
  latexAbstractToPlainText,
  parseCitationMap,
} from '../utils/abstract-tools'

type AbstractViewMode = PlainTextMode | 'latex'

type LoadedAbstract = {
  path: string
  rawLatex: string | null
  citations: Map<string, CitationEntry>
}

const numberFormat = new Intl.NumberFormat()

function collectBibPaths(folder: Folder, prefix = ''): string[] {
  const paths: string[] = []
  for (const doc of folder.docs) {
    if (doc.name.toLowerCase().endsWith('.bib')) {
      paths.push(prefix ? `${prefix}/${doc.name}` : doc.name)
    }
  }
  for (const sub of folder.folders) {
    paths.push(
      ...collectBibPaths(sub, prefix ? `${prefix}/${sub.name}` : sub.name)
    )
  }
  return paths
}

function AbstractToolsContent({ handleHide }: { handleHide: () => void }) {
  const { t } = useTranslation()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const { openDocs } = useEditorManagerContext()
  const { pathInFolder } = useFileTreePathContext()
  const { fileTreeData } = useFileTreeData()
  const { fileList } = useDetachCompileContext()
  const { signal } = useAbortController()

  const [loaded, setLoaded] = useState<LoadedAbstract | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<AbstractViewMode>('ascii')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const load = async () => {
      await openDocs.awaitBufferedOps(signalWithTimeout(signal, 5000))
      await projectSnapshot.refresh()
      if (signal.aborted) return

      const path = rootDocId ? pathInFolder(rootDocId) : null
      if (!path) {
        setError(t('abstract_no_main_document'))
        return
      }

      const bblFile = fileList?.top.find(file => file.path === 'output.bbl')
      const bbl = bblFile
        ? await fetch(bblFile.url, { signal })
            .then(res => (res.ok ? res.text() : ''))
            .catch(() => '')
        : ''

      const readFile = (file: string) => projectSnapshot.getDocContents(file)
      const bibTexts = fileTreeData
        ? collectBibPaths(fileTreeData)
            .map(bibPath => readFile(bibPath))
            .filter((text): text is string => text != null)
        : []

      setLoaded({
        path,
        rawLatex: extractAbstractLatex(path, readFile),
        citations: parseCitationMap(bbl, bibTexts),
      })
    }

    load().catch(err => {
      debugConsole.error(err)
      setError(t('generic_something_went_wrong'))
    })
  }, [
    t,
    signal,
    openDocs,
    projectSnapshot,
    rootDocId,
    pathInFolder,
    fileTreeData,
    fileList,
  ])

  const result = useMemo(() => {
    if (!loaded?.rawLatex) return null
    const plain = latexAbstractToPlainText(loaded.rawLatex, {
      mode: mode === 'unicode' ? 'unicode' : 'ascii',
      citations: loaded.citations,
    })
    if (mode === 'latex') {
      const latexStats = countAbstractStats(loaded.rawLatex)
      return {
        plainText: loaded.rawLatex,
        stats: {
          words: plain.stats.words,
          charactersWithSpaces: latexStats.charactersWithSpaces,
          charactersWithoutSpaces: latexStats.charactersWithoutSpaces,
        },
        warnings: [] as string[],
      }
    }
    return plain
  }, [loaded, mode])

  const handleCopy = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.plainText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      debugConsole.error(err)
    }
  }

  const handleExportTxt = () => {
    if (!result || !loaded) return
    const baseName = loaded.path
      .split('/')
      .pop()
      ?.replace(/\.tex$/i, '') || 'abstract'
    const blob = new Blob([`${result.plainText}\n`], {
      type: 'text/plain;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${baseName}_abstract.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <OLModalHeader>
        <OLModalTitle>{t('abstract_tools_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {error ? (
          <Notification type="error" content={error} />
        ) : !loaded ? (
          <LoadingSpinner />
        ) : !result ? (
          <Notification
            type="warning"
            content={t('abstract_not_found', { file: loaded.path })}
          />
        ) : (
          <>
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
              <div className="d-flex flex-wrap gap-3">
                <div>
                  <strong>{numberFormat.format(result.stats.words)}</strong>{' '}
                  <span className="text-muted">{t('words')}</span>
                </div>
                <div>
                  <strong>
                    {numberFormat.format(result.stats.charactersWithSpaces)}
                  </strong>{' '}
                  <span className="text-muted">
                    {t('abstract_chars_with_spaces')}
                  </span>
                </div>
                <div>
                  <strong>
                    {numberFormat.format(result.stats.charactersWithoutSpaces)}
                  </strong>{' '}
                  <span className="text-muted">
                    {t('abstract_chars_no_spaces')}
                  </span>
                </div>
              </div>
              <OLButtonGroup>
                <OLButton
                  size="sm"
                  variant={mode === 'ascii' ? 'primary' : 'secondary'}
                  onClick={() => setMode('ascii')}
                >
                  {t('abstract_mode_ascii')}
                </OLButton>
                <OLButton
                  size="sm"
                  variant={mode === 'unicode' ? 'primary' : 'secondary'}
                  onClick={() => setMode('unicode')}
                >
                  {t('abstract_mode_unicode')}
                </OLButton>
                <OLButton
                  size="sm"
                  variant={mode === 'latex' ? 'primary' : 'secondary'}
                  onClick={() => setMode('latex')}
                >
                  {t('abstract_mode_latex')}
                </OLButton>
              </OLButtonGroup>
            </div>
            {result.warnings.length > 0 && (
              <div className="mb-3">
                <Notification
                  type="warning"
                  content={result.warnings.join(' · ')}
                />
              </div>
            )}
            <label
              htmlFor="abstract-plain-text-output"
              className="form-label visually-hidden"
            >
              {t('abstract_tools_title')}
            </label>
            <textarea
              id="abstract-plain-text-output"
              className="form-control"
              rows={11}
              readOnly
              value={result.plainText}
              onFocus={event => event.currentTarget.select()}
              style={{
                fontFamily: mode === 'latex' ? 'monospace' : 'inherit',
                lineHeight: 1.5,
              }}
            />
            <p className="text-muted small mt-2 mb-0">
              {t('abstract_readonly_note', { file: loaded.path })}
            </p>
          </>
        )}
      </OLModalBody>
      <OLModalFooter>
        {result && (
          <>
            <OLButton variant="secondary" onClick={handleExportTxt}>
              {t('abstract_export_txt')}
            </OLButton>
            <OLButton variant="primary" onClick={handleCopy}>
              {copied ? t('abstract_copied') : t('abstract_copy')}
            </OLButton>
          </>
        )}
        <OLButton variant="secondary" onClick={handleHide}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}

const AbstractToolsModal = memo(function AbstractToolsModal({
  show,
  handleHide,
}: {
  show: boolean
  handleHide: () => void
}) {
  const keyboardNavEnabled = useFeatureFlag('a11y-keyboard-navigation')
  return (
    <OLModal
      show={show}
      onHide={handleHide}
      size="lg"
      keyboard={keyboardNavEnabled}
    >
      {show && <AbstractToolsContent handleHide={handleHide} />}
    </OLModal>
  )
})

export default withErrorBoundary(AbstractToolsModal)
