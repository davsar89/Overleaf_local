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
import { getJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { GitError, GitErrorMessage, runGitJob } from './git-shared'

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
 * and pushed, or the conflicting files with a choice of side.
 */
export default function GitSyncModal({
  show,
  onHide,
}: {
  show: boolean
  onHide: () => void
}) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const [info, setInfo] = useState<GitInfo>()
  const [message, setMessage] = useState('')
  const [phase, setPhase] = useState<string | null>(null)
  const [result, setResult] = useState<SyncResult>()
  const [error, setError] = useState<GitError>()

  const load = useCallback(() => {
    setInfo(undefined)
    setResult(undefined)
    setError(undefined)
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
  // Enter syncs: the Sync button has the focus once the summary is there
  const submit = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (info && !info.problem) submit.current?.focus()
  }, [info])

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
      await run(`/project/${projectId}/git/sync`, { message, ...options })
    )
  const follow = async () => {
    await run(`/project/${projectId}/git/follow`, {})
    load()
  }

  const done = result && !result.conflict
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
            <p>
              {info.remote
                ? t('git_sync_to_remote', {
                    branch: info.branch,
                    remote: info.remote,
                    url: info.remotes.find(r => r.name === info.remote)?.url,
                  })
                : t('git_sync_no_remote', { branch: info.branch })}
            </p>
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
                <p>{t('git_no_changes')}</p>
              ) : (
                <ul>
                  {info.changes.slice(0, SHOWN).map(change => (
                    <li key={change.path}>
                      <span>{change.status}</span> {change.path}
                    </li>
                  ))}
                  {info.changes.length > SHOWN && (
                    <li>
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
                    value={message}
                    onChange={event => setMessage(event.target.value)}
                  />
                </>
              )}
            </>
          )}
          {phase && (
            <p aria-live="polite">
              <LoadingSpinner /> {t(`git_phase_${phase}`)}
            </p>
          )}
          {done && (
            <p aria-live="polite">{summary || t('git_result_nothing')}</p>
          )}
          {result?.conflict && (
            <div aria-live="polite">
              <p>{t('git_conflict_explanation')}</p>
              <ul>
                {result.conflict.map(file => (
                  <li key={file}>{file}</li>
                ))}
              </ul>
              <OLButton
                variant="primary"
                onClick={() => sync({ resolve: 'mine' })}
              >
                {t('git_keep_mine')}
              </OLButton>{' '}
              <OLButton
                variant="secondary"
                onClick={() => sync({ resolve: 'theirs' })}
              >
                {t('git_use_theirs')}
              </OLButton>
            </div>
          )}
          {error && (
            <>
              <GitErrorMessage error={error} />
              {error.key === 'git_error_unrelated_histories' && (
                <OLButton
                  variant="secondary"
                  onClick={() => sync({ allowUnrelated: true })}
                >
                  {t('git_merge_histories')}
                </OLButton>
              )}
            </>
          )}
        </OLModalBody>
        <OLModalFooter>
          <OLButton variant="secondary" onClick={onHide}>
            {done ? t('close') : t('cancel')}
          </OLButton>
          {!done && (
            <OLButton
              ref={submit}
              type="submit"
              variant="primary"
              disabled={
                !info || !!info.problem || !!phase || !!result?.conflict
              }
            >
              {t('sync')}
            </OLButton>
          )}
        </OLModalFooter>
      </form>
    </OLModal>
  )
}
