import { PDFJS } from '@/features/pdf-preview/util/pdf-js'
import { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { HighlightData, SyncHighlights } from './types'
import { pdfClickContext, PdfSyncContext, pdfWords, refine } from './sync-words'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'
import { debugConsole } from '@/utils/debugging'

async function pageWords(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  context: CanvasRenderingContext2D
) {
  const page = await pdf.getPage(pageNumber)
  const { items, styles } = await page.getTextContent()
  const widthOf = (text: string, item: TextItem) => {
    context.font = `10px ${styles[item.fontName!]?.fontFamily ?? 'serif'}`
    return context.measureText(text).width
  }
  const texts = items.flatMap(item => ('str' in item ? [item] : []))
  return pdfWords(pageNumber, page.view[3], texts, widthOf)
}

/**
 * Narrows SyncTeX's boxes to the cursor's word and its sentence (sync-words.ts), measuring text
 * in each item's font as pdf.js's text layer does. Without a match, the sentence is the boxes.
 */
export async function refineHighlights(
  pdf: PDFDocumentProxy | null | undefined,
  { boxes, line, column }: SyncHighlights
): Promise<{ word: HighlightData[]; sentence: HighlightData[] }> {
  try {
    if (pdf && line != null && column != null) {
      const context = document.createElement('canvas').getContext('2d')!
      const words = []
      for (const number of new Set(boxes.map(box => box.page))) {
        words.push(...(await pageWords(pdf, number, context)))
      }
      const refined = refine(boxes, words, line, column)
      if (refined) return refined
    }
  } catch (error) {
    debugConsole.error(error)
  }
  return { word: [], sentence: boxes }
}

/** Word and sentence context around a PDF click, for word-accurate PDF -> Code sync. */
export async function extractPdfContext(
  pdf: PDFDocumentProxy | null | undefined,
  position: { page: number; offset: { left: number; top: number } }
): Promise<PdfSyncContext | undefined> {
  try {
    if (!pdf) return undefined
    const context = document.createElement('canvas').getContext('2d')!
    const words = await pageWords(pdf, position.page + 1, context)
    return (
      pdfClickContext(words, position.offset.left, position.offset.top) ??
      undefined
    )
  } catch (error) {
    debugConsole.error(error)
    return undefined
  }
}

export function buildHighlightElement(
  highlight: HighlightData,
  viewer: PDFViewer,
  word = false // the cursor's word, over its sentence
) {
  const { viewport, div } = viewer.getPageView(highlight.page - 1)

  // page coordinates from synctex
  const rectangle = {
    left: highlight.h,
    right: highlight.h + highlight.width,
    top: highlight.v,
    bottom: highlight.v + highlight.height,
  }

  // needed because PDF page origin is at the bottom left
  const viewBoxHeight = viewport.viewBox[3] + 10

  // account for scaling
  const viewportRectangle = viewport.convertToViewportRectangle([
    rectangle.left,
    viewBoxHeight - rectangle.bottom,
    rectangle.right,
    viewBoxHeight - rectangle.top,
  ])

  // flip top/bottom, left/right if needed
  const normalizedRectangle = PDFJS.Util.normalizeRect(viewportRectangle)

  const [left, top, right, bottom] = normalizedRectangle

  // restrict to within the page container
  const clampedRectangle = {
    left: Math.max(left, 0),
    right: Math.min(right, div.clientWidth),
    top: Math.max(top, 0),
    bottom: Math.min(bottom, div.clientHeight),
  }

  // convert to screen positions
  const positions = {
    left: div.offsetLeft + clampedRectangle.left,
    right: div.offsetLeft + clampedRectangle.right,
    top: div.offsetTop + clampedRectangle.top,
    bottom: div.offsetTop + clampedRectangle.bottom,
  }

  const element = document.createElement('div')
  element.style.position = 'absolute'
  element.style.left = Math.floor(positions.left) + 'px'
  element.style.top = Math.floor(positions.top) + 'px'
  element.style.width = Math.floor(positions.right - positions.left) + 'px'
  element.style.height = Math.floor(positions.bottom - positions.top) + 'px'
  element.className = word ? 'pdfjs-sync-word' : 'pdfjs-sync-highlight'
  element.style.backgroundColor = word ? 'rgb(255,140,0)' : 'rgb(255,255,0)'
  element.style.display = 'inline-block'
  element.style.scrollMargin = '72px'
  element.style.pointerEvents = 'none'
  element.style.opacity = '0'
  element.style.transition = 'opacity 1s'

  viewer.viewer?.append(element)

  return element
}
