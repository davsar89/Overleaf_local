import { useEffect, useRef } from 'react'
import ReactDOM from 'react-dom'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import {
  OLDropdown,
  OLDropdownItem,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'
import DropdownListItem from '@/shared/components/dropdown/dropdown-list-item'
import { formatShortcut } from '@/features/ide-react/context/command-registry-context'

const copyShortcut = formatShortcut({ key: 'Mod-c' })

// Right-click menu on the compiled PDF, modelled on the editor tabs' menu.
export default function PdfContextMenu({
  left,
  top,
  canCopy,
  onCopy,
  onGoToCode,
  onClose,
}: {
  left: number
  top: number
  canCopy: boolean
  onCopy: () => void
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
  // Inside the menu, keep clicks from clearing the PDF text selection.
  useEffect(() => {
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (target?.closest('.context-menu')) {
        event.preventDefault()
      } else if (event.button === 2) {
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
          <DropdownListItem>
            <OLDropdownItem
              as="button"
              leadingIcon="content_copy"
              trailingIcon={<span>{copyShortcut}</span>}
              disabled={!canCopy}
              onClick={() => {
                onCopy()
                onClose()
                returnFocusRef.current?.focus({ preventScroll: true })
              }}
            >
              {t('copy')}
            </OLDropdownItem>
          </DropdownListItem>
          <DropdownListItem>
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
          </DropdownListItem>
        </OLDropdownMenu>
      </OLDropdown>
    </div>,
    document.body
  )
}
