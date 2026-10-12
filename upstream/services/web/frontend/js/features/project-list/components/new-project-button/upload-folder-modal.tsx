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
import Notification from '@/shared/components/notification'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import getMeta from '@/utils/meta'
import { postJSON } from '@/infrastructure/fetch-json'
import { isAcceptableFile } from '@/features/file-tree/util/is-acceptable-file'
import {
  GitError,
  GitErrorMessage,
  runGitJob,
} from '@/features/git-sync/components/git-shared'

declare global {
  interface Window {
    // desktop-preload.cjs, in the desktop app only
    desktop?: { pathForFile: (file: File) => string }
  }
}

// GitSyncManager.folderInfo: the repository holding a chosen folder
type FolderGit = {
  prefix: string
  branch: string
  busy: boolean
  remotes: { name: string; url: string }[]
  uncommitted: number
  linkedProjectId: string | null
}

// the main document candidates the server looks for (ProjectRootDocManager)
const TEX_FILE = /\.(tex|rtex|rnw)$/i

const megabytes = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`

type Progress = { count: number; size: number; sent: number }

/**
 * Desktop: a new project from a copy of a local folder. Chromium's folder picker lists every
 * file below the folder; .git and build files are left out here, so they are never uploaded
 * (the server leaves them out too). Each file goes with its path below the folder.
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
  const input = useRef<HTMLInputElement>(null)
  const request = useRef<XMLHttpRequest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  // a Git folder (desktop app): open it linked, or import a copy of the chosen files
  const [git, setGit] = useState<{
    path: string
    info: FolderGit
    files: File[]
  }>()
  const [linking, setLinking] = useState(false)
  const [gitError, setGitError] = useState<GitError>()

  // closing the dialog cancels an upload
  useEffect(() => () => request.current?.abort(), [])

  const upload = useCallback(
    (files: File[]) => {
      // webkitRelativePath is "<folder>/<path below it>", with / on every platform
      const below = (file: File) => file.webkitRelativePath.split('/').slice(1)
      // checked below a fixed name, so the picked folder's own name can't match a rule
      const kept = files.filter(file =>
        isAcceptableFile(
          file.name,
          ['folder', ...below(file).slice(0, -1)].join('/')
        )
      )
      if (!kept.some(file => TEX_FILE.test(file.name))) {
        setError(t('folder_has_no_tex_file'))
        return
      }
      const paths = kept.map(file => below(file).join('/'))
      const folders = new Set(
        paths.flatMap(path => {
          const parts = path.split('/')
          return parts
            .slice(0, -1)
            .map((_, i) => parts.slice(0, i + 1).join('/'))
        })
      )
      const { maxEntitiesPerProject } = getMeta('ol-ExposedSettings')
      if (kept.length + folders.size > maxEntitiesPerProject) {
        setError(t('folder_has_too_many_files', { max: maxEntitiesPerProject }))
        return
      }

      const form = new FormData()
      form.append('name', files[0].webkitRelativePath.split('/')[0])
      // text fields, which multipart sends as UTF-8 (file names in it are read as Latin-1)
      for (const path of paths) form.append('relativePath', path)
      for (const file of kept) form.append('qqfile', file)

      const xhr = new XMLHttpRequest()
      request.current = xhr
      setError(null)
      setProgress({
        count: kept.length,
        size: kept.reduce((sum, file) => sum + file.size, 0),
        sent: 0,
      })
      xhr.upload.onprogress = event =>
        setProgress(current => current && { ...current, sent: event.loaded })
      xhr.onload = () => {
        let body: { project_id?: string; error?: string } | undefined
        try {
          body = JSON.parse(xhr.responseText)
        } catch {}
        if (xhr.status === 200 && body?.project_id) {
          openProject(body.project_id)
          return
        }
        setProgress(null)
        setError(body?.error || t('upload_failed'))
      }
      xhr.onerror = () => {
        setProgress(null)
        setError(t('upload_failed'))
      }
      // no timeout: a large folder takes the server a while to import
      xhr.open('POST', '/project/new/upload-folder')
      xhr.setRequestHeader('X-CSRF-TOKEN', getMeta('ol-csrfToken'))
      xhr.send(form)
    },
    [openProject, t]
  )

  // The chosen folder's path: a file's path minus its part below the folder ("<folder>/a/b.tex").
  // Only the desktop app knows it; elsewhere, and for a plain folder, the files are uploaded.
  const choose = useCallback(
    async (files: File[]) => {
      const file = files[0]
      const full = file && window.desktop?.pathForFile(file)
      if (!full) return upload(files)
      const relative = file.webkitRelativePath
      const path = full.slice(
        0,
        full.length - relative.length + relative.indexOf('/')
      )
      const { info } = await postJSON('/project/new/git-folder-info', {
        body: { path },
      }).catch(() => ({ info: null }))
      if (info) setGit({ path, info, files })
      else upload(files)
    },
    [upload]
  )

  const openLinked = async () => {
    if (!git) return
    setLinking(true)
    setGitError(undefined)
    try {
      const { projectId } = await runGitJob<{ projectId: string }>(
        '/project/new/open-git-folder',
        { path: git.path }
      )
      openProject(projectId)
    } catch (error) {
      setGitError(error as GitError)
      setLinking(false)
    }
  }
  const linkable =
    git && git.info.branch && !git.info.busy && !git.info.linkedProjectId

  return (
    <OLModal
      show
      animation
      onHide={onHide}
      id="upload-folder-modal"
      backdrop="static"
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle as="h3">{t('open_folder')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <p>{t('folder_import_explanation')}</p>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          {...{ webkitdirectory: '' }}
          onChange={event => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = '' // the same folder can be chosen again
            choose(files)
          }}
        />
        {git && !progress && (
          <div>
            <p>
              <strong>{t('git_repository')}</strong> ·{' '}
              {git.info.branch
                ? t('git_branch_x', { branch: git.info.branch })
                : t('git_error_detached_head')}{' '}
              ·{' '}
              {git.info.remotes.length
                ? git.info.remotes.map(r => `${r.name} ${r.url}`).join(', ')
                : t('git_no_remote')}
              {git.info.uncommitted > 0 &&
                ` · ${t('git_n_uncommitted', { count: git.info.uncommitted })}`}
            </p>
            {git.info.busy && <p>{t('git_error_operation_in_progress')}</p>}
            {git.info.linkedProjectId ? (
              <p>
                {t('git_error_already_linked')}{' '}
                <OLButton
                  variant="link"
                  onClick={() => openProject(git.info.linkedProjectId!)}
                >
                  {t('open_project')}
                </OLButton>
              </p>
            ) : (
              <p>{t('git_open_linked_explanation')}</p>
            )}
            {git.info.uncommitted > 0 && (
              <p>{t('git_uncommitted_explanation')}</p>
            )}
            {gitError && <GitErrorMessage error={gitError} />}
          </div>
        )}
        {error && <Notification type="error" content={error} />}
        {progress && (
          <div aria-live="polite">
            <p>
              {t('uploading_n_files', {
                count: progress.count,
                size: megabytes(progress.size),
              })}
            </p>
            <progress
              className="w-100"
              value={progress.sent}
              max={progress.size || 1}
            />
          </div>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onHide}>
          {t('cancel')}
        </OLButton>
        {git ? (
          <>
            <OLButton
              variant="secondary"
              disabled={linking}
              onClick={() => {
                upload(git.files)
                setGit(undefined)
              }}
            >
              {t('git_import_copy')}
            </OLButton>
            <OLButton
              variant="primary"
              disabled={!linkable || linking}
              onClick={openLinked}
            >
              {t('git_open_linked')}
            </OLButton>
          </>
        ) : (
          <OLButton
            variant="primary"
            disabled={progress !== null}
            onClick={() => input.current?.click()}
          >
            {t('choose_folder')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

export default UploadFolderModal
