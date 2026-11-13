import { useEffect, useState } from 'react'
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
import Notification from '@/shared/components/notification'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import getMeta from '@/utils/meta'
import { useRefWithAutoFocus } from '@/shared/hooks/use-ref-with-auto-focus'
import { useProjectListContext } from '@/features/project-list/context/project-list-context'
import { GitError, runGitJob } from '@/features/git-sync/components/git-shared'

declare global {
  interface Window {
    // desktop-preload.cjs, in the desktop app only: the system's folder chooser
    desktop?: { chooseFolder: () => Promise<string | null> }
  }
}

/**
 * Desktop: Open folder, and New project ▸ Existing folder (`create`). A folder opens the project
 * using it (FolderLink): the editor saves into the folder, and what other programs save there
 * appears in the editor. A folder no project uses becomes a new project; from Open folder the
 * user first picks a new project or an existing one, which then takes the folder. A new project
 * asks for its main document when the folder has several. The desktop app starts with the
 * system's folder chooser; a path can also be typed or pasted.
 */
function UploadFolderModal({
  create,
  onHide,
  openProject,
}: {
  create: boolean
  onHide: () => void
  openProject: (id: string) => void
}) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const projects = useProjectListContext().loadedProjects.filter(
    project => !project.trashed
  )
  const [path, setPath] = useState('')
  const [choosing, setChoosing] = useState(Boolean(window.desktop))
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<GitError>()
  // once no project uses the folder: '' for a new project, or the project to take the folder
  const [target, setTarget] = useState<string>()
  // the documents that may be a new project's main one, likeliest first, and the one chosen
  const [mains, setMains] = useState<string[]>([])
  const [main, setMain] = useState('')
  const { autoFocusedRef } = useRefWithAutoFocus<HTMLInputElement>()

  // a folder route's job: the project to open, or null when no project uses the folder
  const run = async (
    url: string,
    body: { path: string; create?: boolean; main?: string }
  ): Promise<void> => {
    setOpening(true)
    setError(undefined)
    try {
      const { projectId, mains = [] } = await runGitJob<{
        projectId: string | null
        mains?: string[]
      }>(url, body)
      if (projectId) return openProject(projectId)
      // New project ▸ Existing folder asks nothing when its main document is clear
      if (create && mains.length < 2)
        return run(url, { path: body.path, create: true })
      setMains(mains)
      setMain(mains[0] ?? '')
      const name = body.path.split(/[\\/]/).filter(Boolean).pop()
      const named = projects.find(project => project.name === name)
      setTarget((!create && named?.id) || '')
    } catch (error) {
      setError(error as GitError)
    }
    setOpening(false)
  }
  const open = (folder: string) => {
    if (folder.trim())
      run('/project/new/open-folder', { path: folder, create: false })
  }
  const submit = () => {
    if (target === undefined) open(path)
    else if (target) run(`/project/${target}/use-folder`, { path })
    else run('/project/new/open-folder', { path, create: true, main })
  }
  const browse = async (first = false) => {
    const chosen = await window.desktop?.chooseFolder()
    setChoosing(false)
    if (!chosen) return first && onHide() // the first chooser cancelled: no dialog
    setPath(chosen)
    setTarget(undefined)
    open(chosen)
  }
  useEffect(() => {
    if (window.desktop) browse(true)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const { maxEntitiesPerProject } = getMeta('ol-ExposedSettings')

  return (
    <OLModal
      show={!choosing}
      animation
      onHide={onHide}
      id="upload-folder-modal"
      backdrop="static"
      themed={themed}
    >
      <form
        onSubmit={event => {
          event.preventDefault()
          submit()
        }}
      >
        <OLModalHeader>
          <OLModalTitle as="h3">{t('open_folder')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          {target === undefined ? (
            <>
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
                  <OLButton
                    variant="secondary"
                    onClick={() => browse()}
                    disabled={opening}
                  >
                    {t('browse')}
                  </OLButton>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="git-path git-path-end mb-3" title={path}>
                <bdi>{path}</bdi>
              </div>
              {!create && (
                <>
                  <OLFormLabel htmlFor="open-folder-target">
                    {t('folder_has_no_project')}
                  </OLFormLabel>
                  <OLFormSelect
                    id="open-folder-target"
                    value={target}
                    onChange={event => setTarget(event.target.value)}
                    disabled={opening}
                  >
                    <option value="">{t('a_new_project')}</option>
                    {projects.map(project => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </OLFormSelect>
                  {target && (
                    <p className="mt-2 mb-0">
                      {t('folder_for_existing_project')}
                    </p>
                  )}
                </>
              )}
              {!target && mains.length > 1 && (
                <>
                  <OLFormLabel htmlFor="open-folder-main" className="mt-3">
                    {t('main_document_compiled')}
                  </OLFormLabel>
                  <OLFormSelect
                    id="open-folder-main"
                    value={main}
                    onChange={event => setMain(event.target.value)}
                    disabled={opening}
                  >
                    {mains.map(path => (
                      <option key={path} value={path}>
                        {path}
                      </option>
                    ))}
                  </OLFormSelect>
                  <p className="mt-2 mb-0">{t('main_document_later')}</p>
                </>
              )}
            </>
          )}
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
