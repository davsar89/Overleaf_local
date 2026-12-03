import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_FONT_SIZE,
  FONT_SIZES,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  decreaseFontSize,
  increaseFontSize,
} from '../upstream/services/web/frontend/js/features/ide-settings/utils/font-size-steps.ts'

test('steps through canonical font sizes and clamps at bounds', () => {
  assert.equal(DEFAULT_FONT_SIZE, 12)
  assert.equal(decreaseFontSize(MIN_FONT_SIZE), MIN_FONT_SIZE)
  assert.equal(increaseFontSize(MAX_FONT_SIZE), MAX_FONT_SIZE)

  let size = MIN_FONT_SIZE
  for (let i = 1; i < FONT_SIZES.length; i++) {
    size = increaseFontSize(size)
    assert.equal(size, FONT_SIZES[i])
  }
  for (let i = FONT_SIZES.length - 2; i >= 0; i--) {
    size = decreaseFontSize(size)
    assert.equal(size, FONT_SIZES[i])
  }
  // Intermediate non-step values snap to nearest step in direction
  assert.equal(increaseFontSize(15), 16)
  assert.equal(decreaseFontSize(15), 14)
})
