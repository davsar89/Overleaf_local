// Pure zoom math for the file view; checked by test/file-view-zoom.test.mjs.

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8
export const ZOOM_STEP = 1.25
// room for the panel padding and the preview's margin, border and shadow, plus
// the panel's bottom padding, which the measured area height includes
export const FIT_MARGIN = 48

export type Size = { width: number; height: number }
// 'fit-down' fits like 'fit' but never enlarges past 100%
export type ZoomMode = 'fit' | 'fit-down' | number

export const clampZoom = (zoom: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

/** The zoom to show, or null while the content or panel size is unknown. */
export function zoomFor(
  mode: ZoomMode,
  natural: Size | null,
  area: Size | null
): number | null {
  if (typeof mode === 'number') {
    return mode
  }
  if (!natural || !area) {
    return null
  }
  const fit = Math.min(
    (area.width - FIT_MARGIN) / natural.width,
    (area.height - FIT_MARGIN) / natural.height
  )
  return clampZoom(mode === 'fit-down' ? Math.min(fit, 1) : fit)
}

// One mouse-wheel notch (deltaY 100) is one zoom step; touchpad pinch sends
// smaller deltas, which give proportionally smaller steps.
export const wheelZoom = (zoom: number, deltaY: number) =>
  clampZoom(zoom * ZOOM_STEP ** (-deltaY / 100))
