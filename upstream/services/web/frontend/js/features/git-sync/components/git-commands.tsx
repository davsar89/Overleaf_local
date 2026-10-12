import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLIconButton from '@/shared/components/ol/ol-icon-button'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import { getJSON, postJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useModalsContext } from '@/features/ide-react/context/modals-context'
import GitSyncModal from './git-sync-modal'
import GitSettingsModal from './git-settings-modal'

/**
 * Desktop: the editor's Git commands (Tools ▸ Sync with Git…, Git settings… or Set up Git…) and
 * File ▸ Show project folder, with their dialogs. The toolbar's Sync button runs git_sync, which
 * exists only for a linked project.
 */
export function GitCommands() {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { showGenericMessageModal } = useModalsContext()
  const [linked, setLinked] = useState<boolean>()
  const [modal, setModal] = useState<'sync' | 'settings' | null>(null)

  const refresh = useCallback(() => {
    getJSON(`/project/${projectId}/git`)
      .then(info => setLinked(info.linked))
      .catch(() => setLinked(undefined))
  }, [projectId])
  useEffect(refresh, [refresh])

  const showFolder = useCallback(async () => {
    try {
      const found = await postJSON(`/project/${projectId}/show-folder`)
      if (found.kind === 'compile') {
        showGenericMessageModal(
          t('show_project_folder'),
          t('project_folder_is_compile_folder', { path: found.path })
        )
      }
    } catch {
      showGenericMessageModal(
        t('show_project_folder'),
        t('project_folder_not_compiled')
      )
    }
  }, [projectId, showGenericMessageModal, t])

  useCommandProvider(
    () => [
      {
        id: 'show_project_folder',
        label: t('show_project_folder'),
        handler: showFolder,
      },
      ...(linked
        ? [
            {
              id: 'git_sync',
              label: t('sync_with_git'),
              handler: () => setModal('sync'),
            },
            {
              id: 'git_settings',
              label: t('git_settings'),
              handler: () => setModal('settings'),
            },
          ]
        : []),
      ...(linked === false
        ? [
            {
              id: 'git_setup',
              label: t('set_up_git'),
              handler: () => setModal('settings'),
            },
          ]
        : []),
    ],
    [linked, showFolder, t]
  )

  return (
    <>
      <GitSyncModal show={modal === 'sync'} onHide={() => setModal(null)} />
      <GitSettingsModal
        show={modal === 'settings'}
        onHide={() => setModal(null)}
        onChanged={refresh}
      />
    </>
  )
}

export function GitSyncButton() {
  const { t } = useTranslation()
  const sync = useCommandRegistry().registry.get('git_sync')
  if (!sync) return null
  return (
    <div className="ide-redesign-toolbar-button-container">
      <OLTooltip
        id="tooltip-git-sync"
        description={t('sync_with_git')}
        overlayProps={{ delay: 0, placement: 'bottom' }}
      >
        <OLIconButton
          icon="sync"
          className="ide-redesign-toolbar-button-subdued ide-redesign-toolbar-button-icon"
          onClick={() => sync.handler?.({})}
          accessibilityLabel={t('sync_with_git')}
        />
      </OLTooltip>
    </div>
  )
}
