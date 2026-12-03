import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import { FONT_SIZES } from '@/features/ide-settings/utils/font-size-steps'
import { useTranslation } from 'react-i18next'
import DropdownSetting from '../dropdown-setting'

const options = FONT_SIZES.map(size => ({
  value: size,
  label: `${size}px`,
}))

export default function FontSizeSetting() {
  const { fontSize, setFontSize } = useProjectSettingsContext()
  const { t } = useTranslation()

  return (
    <DropdownSetting
      id="fontSize"
      label={t('editor_font_size')}
      options={options}
      onChange={setFontSize}
      value={fontSize}
    />
  )
}
