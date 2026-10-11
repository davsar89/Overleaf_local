import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'
import { useTranslation } from 'react-i18next'

type Reason = 'failed' | 'changed'

const LatexindentToast = ({ reason }: { reason: Reason }) => {
  const { t } = useTranslation()
  return (
    <span>
      {reason === 'changed'
        ? t('latexindent_doc_changed')
        : t('latexindent_failed')}
    </span>
  )
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: 'latexindent:error',
    generator: ({ reason }: { reason?: Reason }) => ({
      content: <LatexindentToast reason={reason ?? 'failed'} />,
      type: reason === 'changed' ? 'warning' : 'error',
      autoHide: true,
      delay: 6000,
      isDismissible: true,
    }),
  },
]

export default generators

export const showLatexindentToast = (reason: Reason) => {
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', {
      detail: { key: 'latexindent:error', reason },
    })
  )
}
