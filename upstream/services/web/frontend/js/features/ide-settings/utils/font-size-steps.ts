export const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 22, 24] as const

export const MIN_FONT_SIZE = FONT_SIZES[0]
export const MAX_FONT_SIZE = FONT_SIZES[FONT_SIZES.length - 1]
export const DEFAULT_FONT_SIZE = 12

export function decreaseFontSize(current: number): number {
  for (let i = FONT_SIZES.length - 1; i >= 0; i--) {
    if (FONT_SIZES[i] < current) {
      return FONT_SIZES[i]
    }
  }
  return MIN_FONT_SIZE
}

export function increaseFontSize(current: number): number {
  for (let i = 0; i < FONT_SIZES.length; i++) {
    if (FONT_SIZES[i] > current) {
      return FONT_SIZES[i]
    }
  }
  return MAX_FONT_SIZE
}
