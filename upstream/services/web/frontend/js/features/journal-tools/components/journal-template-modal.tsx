import { memo, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import Notification from '@/shared/components/notification'
import LoadingSpinner from '@/shared/components/loading-spinner'
import withErrorBoundary from '@/infrastructure/error-boundary'
import {
  getJSON,
  getUserFacingMessage,
  postJSON,
} from '@/infrastructure/fetch-json'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import useAbortController from '@/shared/hooks/use-abort-controller'
import { signalWithTimeout } from '@/utils/abort-signal'
import { formatDate } from '@/utils/dates'
import { debugConsole } from '@/utils/debugging'

type Template = 'article' | 'agu'

type TemplateChange = { id: string; description: string; createdAt: string }

// Where a switch writes: main_agu.tex next to main.tex, or the main document
// itself (inPlace)
type Target = { path: string; exists: boolean; inPlace: boolean }

// GET /project/:id/journal-template (JournalTemplateController.mjs)
type TemplateState = {
  rootDocPath: string | null
  current: {
    template: Template | null
    documentClass: string | null
    journal: string | null
    journalText: string | null
  } | null
  targets: Record<Template, Target> | null
  // for an AGU main document: what differs from AGU's template
  corrections: string[] | null
  journals: string[]
  lastChange: TemplateChange | null
}

type Outcome =
  | {
      kind: 'switched'
      changes: string[]
      warnings: string[]
      path: string
      previous: string | null
    }
  | { kind: 'unchanged' }
  | { kind: 'reverted'; description: string }

// NOTE: this component is only mounted when the modal is open
function JournalTemplateContent({ handleHide }: { handleHide: () => void }) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { openDocs, openDocWithId } = useEditorManagerContext()
  const { signal } = useAbortController()
  const [state, setState] = useState<TemplateState | null>(null)
  const [template, setTemplate] = useState<Template>('agu')
  const [journal, setJournal] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmingRevert, setConfirmingRevert] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A new document reaches the file tree by a socket event, which can come
  // after the reply: it opens once the tree has it.
  const [docToOpen, setDocToOpen] = useState<string | null>(null)

  useEffect(() => {
    if (docToOpen) {
      openDocWithId(docToOpen)
        .then(doc => doc && setDocToOpen(null))
        .catch(debugConsole.error)
    }
  }, [docToOpen, openDocWithId])

  const load = useCallback(async () => {
    const state = await getJSON<TemplateState>(
      `/project/${projectId}/journal-template`,
      { signal }
    )
    setState(state)
    return state
  }, [projectId, signal])

  useEffect(() => {
    load()
      .then(({ current, journals }) => {
        // AGU is preselected: to switch to it, or to correct the document
        if (current?.journal && journals.includes(current.journal)) {
          setJournal(current.journal)
        }
      })
      .catch(error => {
        debugConsole.error(error)
        setError(getUserFacingMessage(error) ?? null)
      })
  }, [load])

  // Runs a change, then reloads what the main document now uses
  const run = useCallback(
    async (change: () => Promise<Outcome>) => {
      setBusy(true)
      setError(null)
      setOutcome(null)
      setConfirmingRevert(false)
      try {
        // The server converts its copy of the document: send every keystroke
        await openDocs.awaitBufferedOps(signalWithTimeout(signal, 5000))
        setOutcome(await change())
        await load()
      } catch (error) {
        debugConsole.error(error)
        setError(getUserFacingMessage(error as Error) ?? null)
      } finally {
        setBusy(false)
      }
    },
    [openDocs, signal, load]
  )

  const switchTemplate = () =>
    run(async () => {
      const result = await postJSON(`/project/${projectId}/journal-template`, {
        body: template === 'agu' ? { template, journal } : { template },
        signal,
      })
      if (result.unchanged) return { kind: 'unchanged' }
      setDocToOpen(result.docId)
      return {
        kind: 'switched',
        changes: result.changes,
        warnings: result.warnings,
        path: result.path,
        previous: result.previous,
      }
    })

  const revert = (change: TemplateChange) =>
    run(async () => {
      await postJSON(`/project/${projectId}/journal-template/revert`, {
        body: { labelId: change.id },
        signal,
      })
      return { kind: 'reverted', description: change.description }
    })

  const current = state?.current
  const describe = ({
    template,
    documentClass,
    journal,
    journalText,
  }: NonNullable<TemplateState['current']>) =>
    template === 'agu'
      ? [
          documentClass === 'agujournal2019'
            ? t('agu_journal')
            : `${t('agu_journal')} (${documentClass})`,
          // as written, when that is not AGU's name ("GRL")
          journal && journalText !== journal
            ? `${journal} (“${journalText}”)`
            : (journal ?? journalText),
        ]
          .filter(Boolean)
          .join(' · ')
      : documentClass === 'article'
        ? t('standard_article')
        : `\\documentclass{${documentClass ?? ''}}`
  // an AGU document's corrections, listed when its own journal is chosen
  const corrections =
    template === 'agu' &&
    current?.template === 'agu' &&
    current.journal === journal
      ? state?.corrections
      : null
  const nothingToDo =
    template === 'agu' ? corrections?.length === 0 : current?.template !== 'agu'
  const summary = nothingToDo
    ? null
    : template === 'article'
      ? t('template_switch_to_article_summary')
      : current?.template !== 'agu'
        ? t('template_switch_to_agu_summary')
        : corrections
          ? null
          : t('template_switch_correct_summary')
  const target = state?.targets?.[template]
  const where =
    nothingToDo || !target || !state?.rootDocPath
      ? null
      : target.inPlace
        ? t('template_switch_in_place', { path: target.path })
        : target.exists
          ? t('template_switch_update', { path: target.path })
          : t('template_switch_new_file', {
              path: target.path,
              original: state.rootDocPath,
            })
  const canSwitch =
    !busy &&
    current != null &&
    !nothingToDo &&
    (template === 'article' || journal !== '')

  return (
    <>
      <OLModalHeader>
        <OLModalTitle>{t('change_template')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <div className="notification-list">
          {error && <Notification type="error" content={error} />}
          {outcome?.kind === 'switched' && (
            <>
              <Notification
                type="success"
                title={t('template_changed')}
                content={
                  <>
                    <ul className="mb-0">
                      {outcome.changes.map(change => (
                        <li key={change}>{change}</li>
                      ))}
                    </ul>
                    {outcome.previous && (
                      <p className="mt-2 mb-0">
                        {t('template_now_main', {
                          path: outcome.path,
                          previous: outcome.previous,
                        })}
                      </p>
                    )}
                  </>
                }
              />
              {outcome.warnings.length > 0 && (
                <Notification
                  type="warning"
                  title={t('template_change_warnings')}
                  content={
                    <ul className="mb-0">
                      {outcome.warnings.map(warning => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  }
                />
              )}
            </>
          )}
          {outcome?.kind === 'unchanged' && (
            <Notification
              type="info"
              content={t('template_switch_nothing_to_do')}
            />
          )}
          {outcome?.kind === 'reverted' && (
            <Notification
              type="success"
              content={t('template_reverted', {
                description: outcome.description,
              })}
            />
          )}
        </div>
        {!state ? (
          !error && <LoadingSpinner />
        ) : !state.rootDocPath || !current ? (
          <Notification type="warning" content={t('pu_no_main_document')} />
        ) : (
          <>
            <p>
              {t('main_document')}: <strong>{state.rootDocPath}</strong>
              {' · '}
              {describe(current)}
            </p>
            <OLFormGroup>
              <OLFormCheckbox
                type="radio"
                id="journal-template-article"
                name="journal-template"
                label={t('standard_article')}
                checked={template === 'article'}
                onChange={() => setTemplate('article')}
              />
              <OLFormCheckbox
                type="radio"
                id="journal-template-agu"
                name="journal-template"
                label={t('agu_journal')}
                checked={template === 'agu'}
                onChange={() => setTemplate('agu')}
              />
            </OLFormGroup>
            {template === 'agu' && (
              <OLFormGroup controlId="journal-template-journal">
                <OLFormLabel>{t('journal')}</OLFormLabel>
                <OLFormSelect
                  value={journal}
                  onChange={event => setJournal(event.target.value)}
                >
                  <option value="" disabled>
                    {t('choose_a_journal')}
                  </option>
                  {state.journals.map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </OLFormSelect>
              </OLFormGroup>
            )}
            {corrections &&
              (corrections.length ? (
                <>
                  <p className="mb-1">{t('template_corrections')}</p>
                  <ul>
                    {corrections.map(correction => (
                      <li key={correction}>{correction}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>{t('template_follows_agu')}</p>
              ))}
            {template === 'article' && nothingToDo && (
              <p>{t('template_switch_nothing_to_do')}</p>
            )}
            {summary && <p>{summary}</p>}
            {where && <p className="small text-muted">{where}</p>}
            {state.lastChange && (
              <div className="border-top pt-3">
                <p className="mb-2">
                  {t('last_template_change', {
                    description: state.lastChange.description,
                    date: formatDate(state.lastChange.createdAt),
                  })}
                </p>
                {confirmingRevert ? (
                  <>
                    <p className="small">{t('template_revert_confirm')}</p>
                    <OLButton
                      variant="secondary"
                      size="sm"
                      className="me-2"
                      onClick={() => setConfirmingRevert(false)}
                    >
                      {t('cancel')}
                    </OLButton>
                    <OLButton
                      variant="danger"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        state.lastChange && revert(state.lastChange)
                      }
                    >
                      {t('revert')}
                    </OLButton>
                  </>
                ) : (
                  <OLButton
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmingRevert(true)}
                  >
                    {t('revert')}
                  </OLButton>
                )}
              </div>
            )}
          </>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={handleHide}>
          {t('close')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!canSwitch}
          isLoading={busy}
          loadingLabel={t('saving')}
          onClick={switchTemplate}
        >
          {t('switch_template')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}

const JournalTemplateModal = memo(function JournalTemplateModal({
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
      id="journal-template-modal"
      data-testid="journal-template-modal"
      themed={themed}
    >
      <JournalTemplateContent handleHide={handleHide} />
    </OLModal>
  )
})

export default withErrorBoundary(JournalTemplateModal)
