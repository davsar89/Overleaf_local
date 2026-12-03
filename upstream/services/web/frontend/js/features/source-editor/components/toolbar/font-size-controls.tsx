import { memo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import {
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  decreaseFontSize,
  increaseFontSize,
} from '@/features/ide-settings/utils/font-size-steps'

export const FontSizeControls = memo(function FontSizeControls() {
  const { t } = useTranslation()
  const { fontSize, setFontSize } = useProjectSettingsContext()

  const atMin = fontSize <= MIN_FONT_SIZE
  const atMax = fontSize >= MAX_FONT_SIZE
  const atDefault = fontSize === DEFAULT_FONT_SIZE

  const handleMouseDown = useCallback((event: React.MouseEvent) => {
    event.preventDefault()
  }, [])

  const handleDecrease = useCallback(() => {
    if (!atMin) {
      setFontSize(decreaseFontSize(fontSize))
    }
  }, [atMin, fontSize, setFontSize])

  const handleIncrease = useCallback(() => {
    if (!atMax) {
      setFontSize(increaseFontSize(fontSize))
    }
  }, [atMax, fontSize, setFontSize])

  const handleReset = useCallback(() => {
    if (!atDefault) {
      setFontSize(DEFAULT_FONT_SIZE)
    }
  }, [atDefault, setFontSize])

  return (
    <div
      className="ol-editor-font-size-controls"
      role="group"
      aria-label={t('editor_font_size')}
    >
      <OLTooltip
        id="toolbar-font-size-decrease"
        description={t('decrease_font_size')}
        overlayProps={{ placement: 'bottom' }}
      >
        <button
          id="toolbar-font-size-decrease"
          type="button"
          className="ol-cm-toolbar-button"
          aria-label={t('decrease_font_size')}
          aria-disabled={atMin}
          onMouseDown={handleMouseDown}
          onClick={handleDecrease}
        >
          <MaterialIcon
            type="text_decrease"
            accessibilityLabel={t('decrease_font_size')}
          />
        </button>
      </OLTooltip>
      <OLTooltip
        id="toolbar-font-size-reset"
        description={t('reset_font_size', { size: DEFAULT_FONT_SIZE })}
        overlayProps={{ placement: 'bottom' }}
      >
        <button
          id="toolbar-font-size-reset"
          type="button"
          className="ol-editor-font-size-value"
          aria-label={t('reset_font_size', { size: DEFAULT_FONT_SIZE })}
          aria-disabled={atDefault}
          onMouseDown={handleMouseDown}
          onClick={handleReset}
        >
          {fontSize}px
        </button>
      </OLTooltip>
      <OLTooltip
        id="toolbar-font-size-increase"
        description={t('increase_font_size')}
        overlayProps={{ placement: 'bottom' }}
      >
        <button
          id="toolbar-font-size-increase"
          type="button"
          className="ol-cm-toolbar-button"
          aria-label={t('increase_font_size')}
          aria-disabled={atMax}
          onMouseDown={handleMouseDown}
          onClick={handleIncrease}
        >
          <MaterialIcon
            type="text_increase"
            accessibilityLabel={t('increase_font_size')}
          />
        </button>
      </OLTooltip>
    </div>
  )
})
