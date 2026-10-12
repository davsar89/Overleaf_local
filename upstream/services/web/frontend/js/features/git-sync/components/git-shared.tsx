import { useTranslation } from 'react-i18next'
import Notification from '@/shared/components/notification'
import MaterialIcon from '@/shared/components/material-icon'
import { FetchError, getJSON, postJSON } from '@/infrastructure/fetch-json'

// Desktop: talking to GitSyncController. An error is a locale key (git_error_<reason>) and git's
// own last lines; `committed`: the edits are committed in the folder, only the push failed.
export type GitError = { key: string; detail?: string; committed?: boolean }
export type GitJob = { phase: string | null; percent: number | null }

const asGitError = (error: unknown): GitError =>
  error instanceof FetchError && error.data?.key
    ? error.data
    : { key: 'git_error_failed', detail: String(error) }

/** POSTs a slow Git operation and waits for its result; throws a GitError */
export async function runGitJob<T>(
  url: string,
  body: Record<string, unknown>,
  onUpdate?: (job: GitJob) => void
): Promise<T> {
  let jobId: string
  try {
    ;({ jobId } = await postJSON(url, { body }))
  } catch (error) {
    throw asGitError(error)
  }
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, 400))
    const job = await getJSON(`/git/job/${jobId}`).catch(error => {
      throw asGitError(error)
    })
    onUpdate?.(job)
    if (job.done) {
      if (job.error) throw job.error
      return job.result
    }
  }
}

/** a quick Git request (setup, remote, unlink); throws a GitError */
export const postGit = (url: string, body: Record<string, unknown> = {}) =>
  postJSON(url, { body }).catch(error => {
    throw asGitError(error)
  })

/** a card: branch → remote and its URL (cut to one line, whole on hover); `extra` follows */
export function GitRoute({
  branch,
  remote,
  extra,
}: {
  branch: string
  remote?: { name: string; url: string } | null
  extra?: string
}) {
  const { t } = useTranslation()
  return (
    <div className="git-card">
      <MaterialIcon type="call_split" />
      <strong>{branch || t('git_error_detached_head')}</strong>
      <MaterialIcon type="arrow_forward" />
      {remote ? (
        <>
          <strong>{remote.name}</strong>
          <span className="git-path" title={remote.url}>
            {remote.url}
          </span>
        </>
      ) : (
        <span className="git-muted">{t('git_no_remote')}</span>
      )}
      {extra && <span className="git-muted ms-auto text-nowrap">{extra}</span>}
    </div>
  )
}

export function GitErrorMessage({ error }: { error: GitError }) {
  const { t } = useTranslation()
  return (
    <Notification
      type="error"
      content={
        <>
          <p>{t(error.key)}</p>
          {error.committed && <p>{t('git_committed_not_pushed')}</p>}
          {error.detail && <pre>{error.detail}</pre>}
        </>
      }
    />
  )
}
