import OLButton from '@/shared/components/ol/ol-button'
import { useTranslation } from 'react-i18next'
import { memo } from 'react'
import { useDetachCompileContext as useCompileContext } from '../../../shared/context/detach-compile-context'

// Desktop: clears the compile folder, then compiles, so the logs pane shows the fresh result
// (upstream only cleared, which left the error shown and looked like nothing happened)
function PdfClearCacheButton() {
  const { compiling, recompileFromScratch, clearingCache } = useCompileContext()

  const { t } = useTranslation()

  return (
    <OLButton
      size="sm"
      variant="danger"
      className="logs-pane-actions-clear-cache"
      onClick={() => recompileFromScratch()}
      isLoading={clearingCache}
      disabled={clearingCache || compiling}
      leadingIcon="delete"
      loadingLabel={t('clear_cached_files')}
    >
      <span>{t('clear_cached_files')}</span>
    </OLButton>
  )
}

export default memo(PdfClearCacheButton)
