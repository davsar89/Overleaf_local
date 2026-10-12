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
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import LoadingSpinner from '@/shared/components/loading-spinner'
import MaterialIcon from '@/shared/components/material-icon'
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
  // Set up Git: the URL field has the focus, so a remote can be typed (or Enter sets up)
  const setupInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (setup) setupInput.current?.focus()
  }, [setup])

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
            {info.gitMissing && (
              <GitErrorMessage error={{ key: 'git_error_git_missing' }} />
            )}
            <p>{t('git_setup_lead')}</p>
            <ul className="git-points">
              <li>
                <MaterialIcon type="commit" />
                {t('git_setup_point_commit')}
              </li>
              <li>
                <MaterialIcon type="cloud_upload" />
                {t('git_setup_point_remote')}
              </li>
            </ul>
            <OLFormLabel htmlFor="git-setup-url">
              {t('git_remote_url')}{' '}
              <span className="fw-normal">({t('optional')})</span>
            </OLFormLabel>
            <OLFormControl
              ref={setupInput}
              id="git-setup-url"
              value={url}
              onChange={event => setUrl(event.target.value)}
              placeholder="git@github.com:user/paper.git"
            />
            <p className="git-note mt-3">
              <MaterialIcon type="key" />
              {t('git_credentials_explanation')}
            </p>
          </form>
        )}
        {info?.linked && (
          <>
            {info.problem && <GitErrorMessage error={info.problem} />}
            <div className="git-setting">
              <MaterialIcon type="folder" />
              <div className="git-setting-text">
                <span className="git-setting-title">{t('folder')}</span>
                {/* the app's own folder: its path is a project id, which says nothing */}
                {info.owned ? (
                  <span className="git-muted" title={info.folder}>
                    {t('git_folder_owned')}
                  </span>
                ) : (
                  <span className="git-path git-path-end" title={info.folder}>
                    <bdi>{info.folder}</bdi>
                  </span>
                )}
              </div>
              <div className="git-setting-actions">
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
            </div>

            <div className="git-setting">
              <MaterialIcon type="cloud" />
              <div className="git-setting-text">
                <span className="git-setting-title">
                  {t('git_remote')}{' '}
                  {remote && (
                    <span className="git-muted fw-normal">{remote.name}</span>
                  )}
                </span>
                {remote && !editing ? (
                  <>
                    <span className="git-path" title={remote.url}>
                      {remote.url}
                    </span>
                    <div className="git-tested" aria-live="polite">
                      <OLButton
                        variant="link"
                        size="sm"
                        className="p-0"
                        disabled={!!busy}
                        onClick={() =>
                          act('test', async () =>
                            setTested(
                              await runGitJob<Tested>(`${base}/test`, {})
                            )
                          )
                        }
                      >
                        {t('git_test_connection')}
                      </OLButton>
                      {busy === 'test' && <LoadingSpinner />}
                      {tested && (
                        <>
                          <span>
                            <MaterialIcon
                              type="check_circle"
                              className="git-status-A"
                            />{' '}
                            {t('git_can_read')}
                          </span>
                          {tested.write !== null && (
                            <span>
                              <MaterialIcon
                                type={tested.write ? 'check_circle' : 'cancel'}
                                className={
                                  tested.write ? 'git-status-A' : 'git-status-D'
                                }
                              />{' '}
                              {tested.write
                                ? t('git_can_write')
                                : t('git_cannot_write')}
                            </span>
                          )}
                          {tested.key && (
                            <span className="git-muted">
                              {t('git_ssh_key_used', { key: tested.key })}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {tested?.write === false && (
                      <span className="git-muted">{t('git_help_write')}</span>
                    )}
                    {tested?.detail && (
                      <pre className="git-muted mb-0">{tested.detail}</pre>
                    )}
                  </>
                ) : (
                  <form
                    id="git-remote-form"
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
                  </form>
                )}
              </div>
              <div className="git-setting-actions">
                {remote && !editing ? (
                  <OLButton
                    size="sm"
                    variant="secondary"
                    disabled={!!busy}
                    onClick={() => setEditing(true)}
                  >
                    {t('edit')}
                  </OLButton>
                ) : (
                  <>
                    {remote && (
                      <>
                        <OLButton
                          size="sm"
                          variant="danger-ghost"
                          disabled={!!busy}
                          onClick={() =>
                            act('remove', () =>
                              postGit(`${base}/remote`, { name: remote.name })
                            )
                          }
                        >
                          {t('remove')}
                        </OLButton>
                        <OLButton
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditing(false)
                            setUrl(remote.url)
                          }}
                        >
                          {t('cancel')}
                        </OLButton>
                      </>
                    )}
                    <OLButton
                      size="sm"
                      type="submit"
                      form="git-remote-form"
                      variant="primary"
                      disabled={!!busy || !url.trim()}
                    >
                      {remote ? t('save') : t('add')}
                    </OLButton>
                  </>
                )}
              </div>
            </div>

            <div className="git-setting">
              <MaterialIcon type="call_split" />
              <div className="git-setting-text">
                <span className="git-setting-title">{t('git_branch')}</span>
                <span className="git-muted">{t('git_switch_explanation')}</span>
              </div>
              <form
                className="git-setting-actions"
                onSubmit={event => {
                  event.preventDefault()
                  act('switch', () => runGitJob(`${base}/switch`, { branch }))
                }}
              >
                <OLFormSelect
                  size="sm"
                  className="w-auto"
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
                {/* only once another branch is chosen: switching changes the project's files */}
                {busy === 'switch' ? (
                  <LoadingSpinner />
                ) : (
                  branch !== info.branch && (
                    <OLButton
                      size="sm"
                      type="submit"
                      variant="primary"
                      disabled={!!busy}
                    >
                      {t('git_switch_branch')}
                    </OLButton>
                  )
                )}
              </form>
            </div>
          </>
        )}
        {error && <GitErrorMessage error={error} url={remote?.url} />}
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
