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
import OLIconButton from '@/shared/components/ol/ol-icon-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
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
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import useAbortController from '@/shared/hooks/use-abort-controller'
import { signalWithTimeout } from '@/utils/abort-signal'
import { debugConsole } from '@/utils/debugging'
import {
  editAuthor,
  listProblem,
  numberAffiliations,
} from '../../../../../app/src/Features/JournalTemplates/AuthorList.mjs'
import type {
  Author,
  AuthorList,
} from '../../../../../app/src/Features/JournalTemplates/AuthorList.mjs'

// GET /project/:id/authors (JournalTemplateController.mjs)
type AuthorsState = {
  path: string
  format: 'agu' | 'copernicus' | 'authblk' | 'superscript' | 'freeform' | null
  documentClass?: string | null
  list?: AuthorList
  unmatched?: { name: string; email: string }[]
  locked?: boolean
  block?: string
}

// The dialog's rows: affiliations by key, so removing one keeps the others;
// `read` is the author as the document gave it, to carry its notes over.
type Row = {
  key: number
  read: Author | null
  name: string[]
  affiliations: number[]
  corresponding: boolean
  email: string
}
type Place = { key: number; text: string }

let nextKey = 0

/** The rows as an author list, with each author's notes following its edits. */
function toList(rows: Row[], places: Place[]): AuthorList {
  const keys = places.map(p => p.key)
  return {
    affiliations: places.map(p => p.text.trim()),
    authors: rows.map(row => {
      const name = row.name.map(part => part.trim())
      const email = row.corresponding ? row.email.trim() : ''
      const affiliations = row.affiliations
        .map(key => keys.indexOf(key))
        .filter(i => i !== -1)
      return row.read
        ? { ...editAuthor(row.read, { name, email }), affiliations }
        : { name, notes: '', affiliations, email, emailNote: '' }
    }),
  }
}

