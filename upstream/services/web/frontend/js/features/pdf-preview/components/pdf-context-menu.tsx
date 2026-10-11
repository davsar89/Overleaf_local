import { useEffect, useRef } from 'react'
import ReactDOM from 'react-dom'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import {
  OLDropdown,
  OLDropdownItem,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'

// Right-click menu on the compiled PDF, modelled on the editor tabs' menu.
export default function PdfContextMenu({
  left,
  top,
  onGoToCode,
  onClose,
}: {
  left: number
  top: number
  onGoToCode: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const menuRef = useRef<HTMLDivElement>(null)
  // the viewer, focused by the right-click; closing by keyboard returns there
  const returnFocusRef = useRef(document.activeElement as HTMLElement | null)

  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[role="menu"]')?.focus()
  }, [])

  // A right-click elsewhere closes the menu; inside the PDF it then reopens
  // at the new spot. Listen on mousedown, since other menus cancel contextmenu.
  useEffect(() => {
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (event.button === 2 && !target?.closest('.context-menu')) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [onClose])

  const handleKeyDown = (event: React.KeyboardEvent<Element>) => {
    if (event.key === 'Tab' || event.key === 'Escape') {
      event.preventDefault()
      onClose()
      returnFocusRef.current?.focus()
    }
  }

  // open upwards near the bottom of the window, like the file tree's menu
  const dropUp =
    document.body.offsetHeight / top < 2 &&
    document.body.offsetHeight - top < 250

  return ReactDOM.createPortal(
    <div ref={menuRef} style={{ left, top }} className="context-menu">
      <OLDropdown
        show
        drop={dropUp ? 'up' : 'down'}
        onKeyDown={handleKeyDown}
        onToggle={(wantOpen: boolean) => {
          if (!wantOpen) {
            onClose()
          }
        }}
      >
        <OLDropdownMenu
          className={classNames('dropdown-menu-sm-width', {
            'context-menu-upwards': dropUp,
          })}
          tabIndex={-1}
        >
          <OLDropdownItem
            as="button"
            leadingIcon="arrow_left_alt"
            onClick={() => {
              onGoToCode()
              onClose()
            }}
          >
            {t('go_to_code_location')}
          </OLDropdownItem>
        </OLDropdownMenu>
      </OLDropdown>
    </div>,
    document.body
  )
}
