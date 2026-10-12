import { useCallback, useEffect, useState } from 'react'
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
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import LoadingSpinner from '@/shared/components/loading-spinner'
import { getJSON, postJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { GitError, GitErrorMessage, postGit, runGitJob } from './git-shared'
import type { GitInfo } from './git-sync-modal'

type Tested = {
  read: boolean
  write: boolean | null
  detail: string
  key: string | null
}

/**
 * Desktop: Git settings (folder, remote, branch, stop syncing), or Set up Git for a project that
 * has none: a repository of the app's, with an optional remote.
 */
export default function GitSettingsModal({
  show,
  onHide,
  onChanged,
}: {
  show: boolean
  onHide: () => void
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const [info, setInfo] = useState<GitInfo>()
  const [url, setUrl] = useState('')
  const [branch, setBranch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<GitError>()
  const [tested, setTested] = useState<Tested>()
  const [confirmUnlink, setConfirmUnlink] = useState(false)

  const load = useCallback(() => {
    getJSON(`/project/${projectId}/git`)
      .then((info: GitInfo) => {
        setInfo(info)
        setBranch(info.branch)
        setUrl(info.remotes?.find(r => r.name === info.remote)?.url ?? '')
      })
      .catch(() => setError({ key: 'git_error_failed' }))
  }, [projectId])
  useEffect(() => {
    if (!show) return
    setInfo(undefined)
    setError(undefined)
    setTested(undefined)
    setConfirmUnlink(false)
    load()
  }, [show, load])

  // runs one action at a time; reloads the settings after it
  const act = async (name: string, action: () => Promise<unknown>) => {
    setBusy(name)
    setError(undefined)
    try {
      await action()
      onChanged()
      load()
    } catch (error) {
      setError(error as GitError)
    } finally {
      setBusy(null)
    }
  }
  const base = `/project/${projectId}/git`
  const remote = info?.remote ?? 'origin'

  return (
    <OLModal show={show} onHide={onHide} id="git-settings-modal" animation>
      <OLModalHeader>
        <OLModalTitle as="h3">
          {info?.linked === false ? t('set_up_git') : t('git_settings')}
        </OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {!info && !error && <LoadingSpinner />}
        {info?.linked === false && (
          <form
            onSubmit={event => {
              event.preventDefault()
              act('setup', async () => {
                await postGit(`${base}/setup`, { url: url.trim() || undefined })
                onHide()
              })
            }}
          >
            <p>
              {info.gitMissing
                ? t('git_error_git_missing')
                : t('git_setup_explanation')}
            </p>
            <OLFormLabel htmlFor="git-setup-url">
              {t('git_remote_url_optional')}
            </OLFormLabel>
            <OLFormControl
              id="git-setup-url"
              value={url}
              onChange={event => setUrl(event.target.value)}
              placeholder="git@github.com:user/paper.git"
            />
            <p className="small">{t('git_credentials_explanation')}</p>
            <OLButton
              type="submit"
              variant="primary"
              disabled={!!busy || info.gitMissing}
            >
              {t('set_up_git')}
            </OLButton>
          </form>
        )}
        {info?.linked && (
          <>
            <h4>{t('folder')}</h4>
            <p>
              <code>{info.folder}</code>{' '}
              <OLButton
                variant="link"
                onClick={() =>
                  postJSON(`/project/${projectId}/show-folder`).catch(() => {})
                }
              >
                {t('show_folder')}
              </OLButton>
            </p>
            {info.problem && <GitErrorMessage error={info.problem} />}

            <h4>{t('git_remote')}</h4>
            {info.remotes.map(r => (
              <p key={r.name}>
                <strong>{r.name}</strong> <code>{r.url}</code>{' '}
                <OLButton
                  variant="link"
                  disabled={!!busy}
                  onClick={() =>
                    act('remove', () =>
                      postGit(`${base}/remote`, { name: r.name })
                    )
                  }
                >
                  {t('remove')}
                </OLButton>
              </p>
            ))}
            {info.remotes.length === 0 && <p>{t('git_no_remote')}</p>}
            <form
              className="d-flex gap-2"
              onSubmit={event => {
                event.preventDefault()
                act('remote', () =>
                  postGit(`${base}/remote`, { name: remote, url: url.trim() })
                )
              }}
            >
              <OLFormControl
                aria-label={t('git_remote_url')}
                value={url}
                onChange={event => setUrl(event.target.value)}
                placeholder="git@github.com:user/paper.git"
              />
              <OLButton
                type="submit"
                variant="secondary"
                disabled={!!busy || !url.trim()}
              >
                {info.remotes.length ? t('change') : t('add')}
              </OLButton>
            </form>
            {info.remote && (
              <p>
                <OLButton
                  variant="link"
                  disabled={!!busy}
                  onClick={() =>
                    act('test', async () =>
                      setTested(await runGitJob<Tested>(`${base}/test`, {}))
                    )
                  }
                >
                  {t('git_test_connection')}
                </OLButton>
                {busy === 'test' && <LoadingSpinner />}
                {tested && (
                  <span aria-live="polite">
                    {[
                      t('git_can_read'),
                      tested.write === true && t('git_can_write'),
                      tested.write === false && t('git_cannot_write'),
                      tested.key && t('git_ssh_key_used', { key: tested.key }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </p>
            )}
            {tested?.detail && <pre>{tested.detail}</pre>}

            <h4>{t('git_branch')}</h4>
            <form
              className="d-flex gap-2"
              onSubmit={event => {
                event.preventDefault()
                act('switch', () => runGitJob(`${base}/switch`, { branch }))
              }}
            >
              <OLFormSelect
                aria-label={t('git_branch')}
                value={branch}
                onChange={event => setBranch(event.target.value)}
              >
                {[...new Set([info.branch, ...info.branches])].map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </OLFormSelect>
              <OLButton
                type="submit"
                variant="secondary"
                disabled={!!busy || branch === info.branch}
              >
                {t('git_switch_branch')}
              </OLButton>
            </form>
            <p className="small">{t('git_switch_explanation')}</p>
            {busy === 'switch' && <LoadingSpinner />}
          </>
        )}
        {error && <GitErrorMessage error={error} />}
      </OLModalBody>
      <OLModalFooter>
        {info?.linked && (
          <OLButton
            variant={confirmUnlink ? 'danger' : 'secondary'}
            className="me-auto"
            disabled={!!busy}
            onClick={() =>
              confirmUnlink
                ? act('unlink', async () => {
                    await postGit(`${base}/unlink`)
                    onHide()
                  })
                : setConfirmUnlink(true)
            }
          >
            {confirmUnlink ? t('git_unlink_confirm') : t('git_unlink')}
          </OLButton>
        )}
        <OLButton variant="secondary" onClick={onHide}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
