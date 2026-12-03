import { useState, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import FileViewHeader from './file-view-header'
import FileViewImage from './file-view-image'
import FileViewPdf from './file-view-pdf'
import FileViewText from './file-view-text'
import LoadingSpinner from '@/shared/components/loading-spinner'
import OLButton from '@/shared/components/ol/ol-button'
import OLButtonGroup from '@/shared/components/ol/ol-button-group'
import OLIconButton from '@/shared/components/ol/ol-icon-button'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import getMeta from '@/utils/meta'
import { useProjectContext } from '@/shared/context/project-context'
import { BinaryFile } from '../types/binary-file'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
  clampZoom,
  wheelZoom,
  zoomFor,
  type Size,
  type ZoomMode,
} from '../util/zoom'

const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']
const convertibleToPdfExtensions = ['eps', 'epsi', 'epsf', 'ps', 'mps', 'tif', 'tiff']

export default function FileView({ file }: { file: BinaryFile }) {
  const [contentLoading, setContentLoading] = useState(true)
  const [hasError, setHasError] = useState(false)

  const { t } = useTranslation()
  const { projectId } = useProjectContext()

  const { textExtensions, editableFilenames } = getMeta('ol-ExposedSettings')

  const extension = file.name.split('.')?.pop()?.toLowerCase()

  const isEditableTextFile =
    (extension && textExtensions.includes(extension)) ||
    editableFilenames.includes(file.name.toLowerCase())

  const isImageFile = !!extension && imageExtensions.includes(extension)
  const isPdfFile = extension === 'pdf'
  // EPS/PS/MPS/TIFF are converted to PDF on the server for preview
  const isConvertedPdfFile =
    !!extension && convertibleToPdfExtensions.includes(extension)
  const isZoomable = isImageFile || isPdfFile || isConvertedPdfFile
  const isUnpreviewableFile = !isEditableTextFile && !isZoomable
  const blobUrl = `/project/${projectId}/blob/${file.hash}`

  // Raster images default to their own pixels at most; PDF and EPS pages are
  // vector graphics with no native resolution, so they fill the panel.
  const [zoomMode, setZoomMode] = useState<ZoomMode>(
    isImageFile ? 'fit-down' : 'fit'
  )
  const [naturalSize, setNaturalSize] = useState<Size | null>(null)
  const [areaSize, setAreaSize] = useState<Size | null>(null)
  const areaRef = useRef<HTMLDivElement>(null)

  const zoom = zoomFor(zoomMode, naturalSize, areaSize)

  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  useEffect(() => {
    const area = areaRef.current
    const view = area?.parentElement
    if (!area || !view) {
      return
    }
    // measure down to the bottom of the panel, which is always bounded,
    // rather than trusting the scroll area's own stretched height
    const observer = new ResizeObserver(() =>
      setAreaSize({
        width: area.clientWidth,
        height: view.clientHeight - area.offsetTop,
      })
    )
    observer.observe(view)
    observer.observe(area)
    // Ctrl+wheel, which is also how browsers report touchpad pinch
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || zoomRef.current === null) {
        return
      }
      event.preventDefault() // don't zoom the whole page
      // update the ref now: a pinch sends several events before React renders
      const next = wheelZoom(zoomRef.current, event.deltaY)
      zoomRef.current = next
      setZoomMode(next)
    }
    area.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      observer.disconnect()
      area.removeEventListener('wheel', handleWheel)
    }
  }, [])

  const handleLoad = useCallback((size?: Size) => {
    setContentLoading(false)
    if (size) {
      setNaturalSize(size)
    }
  }, [])

  const handleError = useCallback(() => {
    setContentLoading(false)
    setHasError(true)
  }, [])

  return (
    <div className="file-view">
      {/* rendered on error too, so Download stays available */}
      <FileViewHeader file={file}>
        {isZoomable && !hasError && zoom !== null && (
          <FileViewZoomControls zoom={zoom} setZoomMode={setZoomMode} />
        )}
      </FileViewHeader>
      {isEditableTextFile && !hasError && (
        <FileViewText file={file} onLoad={handleLoad} onError={handleError} />
      )}
      {isZoomable && !hasError && (
        <div className="file-view-zoom-area" ref={areaRef}>
          {isImageFile && (
            <FileViewImage
              file={file}
              width={naturalSize && zoom ? naturalSize.width * zoom : undefined}
              onLoad={handleLoad}
              onError={handleError}
            />
          )}
          {(isPdfFile || isConvertedPdfFile) && (
            <FileViewPdf
              url={isConvertedPdfFile ? `${blobUrl}/pdf?format=${extension}` : blobUrl}
              zoom={zoom}
              onLoad={handleLoad}
              onError={handleError}
            />
          )}
        </div>
      )}
      {!isUnpreviewableFile && contentLoading && <FileViewLoadingIndicator />}
      {(isUnpreviewableFile || hasError) && (
        <p className="no-preview">{t('no_preview_available')}</p>
      )}
    </div>
  )
}

function FileViewZoomControls({
  zoom,
  setZoomMode,
}: {
  zoom: number
  setZoomMode: (mode: ZoomMode) => void
}) {
  const { t } = useTranslation()
  return (
    <OLButtonGroup>
      <OLIconButton
        variant="secondary"
        icon="remove"
        accessibilityLabel={t('zoom_out')}
        disabled={zoom <= MIN_ZOOM}
        onClick={() => setZoomMode(clampZoom(zoom / ZOOM_STEP))}
      />
      <OLTooltip
        id="file-view-zoom-reset"
        description={`${t('zoom_to')} 100%`}
        overlayProps={{ placement: 'bottom' }}
      >
        <OLButton variant="secondary" onClick={() => setZoomMode(1)}>
          {Math.round(zoom * 100)}%
        </OLButton>
      </OLTooltip>
      <OLIconButton
        variant="secondary"
        icon="add"
        accessibilityLabel={t('zoom_in')}
        disabled={zoom >= MAX_ZOOM}
        onClick={() => setZoomMode(clampZoom(zoom * ZOOM_STEP))}
      />
      <OLIconButton
        variant="secondary"
        icon="fit_screen"
        accessibilityLabel={t('fit_to_page')}
        onClick={() => setZoomMode('fit')}
      />
    </OLButtonGroup>
  )
}

function FileViewLoadingIndicator() {
  return (
    <div
      className="loading-panel loading-panel-file-view"
      data-testid="loading-panel-file-view"
    >
      <LoadingSpinner />
    </div>
  )
}
