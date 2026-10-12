import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import LoadingSpinner from '@/shared/components/loading-spinner'
import MaterialIcon from '@/shared/components/material-icon'
import Notification from '@/shared/components/notification'
import { getJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { GitError, GitErrorMessage, GitRoute, runGitJob } from './git-shared'

export type GitChange = { status: 'A' | 'M' | 'D'; path: string }
export type GitInfo = {
  linked: boolean
  gitMissing?: boolean
  owned: boolean
  folder: string
  branch: string
  branches: string[]
  remote: string | null
  remotes: { name: string; url: string }[]
  problem: (GitError & { code: string }) | null
  changes: GitChange[]
  message: string
}
// commits the project doesn't have yet (the background check), the newest first
export type Incoming = {
  count: number
  commits: { id: string; author: string; when: string; subject: string }[]
  remote: string | null
}
type SyncResult = {
  changes: GitChange[]
  pulled: number
  pushed: boolean
  conflict: string[] | null
  remote: string | null
}

const SHOWN = 15 // changed files listed; the rest are counted

/**
 * Desktop: Sync with Git. A summary first (branch, remote, the project's changes, a commit message
 * filled in from them; Enter syncs), then the phases, then the result: what was committed, pulled
 * and pushed, or the conflicting files with a choice of side. `incoming`: the commits a Sync
 * would bring, before it runs.
 */
export default function GitSyncModal({
  show,
  onHide,
  incoming,
}: {
  show: boolean
  onHide: () => void
  incoming?: Incoming
}) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const [info, setInfo] = useState<GitInfo>()
  const [message, setMessage] = useState('')
  const [phase, setPhase] = useState<string | null>(null)
  const [result, setResult] = useState<SyncResult>()
  const [error, setError] = useState<GitError>()
  // "Merge both histories" holds for the rest of this Sync: Keep my version … retries that merge
  const [allowUnrelated, setAllowUnrelated] = useState(false)

  const load = useCallback(() => {
    setInfo(undefined)
    setResult(undefined)
    setError(undefined)
    setAllowUnrelated(false)
    getJSON(`/project/${projectId}/git?summary=1`)
      .then((info: GitInfo) => {
        setInfo(info)
        setMessage(info.message)
      })
      .catch(() => setError({ key: 'git_error_failed' }))
  }, [projectId])
  useEffect(() => {
    if (show) load()
  }, [show, load])
  // Enter syncs: the Sync button has the focus once the summary is there, then Close once done
  const submit = useRef<HTMLButtonElement>(null)
  const done = result && !result.conflict
  useEffect(() => {
    if (done || (info && !info.problem)) submit.current?.focus()
  }, [info, done])

  const run = async (url: string, body: Record<string, unknown>) => {
    setPhase('start')
    setError(undefined)
    setResult(undefined)
    try {
      return await runGitJob<SyncResult>(url, body, job =>
        setPhase(job.phase ?? 'start')
      )
    } catch (error) {
      setError(error as GitError)
    } finally {
      setPhase(null)
    }
  }
  const sync = async (options: Record<string, unknown> = {}) =>
    setResult(
      await run(`/project/${projectId}/git/sync`, {
        message,
        allowUnrelated,
        ...options,
      })
    )
  const follow = async () => {
    await run(`/project/${projectId}/git/follow`, {})
    load()
  }

  const remote = info?.remotes.find(r => r.name === info.remote)
  const summary =
    result &&
    [
      result.changes.length > 0 &&
        t('git_result_committed', { count: result.changes.length }),
      result.pulled > 0 && t('git_result_pulled', { count: result.pulled }),
      result.pushed &&
        t('git_result_pushed', { remote: result.remote, branch: info?.branch }),
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <OLModal show={show} onHide={onHide} id="git-sync-modal" animation>
      <form
        onSubmit={event => {
          event.preventDefault()
          if (!phase && !done && !info?.problem) sync()
        }}
      >
        <OLModalHeader>
          <OLModalTitle as="h3">{t('sync_with_git')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          {!info && !error && <LoadingSpinner />}
          {info && (
            <>
              <GitRoute branch={info.branch} remote={remote} />
              {/* the notice of incoming commits says it instead */}
              {!done && !incoming && (
                <p className="git-muted">
                  {info.remote
                    ? t('git_sync_to_remote')
                    : t('git_sync_no_remote')}
                </p>
              )}
            </>
          )}
          {incoming && !result && (
            <Notification
              type="info"
              className="mb-3"
              title={t('git_incoming', { count: incoming.count })}
              content={
                <>
                  <ul className="git-commits">
                    {incoming.commits.map(commit => (
                      <li key={commit.id}>
                        <span className="text-truncate" title={commit.subject}>
                          {commit.subject}
                        </span>
                        <span className="git-muted text-nowrap">
                          {commit.author}, {commit.when}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {t('git_incoming_explanation')}
                </>
              }
            />
          )}
          {info?.problem && (
            <>
              <GitErrorMessage error={info.problem} />
              {info.problem.code === 'branch_changed' && (
                <OLButton
                  variant="secondary"
                  onClick={follow}
                  disabled={!!phase}
                >
                  {t('git_follow_branch', { branch: info.problem.detail })}
                </OLButton>
              )}
            </>
          )}
          {info && !info.problem && !result && (
            <>
              {info.changes.length === 0 ? (
                <p className="d-flex align-items-center gap-2">
                  <MaterialIcon type="check_circle" className="git-status-A" />
                  {t('git_no_changes')}
                </p>
              ) : (
                <ul className="git-changes">
                  {info.changes.slice(0, SHOWN).map(change => (
                    <li key={change.path}>
                      <span
                        className={`git-status git-status-${change.status}`}
                      >
                        {change.status}
                      </span>
                      <span className="text-truncate" title={change.path}>
                        {change.path}
                      </span>
                    </li>
                  ))}
                  {info.changes.length > SHOWN && (
                    <li className="git-muted">
                      {t('git_n_more', { count: info.changes.length - SHOWN })}
                    </li>
                  )}
                </ul>
              )}
              {info.changes.length > 0 && (
                <>
                  <OLFormLabel htmlFor="git-commit-message">
                    {t('git_commit_message')}
                  </OLFormLabel>
                  <OLFormControl
                    id="git-commit-message"
                    className="mb-3"
                    value={message}
                    onChange={event => setMessage(event.target.value)}
                  />
                </>
              )}
            </>
          )}
          {phase && (
            <div aria-live="polite">
              <LoadingSpinner loadingText={t(`git_phase_${phase}`)} />
            </div>
          )}
          {done && (
            <div className="git-done" aria-live="polite">
              <MaterialIcon type="check_circle" />
              <strong>
                {summary ? t('git_synced') : t('git_result_nothing')}
              </strong>
              {summary && <span className="git-muted">{summary}</span>}
            </div>
          )}
          {result?.conflict && (
            <div aria-live="polite">
              <Notification
                type="warning"
                content={
                  <>
                    <p>{t('git_conflict_explanation')}</p>
                    <ul className="git-changes">
                      {result.conflict.map(file => (
                        <li key={file}>{file}</li>
                      ))}
                    </ul>
                  </>
                }
              />
              <div className="d-flex gap-2">
                <OLButton
                  variant="primary"
                  onClick={() => sync({ resolve: 'mine' })}
                >
                  {t('git_keep_mine')}
                </OLButton>
                <OLButton
                  variant="secondary"
                  onClick={() => sync({ resolve: 'theirs' })}
                >
                  {t('git_use_theirs')}
                </OLButton>
              </div>
            </div>
          )}
          {error && (
            <>
              <GitErrorMessage error={error} url={remote?.url} />
              {error.key === 'git_error_unrelated_histories' && (
                <OLButton
                  variant="secondary"
                  onClick={() => {
                    setAllowUnrelated(true)
                    sync({ allowUnrelated: true })
                  }}
                >
                  {t('git_merge_histories')}
                </OLButton>
              )}
            </>
          )}
        </OLModalBody>
        <OLModalFooter>
          {done ? (
            <OLButton ref={submit} variant="primary" onClick={onHide}>
              {t('close')}
            </OLButton>
          ) : (
            <>
              <OLButton variant="secondary" onClick={onHide}>
                {incoming ? t('not_now') : t('cancel')}
              </OLButton>
              <OLButton
                ref={submit}
                type="submit"
                variant="primary"
                disabled={
                  !info || !!info.problem || !!phase || !!result?.conflict
                }
                leadingIcon="sync"
              >
                {t('sync')}
              </OLButton>
            </>
          )}
        </OLModalFooter>
      </form>
    </OLModal>
  )
}
