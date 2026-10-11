import { memo, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import Notification from '@/shared/components/notification'
import LoadingSpinner from '@/shared/components/loading-spinner'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import useAbortController from '@/shared/hooks/use-abort-controller'
import { signalWithTimeout } from '@/utils/abort-signal'
import { isMainFile } from '@/features/pdf-preview/util/editor-files'
import { debugConsole } from '@/utils/debugging'
import {
  analyzeLatexFile,
  CountResult,
  JOURNALS,
  JournalTarget,
  journalNameOf,
  maxPu,
  minPu,
  statusFor,
  subLimitWarnings,
  targetForJournal,
  totalPu,
  WORDS_PER_PU,
} from '../utils/publication-units'

type Measurement = {
  path: string
  journal: string | null
  result: CountResult
  hasBibliography: boolean
}

const numberFormat = new Intl.NumberFormat()
const pu = (value: number) => value.toFixed(2)

// NOTE: this component is only mounted when the modal is open
function PublicationUnitsContent({ handleHide }: { handleHide: () => void }) {
  const { t } = useTranslation()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const { openDocs } = useEditorManagerContext()
  const { currentDocument } = useEditorOpenDocContext()
  const { pathInFolder } = useFileTreePathContext()
  const { fileList } = useDetachCompileContext()
  const { signal } = useAbortController()
  const [measurement, setMeasurement] = useState<Measurement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<JournalTarget | null>(null)

  useEffect(() => {
    const measure = async () => {
      await openDocs.awaitBufferedOps(signalWithTimeout(signal, 5000))
      await projectSnapshot.refresh()
      if (signal.aborted) return
      // The file a compile uses: the open document if it is a main file
      const docId =
        currentDocument && isMainFile(currentDocument.getSnapshot())
          ? currentDocument.doc_id
          : rootDocId
      const path = docId ? pathInFolder(docId) : null
      if (!path) {
        setError(t('pu_no_main_document'))
        return
      }
      // Citation lengths come from the last compile's bibliography
      const bblFile = fileList?.top.find(file => file.path === 'output.bbl')
      const bbl = bblFile
        ? await fetch(bblFile.url, { signal })
            .then(response => (response.ok ? response.text() : ''))
            .catch(() => '')
        : ''
      const readFile = (file: string) => projectSnapshot.getDocContents(file)
      setMeasurement({
        path,
        journal: journalNameOf(readFile(path) ?? ''),
        result: analyzeLatexFile(path, readFile, { bbl }),
        hasBibliography: bbl !== '',
      })
    }
    measure().catch(error => {
      debugConsole.error(error)
      setError(t('generic_something_went_wrong'))
    })
  }, [
    t,
    signal,
    openDocs,
    projectSnapshot,
    currentDocument,
    rootDocId,
    pathInFolder,
    fileList,
  ])

  return (
    <>
      <OLModalHeader>
        <OLModalTitle>{t('publication_units_agu')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {error ? (
          <Notification type="error" content={error} />
        ) : measurement ? (
          <PublicationUnits
            measurement={measurement}
            target={target ?? targetForJournal(measurement.journal)}
            setTarget={setTarget}
          />
        ) : (
          <LoadingSpinner />
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={handleHide}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}

function PublicationUnits({
  measurement: { path, journal, result, hasBibliography },
  target,
  setTarget,
}: {
  measurement: Measurement
  target: JournalTarget
  setTarget: (target: JournalTarget) => void
}) {
  const { t } = useTranslation()
  const { kind, limit } = JOURNALS[target]
  const { verdict, tooManyElements } = statusFor(result, target)
  const warnings = [...result.warnings, ...subLimitWarnings(result, target)]
  const verdictText = {
    within: kind === 'hard' ? 'pu_within_limit' : 'pu_within_threshold',
    over: kind === 'hard' ? 'pu_over_limit' : 'pu_over_threshold',
    uncertain: 'pu_uncertain',
  }[verdict]
  const verdictType =
    verdict === 'within'
      ? 'success'
      : kind === 'hard' && verdict === 'over'
        ? 'error'
        : 'warning'

  return (
    <>
      <p>
        <strong>{path}</strong>
        {journal && ` · ${journal}`}
      </p>
      <OLFormGroup controlId="publication-units-target">
        <OLFormLabel>{t('pu_paper_type')}</OLFormLabel>
        <OLFormSelect
          value={target}
          onChange={event => setTarget(event.target.value as JournalTarget)}
        >
          {Object.entries(JOURNALS).map(([id, { label }]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </OLFormSelect>
      </OLFormGroup>
      <Notification
        type={verdictType}
        title={t('pu_value', { value: pu(totalPu(result)) })}
        content={t(verdictText, { limit })}
      />
      {tooManyElements && (
        <Notification type="error" content={t('pu_too_many_elements')} />
      )}
      <table className="table table-sm mt-3">
        <tbody>
          <tr>
            <th scope="row">{t('words')}</th>
            <td className="text-end">{numberFormat.format(result.words)}</td>
            <td className="text-end">
              {t('pu_value', { value: pu(result.words / WORDS_PER_PU) })}
            </td>
          </tr>
          <tr>
            <th scope="row">{t('figures')}</th>
            <td className="text-end">{result.figures}</td>
            <td className="text-end">
              {t('pu_value', { value: pu(result.figures) })}
            </td>
          </tr>
          <tr>
            <th scope="row">{t('tables')}</th>
            <td className="text-end">{result.tables}</td>
            <td className="text-end">
              {t('pu_value', { value: pu(result.tables) })}
            </td>
          </tr>
          <tr>
            <th scope="row">{t('total')}</th>
            <td />
            <td className="text-end">
              <strong>{t('pu_value', { value: pu(totalPu(result)) })}</strong>
            </td>
          </tr>
        </tbody>
      </table>
      {result.wordMin !== result.wordMax && (
        <p>
          {t('pu_range', { min: pu(minPu(result)), max: pu(maxPu(result)) })}
          {!hasBibliography && ` ${t('pu_compile_for_citations')}`}
        </p>
      )}
      {warnings.length > 0 && (
        <Notification
          type="warning"
          title={t('warnings')}
          content={
            <ul className="mb-0">
              {warnings.map(warning => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          }
        />
      )}
      <p className="small text-muted mt-3">{t('pu_counted_note')}</p>
      <p className="small text-muted mb-0">{t('pu_final_note')}</p>
    </>
  )
}

const PublicationUnitsModal = memo(function PublicationUnitsModal({
  show,
  handleHide,
}: {
  show: boolean
  handleHide: () => void
}) {
  const themed = useFeatureFlag('themed-modals')

  return (
    <OLModal
      animation
      show={show}
      onHide={handleHide}
      id="publication-units-modal"
      data-testid="publication-units-modal"
      themed={themed}
    >
      <PublicationUnitsContent handleHide={handleHide} />
    </OLModal>
  )
})

export default withErrorBoundary(PublicationUnitsModal)
