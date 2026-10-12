import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Notification from '@/shared/components/notification'
import MaterialIcon from '@/shared/components/material-icon'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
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

// a Git host's page for adding SSH keys; another host: its home page (its settings have them)
function keysPage(host: string) {
  if (host === 'github.com') return 'https://github.com/settings/keys'
  if (host === 'bitbucket.org')
    return 'https://bitbucket.org/account/settings/ssh-keys/'
  if (host.includes('gitlab')) return `https://${host}/-/user_settings/ssh_keys`
  return `https://${host}/`
}

/**
 * How to fix a failed sign-in to `url`'s host: SSH, a key (the user's public keys to copy, or how
 * to make one), added to the account on the host, then a retry; HTTPS, the credential manager.
 */
function SignInHelp({ url }: { url: string }) {
  const { t } = useTranslation()
  // https://host/…, ssh://user@host:port/…, user@host:path (file:// has none)
  const host = /^file:/i.test(url)
    ? undefined
    : url.match(/^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^/:]+)/i)?.[1]
  const ssh = !!host && !/^https?:/i.test(url)
  const [keys, setKeys] =
    useState<{ name: string; key: string; encrypted: boolean }[]>()
  useEffect(() => {
    if (ssh)
      getJSON('/git/ssh-keys')
        .then(found => setKeys(found.keys))
        .catch(() => setKeys([]))
  }, [ssh])
  if (!host) return null
  if (!ssh) return <p>{t('git_help_https')}</p>
  const keygen = 'ssh-keygen -t ed25519'
  return (
    <ol className="git-help">
      <li>
        {keys?.length ? t('git_help_key') : t('git_help_no_key')}
        {(keys?.length
          ? keys
          : [{ name: keygen, key: keygen, encrypted: false }]
        ).map(key => (
          <span key={key.name} className="git-help-copy">
            <code>{key.name}</code>
            <CopyToClipboard content={key.key} tooltipId={`copy-${key.name}`} />
            {key.encrypted && (
              <span className="git-muted">{t('git_help_passphrase')}</span>
            )}
          </span>
        ))}
      </li>
      <li>
        {t('git_help_add_key', { host })}{' '}
        <a href={keysPage(host)} target="_blank" rel="noreferrer">
          {t('git_help_open_host', { host })}
        </a>
      </li>
      <li>{t('git_help_retry')}</li>
    </ol>
  )
}

/** a Git error; `url`: the remote's, for the sign-in help */
export function GitErrorMessage({
  error,
  url,
}: {
  error: GitError
  url?: string
}) {
  const { t } = useTranslation()
  return (
    <Notification
      type="error"
      content={
        <>
          <p>{t(error.key)}</p>
          {error.committed && <p>{t('git_committed_not_pushed')}</p>}
          {url &&
            ['git_error_auth_failed', 'git_error_not_found'].includes(
              error.key
            ) && <SignInHelp url={url} />}
          {error.key === 'git_error_no_write_access' && (
            <p>{t('git_help_write')}</p>
          )}
          {error.detail && <pre className="git-muted mb-0">{error.detail}</pre>}
        </>
      }
    />
  )
}
