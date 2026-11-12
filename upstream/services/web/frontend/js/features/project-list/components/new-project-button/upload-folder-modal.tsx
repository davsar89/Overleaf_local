import { useState } from 'react'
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
import Notification from '@/shared/components/notification'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import getMeta from '@/utils/meta'
import { useRefWithAutoFocus } from '@/shared/hooks/use-ref-with-auto-focus'
import { GitError, runGitJob } from '@/features/git-sync/components/git-shared'

declare global {
  interface Window {
    // desktop-preload.cjs, in the desktop app only: the system's folder chooser
    desktop?: { chooseFolder: () => Promise<string | null> }
  }
}

/**
 * Desktop: a folder on disk becomes a project and stays its folder: the editor saves into it, and
 * what other programs save there appears in the editor (FolderLink). The desktop app picks the
 * folder with the system's chooser; a path can also be typed or pasted.
 */
function UploadFolderModal({
  onHide,
  openProject,
}: {
  onHide: () => void
  openProject: (id: string) => void
}) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const [path, setPath] = useState('')
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<GitError>()
  const { autoFocusedRef } = useRefWithAutoFocus<HTMLInputElement>()

  const open = async (folder: string) => {
    if (!folder.trim()) return
    setOpening(true)
    setError(undefined)
    try {
      const { projectId } = await runGitJob<{ projectId: string }>(
        '/project/new/open-folder',
        { path: folder }
      )
      openProject(projectId)
    } catch (error) {
      setError(error as GitError)
      setOpening(false)
    }
  }
  const browse = async () => {
    const chosen = await window.desktop?.chooseFolder()
    if (!chosen) return
    setPath(chosen)
    open(chosen)
  }
  const { maxEntitiesPerProject } = getMeta('ol-ExposedSettings')

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="upload-folder-modal"
      backdrop="static"
      themed={themed}
    >
      <form
        onSubmit={event => {
          event.preventDefault()
          open(path)
        }}
      >
        <OLModalHeader>
          <OLModalTitle as="h3">{t('open_folder')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          <p>{t('open_folder_explanation')}</p>
          <div className="d-flex gap-2">
            <OLFormControl
              value={path}
              onChange={event => setPath(event.target.value)}
              placeholder={t('folder_path')}
              aria-label={t('folder_path')}
              disabled={opening}
              ref={autoFocusedRef}
            />
            {window.desktop && (
              <OLButton variant="secondary" onClick={browse} disabled={opening}>
                {t('browse')}
              </OLButton>
            )}
          </div>
          {opening && (
            <p className="mt-3 mb-0" aria-live="polite">
              {t('opening_folder')}
            </p>
          )}
          {error && (
            <Notification
              type="error"
              className="mt-3"
              content={
                <>
                  <p>{t(error.key, { max: maxEntitiesPerProject })}</p>
                  {error.detail && (
                    <pre className="git-muted mb-0">{error.detail}</pre>
                  )}
                </>
              }
            />
          )}
        </OLModalBody>
        <OLModalFooter>
          <OLButton variant="secondary" onClick={onHide}>
            {t('cancel')}
          </OLButton>
          <OLButton
            type="submit"
            variant="primary"
            disabled={opening || !path.trim()}
          >
            {t('open_folder')}
          </OLButton>
        </OLModalFooter>
      </form>
    </OLModal>
  )
}

export default UploadFolderModal
