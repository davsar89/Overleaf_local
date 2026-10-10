import { FC, useEffect, useRef, useState } from 'react'
import type {
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist/types/src/display/api'
import { pdfDestroyLock } from '@/features/source-editor/extensions/visual/utils/pdf-destroy-lock'

// pdf.js's default canvas budget. Beyond it a page is CSS-scaled (slightly soft)
// instead of allocating a canvas that can exceed browser limits at high zoom.
const MAX_CANVAS_PIXELS = 4096 * 4096
// Re-rasterize once zooming pauses; until then the previous bitmap is CSS-scaled.
const RENDER_DELAY_MS = 150

type Page = {
  page: PDFPageProxy
  canvas: HTMLCanvasElement
  task?: RenderTask
}

const FileViewPdf: FC<{
  url: string
  zoom: number | null
  onLoad: (size: { width: number; height: number }) => void
  onError: () => void
}> = ({ url, zoom, onLoad, onError }) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState<Page[]>([])

  useEffect(() => {
    let cancelled = false
    let destroy: (() => void) | undefined

    const load = async () => {
      const { loadPdfDocumentFromUrl } =
        await import('@/features/pdf-preview/util/pdf-js')
      // PDF.js rejects new documents while a destroy is in flight on its worker
      await pdfDestroyLock.waitForPending()
      if (cancelled) {
        return
      }
      const loadingTask = loadPdfDocumentFromUrl(url)
      destroy = () =>
        pdfDestroyLock.schedule(() => loadingTask.destroy().catch(() => {}))
      const pdf = await loadingTask.promise

      const loaded: Page[] = []
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        if (cancelled) {
          return
        }
        const canvas = document.createElement('canvas')
        canvas.classList.add('pdf-page')
        loaded.push({ page, canvas })
      }
      containerRef.current?.replaceChildren(...loaded.map(p => p.canvas))
      setPages(loaded)
      // 1 PDF point = 1 CSS pixel at zoom 1
      const { width, height } = loaded[0].page.getViewport({ scale: 1 })
      onLoad({ width, height })
    }

    load().catch(() => {
      if (!cancelled) {
        onError()
      }
    })

    return () => {
      cancelled = true
      destroy?.()
    }
  }, [url, onLoad, onError])

  useEffect(() => {
    if (!zoom || pages.length === 0) {
      return
    }

    for (const p of pages) {
      const { width, height } = p.page.getViewport({ scale: zoom })
      p.canvas.style.width = `${width}px`
      p.canvas.style.height = `${height}px`
    }

    const render = () => {
      for (const p of pages) {
        const css = p.page.getViewport({ scale: zoom })
        const ratio = Math.min(
          window.devicePixelRatio || 1,
          Math.sqrt(MAX_CANVAS_PIXELS / (css.width * css.height))
        )
        const viewport = p.page.getViewport({ scale: zoom * ratio })
        // draw off-screen and swap, so the old bitmap stays visible meanwhile
        const canvas = document.createElement('canvas')
        canvas.classList.add('pdf-page')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        const task = p.page.render({
          canvasContext: canvas.getContext('2d')!,
          viewport,
        })
        p.task = task
        task.promise.then(
          () => {
            canvas.style.width = p.canvas.style.width
            canvas.style.height = p.canvas.style.height
            p.canvas.replaceWith(canvas)
            p.canvas = canvas
          },
          () => {} // cancelled by a newer zoom or unmount
        )
      }
    }

    const firstRender = !pages[0].task
    const timer = window.setTimeout(render, firstRender ? 0 : RENDER_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      for (const p of pages) {
        p.task?.cancel()
      }
    }
  }, [pages, zoom])

  return <div className="file-view-pdf" ref={containerRef} />
}

export default FileViewPdf
