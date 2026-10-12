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
import OLFormText from '@/shared/components/ol/ol-form-text'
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
 * Desktop: Git settings (folder, the remote Sync uses, branch, stop syncing), or Set up Git for a
 * project that has none: a repository of the app's, with an optional remote.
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
  const [editing, setEditing] = useState(false)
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
        setEditing(false)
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
  const remote = info?.remotes?.find(r => r.name === info.remote)
  const setup = info?.linked === false

  return (
    <OLModal show={show} onHide={onHide} id="git-settings-modal" animation>
      <OLModalHeader>
        <OLModalTitle as="h3">
          {setup ? t('set_up_git') : t('git_settings')}
        </OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {!info && !error && <LoadingSpinner />}
        {setup && (
          <form
            id="git-setup-form"
            onSubmit={event => {
              event.preventDefault()
              act('setup', async () => {
                await postGit(`${base}/setup`, { url: url.trim() || undefined })
                onHide()
              })
            }}
          >
            <p className="git-muted">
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
            <OLFormText>{t('git_credentials_explanation')}</OLFormText>
          </form>
        )}
        {info?.linked && (
          <>
            {info.problem && <GitErrorMessage error={info.problem} />}
            <div className="git-settings-row">
              <span>{t('folder')}</span>
              <div className="d-flex align-items-center gap-2">
                <span
                  className="git-path git-path-end flex-grow-1"
                  title={info.folder}
                >
                  <bdi>{info.folder}</bdi>
                </span>
                <OLButton
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    postJSON(`/project/${projectId}/show-folder`).catch(
                      () => {}
                    )
                  }
                >
                  {t('open_folder')}
                </OLButton>
              </div>
              {info.owned && (
                <span className="git-muted">{t('git_folder_owned')}</span>
              )}
            </div>

            <div className="git-settings-row">
              <span>{t('git_remote')}</span>
              {remote && !editing ? (
                <div className="d-flex align-items-center gap-2">
                  <strong>{remote.name}</strong>
                  <span className="git-path flex-grow-1" title={remote.url}>
                    {remote.url}
                  </span>
                  <OLButton
                    size="sm"
                    variant="secondary"
                    disabled={!!busy}
                    onClick={() => setEditing(true)}
                  >
                    {t('edit')}
                  </OLButton>
                  <OLButton
                    size="sm"
                    variant="secondary"
                    disabled={!!busy}
                    onClick={() =>
                      act('remove', () =>
                        postGit(`${base}/remote`, { name: remote.name })
                      )
                    }
                  >
                    {t('remove')}
                  </OLButton>
                </div>
              ) : (
                <form
                  className="d-flex gap-2"
                  onSubmit={event => {
                    event.preventDefault()
                    act('remote', () =>
                      postGit(`${base}/remote`, {
                        name: remote?.name ?? 'origin',
                        url: url.trim(),
                      })
                    )
                  }}
                >
                  <OLFormControl
                    size="sm"
                    aria-label={t('git_remote_url')}
                    value={url}
                    onChange={event => setUrl(event.target.value)}
                    placeholder="git@github.com:user/paper.git"
                  />
                  <OLButton
                    size="sm"
                    type="submit"
                    variant="primary"
                    disabled={!!busy || !url.trim()}
                  >
                    {remote ? t('save') : t('add')}
                  </OLButton>
                  {remote && (
                    <OLButton
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditing(false)}
                    >
                      {t('cancel')}
                    </OLButton>
                  )}
                </form>
              )}
              {remote && !editing && (
                <div className="d-flex align-items-center gap-2">
                  <OLButton
                    size="sm"
                    variant="secondary"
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
                    <span className="git-muted" aria-live="polite">
                      {[
                        t('git_can_read'),
                        tested.write === true && t('git_can_write'),
                        tested.write === false && t('git_cannot_write'),
                        tested.key &&
                          t('git_ssh_key_used', { key: tested.key }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </div>
              )}
              {tested?.detail && (
                <pre className="git-muted mb-0">{tested.detail}</pre>
              )}
            </div>

            <div className="git-settings-row">
              <span>{t('git_branch')}</span>
              <form
                className="d-flex gap-2"
                onSubmit={event => {
                  event.preventDefault()
                  act('switch', () => runGitJob(`${base}/switch`, { branch }))
                }}
              >
                <OLFormSelect
                  size="sm"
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
                  size="sm"
                  type="submit"
                  variant="secondary"
                  disabled={!!busy || branch === info.branch}
                >
                  {t('git_switch_branch')}
                </OLButton>
              </form>
              <span className="git-muted">{t('git_switch_explanation')}</span>
              {busy === 'switch' && <LoadingSpinner />}
            </div>
          </>
        )}
        {error && <GitErrorMessage error={error} />}
      </OLModalBody>
      <OLModalFooter>
        {info?.linked && (
          <OLButton
            variant={confirmUnlink ? 'danger' : 'danger-ghost'}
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
          {setup ? t('cancel') : t('close')}
        </OLButton>
        {setup && (
          <OLButton
            type="submit"
            form="git-setup-form"
            variant="primary"
            disabled={!!busy || info.gitMissing}
          >
            {t('set_up_git')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
