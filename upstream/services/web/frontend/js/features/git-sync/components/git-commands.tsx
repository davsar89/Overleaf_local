import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTranslation } from 'react-i18next'
import OLIconButton from '@/shared/components/ol/ol-icon-button'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import { getJSON, postJSON } from '@/infrastructure/fetch-json'
import { useProjectContext } from '@/shared/context/project-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useModalsContext } from '@/features/ide-react/context/modals-context'
import GitSyncModal, { type Incoming } from './git-sync-modal'
import GitSettingsModal from './git-settings-modal'
import type { GitError } from './git-shared'
import { editGuard } from '../git-edit-guard'

// the last background check (GitSyncManager.incoming), shared with the toolbar's Sync button
type Check = Partial<Incoming> & { error?: GitError }
let lastCheck: Check | undefined
const listeners = new Set<() => void>()
function setLastCheck(check: Check | undefined) {
  lastCheck = check
  listeners.forEach(listener => listener())
}
const useLastCheck = () =>
  useSyncExternalStore(
    listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => lastCheck
  )

/**
 * Desktop: the editor's Git commands (Tools ▸ Sync with Git, Git settings or Set up Git) and
 * File ▸ Show project folder, with their dialogs. The toolbar's Sync button runs git_sync, which
 * exists only for a linked project. A linked project checks for commits it doesn't have yet: on
 * opening, Sync with Git asks at once; later, before the next edit.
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

  const check = useCallback(
    () =>
      getJSON(`/project/${projectId}/git/incoming`).then(
        (found: Check & { busy?: boolean }) => {
          if (!found.busy) setLastCheck(found) // a Sync runs: it checks after
        },
        () => {}
      ),
    [projectId]
  )
  // Ponytail: a fetch (an SSH connection) every 2 minutes while the project is open, and on coming
  // back to the window (at most every 30 s); a host with a tighter connection limit needs longer.
  useEffect(() => {
    if (!linked) return
    let last = 0
    const run = () => {
      last = Date.now()
      check()
    }
    const onFocus = () => Date.now() - last > 30_000 && run()
    run()
    const timer = window.setInterval(run, 120_000)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      setLastCheck(undefined)
    }
  }, [linked, check])

  const incoming = useLastCheck()
  // "Not now" holds for the newest incoming commit: a newer one asks again
  const [declined, setDeclined] = useState<string>()
  const newest = incoming?.count ? incoming.commits?.[0]?.id : undefined
  const ask = !!newest && newest !== declined
  // on opening the project: asked at once; later, before the next edit (the edit guard)
  const opened = useRef(false)
  useEffect(() => {
    if (!incoming || opened.current) return
    opened.current = true
    if (ask) setModal('sync')
  }, [incoming, ask])
  useEffect(() => {
    editGuard.ask = ask ? () => setModal('sync') : null
    return () => {
      editGuard.ask = null
    }
  }, [ask])
  const closeSync = () => {
    setModal(null)
    setDeclined(newest)
    check()
  }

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
      <GitSyncModal
        show={modal === 'sync'}
        onHide={closeSync}
        incoming={incoming?.count ? (incoming as Incoming) : undefined}
      />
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
  const check = useLastCheck()
  if (!sync) return null
  // a dot: new commits to sync (blue), or the check failed (amber)
  const label = check?.error
    ? t('sync_with_git_check_failed')
    : check?.count
      ? t('sync_with_git_incoming', { count: check.count })
      : t('sync_with_git')
  return (
    <div className="ide-redesign-toolbar-button-container position-relative">
      <OLTooltip
        id="tooltip-git-sync"
        description={label}
        overlayProps={{ delay: 0, placement: 'bottom' }}
      >
        <OLIconButton
          icon="sync"
          className="ide-redesign-toolbar-button-subdued ide-redesign-toolbar-button-icon"
          onClick={() => sync.handler?.({})}
          accessibilityLabel={label}
        />
      </OLTooltip>
      {(check?.error || !!check?.count) && (
        <span
          aria-hidden="true"
          className={`git-sync-dot ${check.error ? 'git-sync-dot-failed' : ''}`}
        />
      )}
    </div>
  )
}
