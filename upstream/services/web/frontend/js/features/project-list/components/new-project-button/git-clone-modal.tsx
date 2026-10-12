import { useEffect, useRef, useState } from 'react'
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
import OLFormText from '@/shared/components/ol/ol-form-text'
import LoadingSpinner from '@/shared/components/loading-spinner'
import MaterialIcon from '@/shared/components/material-icon'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import {
  GitError,
  GitErrorMessage,
  runGitJob,
} from '@/features/git-sync/components/git-shared'

/**
 * Desktop: a new project from a Git repository (any host, HTTPS or SSH), cloned on this computer.
 * The project syncs with it (Tools ▸ Sync with Git).
 */
function GitCloneModal({
  onHide,
  openProject,
}: {
  onHide: () => void
  openProject: (id: string) => void
}) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const [url, setUrl] = useState('')
  const urlInput = useRef<HTMLInputElement>(null)
  useEffect(() => urlInput.current?.focus(), [])
  const [branch, setBranch] = useState('')
  const [percent, setPercent] = useState<number | null>(null)
  const [cloning, setCloning] = useState(false)
  const [error, setError] = useState<GitError>()

  const clone = async () => {
    setCloning(true)
    setError(undefined)
    try {
      const { projectId } = await runGitJob<{ projectId: string }>(
        '/project/new/git-clone',
        { url: url.trim(), branch: branch.trim() || undefined },
        job => setPercent(job.percent)
      )
      openProject(projectId)
    } catch (error) {
      setError(error as GitError)
      setCloning(false)
    }
  }

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="git-clone-modal"
      backdrop="static"
      themed={themed}
    >
      <form
        onSubmit={event => {
          event.preventDefault()
          if (!cloning && url.trim()) clone()
        }}
      >
        <OLModalHeader>
          <OLModalTitle as="h3">{t('git_clone_title')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          <p className="git-muted">{t('git_clone_lead')}</p>
          <OLFormLabel htmlFor="git-clone-url">
            {t('git_repository_url')}
          </OLFormLabel>
          <OLFormControl
            ref={urlInput}
            id="git-clone-url"
            value={url}
            onChange={event => setUrl(event.target.value)}
            placeholder="https://github.com/user/paper.git"
          />
          <OLFormText>{t('git_url_help')}</OLFormText>
          <OLFormLabel htmlFor="git-clone-branch" className="mt-3">
            {t('git_branch')}{' '}
            <span className="fw-normal">({t('optional')})</span>
          </OLFormLabel>
          <OLFormControl
            id="git-clone-branch"
            value={branch}
            onChange={event => setBranch(event.target.value)}
            placeholder={t('git_default_branch')}
          />
          <p className="git-note mt-4">
            <MaterialIcon type="key" />
            {t('git_credentials_explanation')}
          </p>
          {cloning && (
            <div aria-live="polite">
              <LoadingSpinner
                loadingText={`${t('git_cloning')} ${percent == null ? '' : `${percent}%`}`}
              />
            </div>
          )}
          {error && <GitErrorMessage error={error} url={url.trim()} />}
        </OLModalBody>
        <OLModalFooter>
          <OLButton variant="secondary" onClick={onHide}>
            {t('cancel')}
          </OLButton>
          <OLButton
            type="submit"
            variant="primary"
            disabled={cloning || !url.trim()}
          >
            {t('clone')}
          </OLButton>
        </OLModalFooter>
      </form>
    </OLModal>
  )
}

export default GitCloneModal
