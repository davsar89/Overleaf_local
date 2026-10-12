import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLDropdown,
  OLDropdownItem,
  OLDropdownMenu,
  OLDropdownToggle,
} from '@/shared/components/ol/ol-dropdown-menu'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import MaterialIcon from '@/shared/components/material-icon'
import { useFileTreeSortMode } from '../contexts/file-tree-sort'
import { FileTreeSortMode } from '../util/sorted-entries'

// Desktop: the file tree's order: Auto (main document, then what it uses), Name, Last modified
export default function FileTreeSortButton() {
  const { t } = useTranslation()
  const sort = useFileTreeSortMode()
  const [open, setOpen] = useState(false)
  if (!sort) return null
  // short labels and a narrow menu: one wider than the file tree panel would be cut off
  const modes: [FileTreeSortMode, string, string?][] = [
    ['auto', t('sort_auto'), t('sort_auto_description')],
    ['name', t('name')],
    ['modified', t('last_modified')],
  ]
  return (
    <OLDropdown align="end" onToggle={setOpen}>
      {/* hidden while the menu is open, which it would cover */}
      <OLTooltip
        id="file-tree-sort"
        description={t('sort_by')}
        overlayProps={{ placement: 'bottom' }}
        hidden={open}
      >
        <span>
          {/* a plain button like its neighbours: no primary colours, no caret */}
          <OLDropdownToggle
            as="button"
            bsPrefix="file-tree-sort-toggle"
            id="file-tree-sort-toggle"
            className="btn file-tree-toolbar-action-button"
            aria-label={t('sort_by')}
          >
            <MaterialIcon type="sort" />
          </OLDropdownToggle>
        </span>
      </OLTooltip>
      <OLDropdownMenu className="dropdown-menu-sm-width">
        {modes.map(([mode, label, description]) => (
          <li key={mode} role="none">
            <OLDropdownItem
              active={sort.mode === mode}
              aria-current={sort.mode === mode}
              leadingIcon={
                sort.mode === mode ? (
                  'check'
                ) : (
                  <OLDropdownItem.EmptyLeadingIcon />
                )
              }
              description={description}
              onClick={() => sort.setMode(mode)}
            >
              {label}
            </OLDropdownItem>
          </li>
        ))}
      </OLDropdownMenu>
    </OLDropdown>
  )
}
