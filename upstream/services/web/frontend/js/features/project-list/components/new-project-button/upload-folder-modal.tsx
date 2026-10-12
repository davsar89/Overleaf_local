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
import { isAcceptableFile } from '@/features/file-tree/util/is-acceptable-file'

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
            upload(files)
          }}
        />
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
        <OLButton
          variant="primary"
          disabled={progress !== null}
          onClick={() => input.current?.click()}
        >
          {t('choose_folder')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default UploadFolderModal
