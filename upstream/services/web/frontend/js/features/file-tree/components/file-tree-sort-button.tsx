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
  if (!sort) return null
  const modes: [FileTreeSortMode, string][] = [
    ['auto', t('sort_auto')],
    ['name', t('name')],
    ['modified', t('last_modified')],
  ]
  return (
    <OLDropdown align="end">
      <OLTooltip
        id="file-tree-sort"
        description={t('sort_by')}
        overlayProps={{ placement: 'bottom' }}
      >
        <span>
          <OLDropdownToggle
            id="file-tree-sort-toggle"
            className="btn file-tree-toolbar-action-button"
            aria-label={t('sort_by')}
          >
            <MaterialIcon type="sort" />
          </OLDropdownToggle>
        </span>
      </OLTooltip>
      <OLDropdownMenu>
        {modes.map(([mode, label]) => (
          <li key={mode} role="none">
            <OLDropdownItem
              active={sort.mode === mode}
              aria-current={sort.mode === mode}
              leadingIcon={sort.mode === mode ? 'check' : undefined}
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