// NOTE: this component is only mounted when the modal is open
function AuthorsContent({ handleHide }: { handleHide: () => void }) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { startCompile } = useDetachCompileContext()
  const { openDocs } = useEditorManagerContext()
  const { signal } = useAbortController()
  const [state, setState] = useState<AuthorsState | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const load = async () => {
      // the server reads its copy of the document: send every keystroke first
      await openDocs.awaitBufferedOps(signalWithTimeout(signal, 5000))
      const state = await getJSON<AuthorsState>(`/project/${projectId}/authors`, {
        signal,
      })
      const placeKeys = (state.list?.affiliations ?? []).map(() => nextKey++)
      setPlaces(
        (state.list?.affiliations ?? []).map((text, i) => ({
          key: placeKeys[i],
          text,
        }))
      )
      setRows(
        (state.list?.authors ?? []).map(author => ({
          key: nextKey++,
          read: author,
          name: author.name.map(part => part.trim()),
          affiliations: author.affiliations.map(i => placeKeys[i]),
          corresponding: author.email !== '',
          email: author.email,
        }))
      )
      setState(state)
    }
    load().catch(error => {
      debugConsole.error(error)
      setError(getUserFacingMessage(error) ?? null)
    })
  }, [projectId, signal, openDocs])

  const list = useMemo(() => toList(rows, places), [rows, places])
  // the numbers the document will show: by first use, walking the authors
  const numbers = useMemo(() => {
    const { order } = numberAffiliations(list)
    return places.map((_, i) => order.indexOf(i) + 1)
  }, [list, places])
  // what keeps Save off (the server checks the same)
  const unaddressed = rows.find(row => row.corresponding && !row.email.trim())
  const problem = !state?.format
    ? null
    : unaddressed
      ? t('authors_corresponding_needs_email', {
          name: unaddressed.name.join(' ').trim(),
        })
      : listProblem(list, state.format)

  const copernicus = state?.format === 'copernicus'
  const update = (key: number, change: Partial<Row>) =>
    setRows(rows => rows.map(row => (row.key === key ? { ...row, ...change } : row)))
  const move = (from: number, to: number) =>
    setRows(rows => {
      const moved = [...rows]
      moved.splice(to, 0, moved.splice(from, 1)[0])
      return moved
    })
  const addAuthor = () =>
    setRows(rows => [
      ...rows,
      {
        key: nextKey++,
        read: null,
        name: copernicus ? ['', ''] : [''],
        affiliations: [],
        corresponding: false,
        email: '',
      },
    ])
  const addPlace = () => setPlaces(places => [...places, { key: nextKey++, text: '' }])
  const removePlace = (key: number) => {
    setPlaces(places => places.filter(p => p.key !== key))
    setRows(rows =>
      rows.map(row => ({
        ...row,
        affiliations: row.affiliations.filter(k => k !== key),
      }))
    )
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await openDocs.awaitBufferedOps(signalWithTimeout(signal, 5000))
      await postJSON(`/project/${projectId}/authors`, {
        body: { block: state?.block ?? '', list },
        signal,
      })
      startCompile()
      handleHide()
    } catch (error) {
      debugConsole.error(error)
      setError(getUserFacingMessage(error as Error) ?? null)
      setBusy(false)
    }
  }

  const supported = state?.format != null
  return (
    <>
      <OLModalHeader>
        <OLModalTitle>{t('authors_and_affiliations')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {error && <Notification type="error" content={error} />}
        {!state ? (
          !error && <LoadingSpinner />
        ) : !supported ? (
          <Notification
            type="warning"
            content={t('authors_unsupported_class', {
              documentClass: state.documentClass ?? '',
            })}
          />
        ) : (
          <>
            <p>
              {t('main_document')}: <strong>{state.path}</strong>
            </p>
            {!state.locked && (
              <p className="small text-muted">
                {t(
                  state.format === 'freeform'
                    ? 'authors_freeform_note'
                    : 'authors_rewrite_note'
                )}
              </p>
            )}
            {!!state.unmatched?.length && (
              <Notification
                type="warning"
                content={
                  <>
                    {t('authors_unmatched_correspondence')}
                    <ul className="mb-0">
                      {state.unmatched.map(c => (
                        <li key={`${c.name} ${c.email}`}>
                          {c.name} ({c.email})
                        </li>
                      ))}
                    </ul>
                  </>
                }
              />
            )}
            <h3 className="h5">{t('authors')}</h3>
            <ol className="list-unstyled" data-testid="authors-list">
              {rows.map((row, k) => (
                <li key={row.key} className="border rounded p-2 mb-2">
                  <div className="d-flex gap-2 align-items-center">
                    <span className="text-muted">{k + 1}.</span>
                    {row.name.map((part, i) => (
                      <OLFormControl
                        key={i}
                        aria-label={
                          copernicus
                            ? t(i === 0 ? 'given_name' : 'family_name')
                            : t('name')
                        }
                        placeholder={
                          copernicus
                            ? t(i === 0 ? 'given_name' : 'family_name')
                            : t('name')
                        }
                        value={part}
                        onChange={event =>
                          update(row.key, {
                            name: row.name.map((p, j) =>
                              j === i ? event.target.value : p
                            ),
                          })
                        }
                      />
                    ))}
                    <OLIconButton
                      icon="arrow_upward"
                      variant="ghost"
                      size="sm"
                      accessibilityLabel={t('move_up')}
                      disabled={k === 0}
                      onClick={() => move(k, k - 1)}
                    />
                    <OLIconButton
                      icon="arrow_downward"
                      variant="ghost"
                      size="sm"
                      accessibilityLabel={t('move_down')}
                      disabled={k === rows.length - 1}
                      onClick={() => move(k, k + 1)}
                    />
                    <OLIconButton
                      icon="delete"
                      variant="ghost"
                      size="sm"
                      accessibilityLabel={t('remove')}
                      onClick={() =>
                        setRows(rows => rows.filter(r => r.key !== row.key))
                      }
                    />
                  </div>
                  <div className="d-flex flex-wrap column-gap-3 mt-1">
                    {places.map((place, i) => (
                      <OLFormCheckbox
                        key={place.key}
                        id={`author-${row.key}-affiliation-${place.key}`}
                        label={`${numbers[i] || '–'} ${place.text || '…'}`}
                        checked={row.affiliations.includes(place.key)}
                        onChange={event =>
                          update(row.key, {
                            affiliations: event.target.checked
                              ? [...row.affiliations, place.key]
                              : row.affiliations.filter(k => k !== place.key),
                          })
                        }
                      />
                    ))}
                  </div>
                  <div className="d-flex gap-2 align-items-center mt-1">
                    <OLFormCheckbox
                      id={`author-${row.key}-corresponding`}
                      label={t('corresponding_author')}
                      checked={row.corresponding}
                      onChange={event =>
                        update(row.key, { corresponding: event.target.checked })
                      }
                    />
                    {row.corresponding && (
                      <OLFormControl
                        type="email"
                        size="sm"
                        aria-label={t('email')}
                        placeholder={t('email')}
                        value={row.email}
                        onChange={event =>
                          update(row.key, { email: event.target.value })
                        }
                      />
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <OLButton variant="secondary" size="sm" onClick={addAuthor}>
              {t('add_author')}
            </OLButton>
            <h3 className="h5 mt-4">{t('affiliations')}</h3>
            <ul className="list-unstyled" data-testid="affiliations-list">
              {places.map((place, i) => (
                <li key={place.key} className="d-flex gap-2 align-items-center mb-2">
                  <span className="text-muted text-nowrap">
                    {numbers[i] || t('affiliation_unused')}
                  </span>
                  <OLFormControl
                    aria-label={t('affiliation')}
                    value={place.text}
                    onChange={event =>
                      setPlaces(places =>
                        places.map(p =>
                          p.key === place.key
                            ? { ...p, text: event.target.value }
                            : p
                        )
                      )
                    }
                  />
                  <OLIconButton
                    icon="delete"
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={t('remove')}
                    onClick={() => removePlace(place.key)}
                  />
                </li>
              ))}
            </ul>
            <OLButton variant="secondary" size="sm" onClick={addPlace}>
              {t('add_affiliation')}
            </OLButton>
            <p className="small text-muted mt-3 mb-0">{t('authors_locked_note')}</p>
          </>
        )}
      </OLModalBody>
      <OLModalFooter>
        {problem && (
          <span className="small text-muted me-auto" data-testid="authors-problem">
            {problem}
          </span>
        )}
        <OLButton variant="secondary" onClick={handleHide}>
          {t('close')}
        </OLButton>
        {supported && (
          <OLButton
            variant="primary"
            disabled={busy || problem != null}
            isLoading={busy}
            loadingLabel={t('saving')}
            onClick={save}
          >
            {t('save')}
          </OLButton>
        )}
      </OLModalFooter>
    </>
  )
}

const AuthorsModal = memo(function AuthorsModal({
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
      scrollable
      size="lg"
      show={show}
      onHide={handleHide}
      id="authors-modal"
      data-testid="authors-modal"
      themed={themed}
    >
      <AuthorsContent handleHide={handleHide} />
    </OLModal>
  )
})

export default withErrorBoundary(AuthorsModal)
