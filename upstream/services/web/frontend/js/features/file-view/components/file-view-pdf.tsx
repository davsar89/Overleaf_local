import { FC, useEffect, useRef, useState } from 'react'
import type {
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist/types/src/display/api'
import { pdfDestroyLock } from '@/features/source-editor/extensions/visual/utils/pdf-destroy-lock'
import { debugConsole } from '@/utils/debugging'

// pdf.js's default canvas budget. Beyond it a page is CSS-scaled (slightly soft)
// instead of allocating a canvas that can exceed browser limits at high zoom.
const MAX_CANVAS_PIXELS = 4096 * 4096
// Re-rasterize once zooming pauses; until then the previous bitmap is CSS-scaled.
const RENDER_DELAY_MS = 150
// pdf.js's PixelsPerInch.PDF_TO_CSS_UNITS: zoom 1 shows a page at its printed
// size, as the PDF preview's 100% does. A constant, since pdf.js loads lazily.
const PDF_TO_CSS_UNITS = 96 / 72

type Page = {
  page: PDFPageProxy
  box: HTMLDivElement // sized by zoom; holds the current bitmap
  canvas: HTMLCanvasElement
  drawn?: number // zoom of the current bitmap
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
      const pdfPages = await Promise.all(
        Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1))
      )
      if (cancelled) {
        return
      }

      const loaded = pdfPages.map(page => {
        const box = document.createElement('div')
        box.className = 'pdf-page'
        const canvas = document.createElement('canvas')
        canvas.width = 0 // no bitmap until the page is drawn
        canvas.height = 0
        box.append(canvas)
        return { page, box, canvas }
      })
      containerRef.current?.replaceChildren(...loaded.map(p => p.box))
      setPages(loaded)
      const { width, height } = loaded[0].page.getViewport({
        scale: PDF_TO_CSS_UNITS,
      })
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

  // Only pages on or near the screen hold a bitmap, so memory follows the
  // viewport size rather than page count x zoom. At very low zoom many small
  // pages are visible at once, but together they still cover about one screen.
  useEffect(() => {
    if (!zoom || pages.length === 0) {
      return
    }
    const scale = zoom * PDF_TO_CSS_UNITS

    for (const p of pages) {
      const { width, height } = p.page.getViewport({ scale })
      p.box.style.width = `${width}px`
      p.box.style.height = `${height}px`
    }

    const draw = (p: Page) => {
      if (p.drawn === zoom || p.task) {
        return
      }
      const css = p.page.getViewport({ scale })
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(MAX_CANVAS_PIXELS / (css.width * css.height))
      )
      const viewport = p.page.getViewport({ scale: scale * ratio })
      // draw off-screen and swap, so the old bitmap stays visible meanwhile
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      const task = p.page.render({
        canvasContext: canvas.getContext('2d')!,
        viewport,
      })
      p.task = task
      task.promise
        .then(
          () => {
            const old = p.canvas
            old.replaceWith(canvas)
            old.width = 0 // free the old bitmap now rather than at GC
            p.canvas = canvas
            p.drawn = zoom
          },
          (error: unknown) => {
            // a newer zoom, scrolling away or unmounting cancels on purpose
            if ((error as Error | null)?.name !== 'RenderingCancelledException') {
              debugConsole.error(error)
            }
          }
        )
        .finally(() => {
          if (p.task === task) {
            p.task = undefined
          }
        })
    }

    const release = (p: Page) => {
      p.task?.cancel()
      p.task = undefined
      p.canvas.width = 0
      p.canvas.height = 0
      p.drawn = undefined
    }

    const visible = new Set<Page>()
    const pageByBox = new Map<Element, Page>(pages.map(p => [p.box, p]))
    let ready = false
    // the zoom area scrolls; prefetch one screen above and below it
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          const p = pageByBox.get(entry.target)!
          if (entry.isIntersecting) {
            visible.add(p)
          } else {
            visible.delete(p)
            release(p)
          }
        }
        if (ready) {
          visible.forEach(draw)
        }
      },
      { root: containerRef.current?.parentElement, rootMargin: '100% 0px' }
    )
    pages.forEach(p => observer.observe(p.box))

    // nothing to stretch yet: draw at once instead of waiting for zoom to pause
    const nothingDrawn = pages.every(p => p.drawn === undefined)
    const timer = window.setTimeout(
      () => {
        ready = true
        visible.forEach(draw)
      },
      nothingDrawn ? 0 : RENDER_DELAY_MS
    )

    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      for (const p of pages) {
        p.task?.cancel()
        p.task = undefined
      }
    }
  }, [pages, zoom])

  return <div className="file-view-pdf" ref={containerRef} />
}

export default FileViewPdf
