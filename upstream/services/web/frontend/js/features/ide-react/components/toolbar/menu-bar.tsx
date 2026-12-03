import {
  OLDropdownDivider,
  OLDropdownHeader,
  OLDropdownItem,
} from '@/shared/components/ol/ol-dropdown-menu'
import { MenuBar } from '@/shared/components/menu-bar/menu-bar'
import { MenuBarDropdown } from '@/shared/components/menu-bar/menu-bar-dropdown'
import { MenuBarOption } from '@/shared/components/menu-bar/menu-bar-option'
import { useTranslation } from 'react-i18next'
import ChangeLayoutOptions from './change-layout-options'
import { ElementType, useCallback, useEffect, useMemo, useState } from 'react'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import CommandDropdown, {
  CommandSection,
  MenuSectionStructure,
  MenuStructure,
} from './command-dropdown'
import { useRailContext } from '../../context/rail-context'
import useIsNetworkStalled from '@/features/ide-react/hooks/use-is-network-stalled'
import WordCountModal from '@/features/word-count-modal/components/word-count-modal'
import JournalTemplateModal from '@/features/journal-tools/components/journal-template-modal'
import PublicationUnitsModal from '@/features/journal-tools/components/publication-units-modal'
import AbstractToolsModal from '@/features/journal-tools/components/abstract-tools-modal'
import AuthorsModal from '@/features/journal-tools/components/authors-modal'
import {
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  decreaseFontSize,
  increaseFontSize,
} from '@/features/ide-settings/utils/font-size-steps'
import { authorGuard } from '@/features/journal-tools/author-guard'
import useLineNumbers from '@/features/journal-tools/use-line-numbers'
import { useProjectContext } from '@/shared/context/project-context'
import { useExportInlineBibliography } from '@/features/journal-tools/hooks/use-export-inline-bibliography'
import { GitCommands } from '@/features/git-sync/components/git-commands'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import getMeta from '@/utils/meta'
import EditorCloneProjectModalWrapper from '@/features/clone-project-modal/components/editor-clone-project-modal-wrapper'
import useOpenProject from '@/shared/hooks/use-open-project'
import { useLocation } from '@/shared/hooks/use-location'
import importOverleafModules from '../../../../../macros/import-overleaf-module.macro'
import ReviewModeOptions from './review-mode-options'

const menubarExtraComponents = importOverleafModules(
  'menubarExtraComponents'
) as {
  import: { default: ElementType }
}[]

const insertMenuSections = importOverleafModules('insertMenuSections') as {
  import: { default: MenuSectionStructure[] }
}[]

export const ToolbarMenuBar = () => {
  const { t } = useTranslation()

  const { setView, view } = useLayoutContext()
  const { pdfUrl, compiling } = useCompileContext()
  const wordCountEnabled = pdfUrl || isSplitTestEnabled('word-count-client')
  const isDisabledDueToNetworkStall = useIsNetworkStalled()
  const [showWordCountModal, setShowWordCountModal] = useState(false)
  const [showCloneProjectModal, setShowCloneProjectModal] = useState(false)
  const [showJournalTemplateModal, setShowJournalTemplateModal] =
    useState(false)
  const [showPublicationUnitsModal, setShowPublicationUnitsModal] =
    useState(false)
  const [showAbstractToolsModal, setShowAbstractToolsModal] = useState(false)
  const [showAuthorsModal, setShowAuthorsModal] = useState(false)
  // an edit in the main document's author block opens the dialog (author-guard.ts)
  const rootDocId = useProjectContext().project?.rootDocId ?? null
  useEffect(() => {
    authorGuard.rootDocId = rootDocId
  }, [rootDocId])
  useEffect(() => {
    authorGuard.open = () => setShowAuthorsModal(true)
    return () => {
      authorGuard.open = null
    }
  }, [])
  // Format > Line numbers in PDF, read again after each compile (template switches, typed edits)
  const lineNumbers = useLineNumbers()
  const { refresh: refreshLineNumbers } = lineNumbers
  useEffect(() => {
    if (!compiling) refreshLineNumbers()
  }, [compiling, rootDocId, refreshLineNumbers])
  useCommandProvider(
    () =>
      lineNumbers.on == null
        ? []
        : [
            {
              type: 'command',
              id: 'format-line-numbers',
              label: t('line_numbers'),
              leadingIcon: lineNumbers.on ? (
                'check'
              ) : (
                <OLDropdownItem.EmptyLeadingIcon />
              ),
              handler: lineNumbers.toggle,
            },
          ],
    [t, lineNumbers.on, lineNumbers.toggle]
  )
  const exportInlineBibliography = useExportInlineBibliography()
  const openProject = useOpenProject()
  const location = useLocation()

  const anonymous = getMeta('ol-anonymous')
  const showSupport = getMeta('ol-showSupport')
  const showDocumentation = getMeta('ol-wikiEnabled')

  useCommandProvider(
    () => [
      {
        type: 'command',
        label: t('show_version_history'),
        disabled: isDisabledDueToNetworkStall,
        handler: () => {
          setView(view === 'history' ? 'editor' : 'history')
        },
        id: 'show_version_history',
      },
      {
        type: 'command',
        label: t('word_count_lower'),
        disabled: !wordCountEnabled,
        handler: () => {
          setShowWordCountModal(true)
        },
        id: 'word_count',
      },
      {
        type: 'command',
        label: t('make_a_copy'),
        disabled: anonymous || isDisabledDueToNetworkStall,
        handler: () => {
          setShowCloneProjectModal(true)
        },
        id: 'copy_project',
      },
      {
        type: 'command',
        label: t('change_template'),
        disabled: isDisabledDueToNetworkStall,
        handler: () => {
          setShowJournalTemplateModal(true)
        },
        id: 'journal_template',
      },
      {
        type: 'command',
        label: t('authors_and_affiliations'),
        disabled: isDisabledDueToNetworkStall,
        handler: () => {
          setShowAuthorsModal(true)
        },
        id: 'authors_affiliations',
      },
      {
        type: 'command',
        label: t('publication_units_agu'),
        handler: () => {
          setShowPublicationUnitsModal(true)
        },
        id: 'publication_units',
      },
      {
        type: 'command',
        label: t('abstract_tools_menu'),
        handler: () => {
          setShowAbstractToolsModal(true)
        },
        id: 'abstract_tools',
      },
      {
        type: 'command',
        label: t('export_inline_bibliography'),
        disabled: isDisabledDueToNetworkStall,
        handler: exportInlineBibliography,
        id: 'export_inline_bibliography',
      },
      {
        type: 'command',
        label: t('back_to_your_projects'),
        // desktop: the start screen (projects, New project), like the logo's link
        handler: () => location.assign('/project'),
        id: 'back_to_projects',
      },
    ],
    [
      t,
      setView,
      view,
      wordCountEnabled,
      anonymous,
      isDisabledDueToNetworkStall,
      location,
      exportInlineBibliography,
    ]
  )
  const fileMenuStructure: MenuStructure = useMemo(
    () => [
      {
        id: 'file-file-tree',
        children: ['new_file', 'new_folder', 'upload_file', 'copy_project'],
      },
      {
        id: 'file-tools',
        children: ['show_version_history', 'word_count', 'show_project_folder'],
      },
      { id: 'submit', children: ['submit-project', 'manage-template'] },
      {
        id: 'file-download',
        children: [
          {
            id: 'file-download-group',
            title: t('download'),
            children: [
              'download-as-source-zip',
              'download-pdf',
              'export-as-docx',
              'export-as-markdown',
              'export-as-html',
            ],
          },
        ],
      },
      {
        id: 'settings',
        children: ['open-settings'],
      },
      { id: 'file-close', children: ['back_to_projects'] },
    ],
    [t]
  )

  const editMenuStructure: MenuStructure = useMemo(
    () => [
      {
        id: 'edit-undo-redo',
        children: ['undo', 'redo'],
      },
      {
        id: 'edit-search',
        children: ['find', 'select-all'],
      },
    ],
    []
  )

  const insertMenuStructure: MenuStructure = useMemo(
    () => [
      {
        id: 'insert-latex',
        children: [
          {
            id: 'insert-math-group',
            title: t('math'),
            children: ['insert-inline-math', 'insert-display-math'],
          },
          'insert-symbol',
          {
            id: 'insert-figure-group',
            title: t('figure'),
            children: [
              'insert-figure-from-computer',
              'insert-figure-from-project-files',
              'insert-figure-from-another-project',
              'insert-figure-from-url',
            ],
          },
          'insert-table',
          'insert-citation',
          'insert-link',
          'insert-cross-reference',
        ],
      },
      {
        id: 'insert-comment',
        children: ['comment'],
      },
      ...insertMenuSections.flatMap(
        ({ import: { default: sections } }) => sections
      ),
    ],
    [t]
  )

  const formatMenuStructure: MenuStructure = useMemo(
    () => [
      {
        id: 'format-text',
        children: ['format-bold', 'format-italics'],
      },
      {
        id: 'format-list',
        children: [
          'format-bullet-list',
          'format-numbered-list',
          'format-increase-indentation',
          'format-decrease-indentation',
        ],
      },
      {
        id: 'format-paragraph',
        title: t('paragraph_styles'),
        children: [
          'format-style-normal',
          'format-style-section',
          'format-style-subsection',
          'format-style-subsubsection',
          'format-style-paragraph',
          'format-style-subparagraph',
        ],
      },
      {
        id: 'format-code',
        children: ['format-latexindent'],
      },
      { id: 'format-pdf', children: ['format-line-numbers'] },
    ],
    [t]
  )

  const toolsMenuStructure: MenuStructure = useMemo(
    () => [
      {
        id: 'tools-journal',
        children: [
          'journal_template',
          'authors_affiliations',
          'publication_units',
          'abstract_tools',
          'export_inline_bibliography',
        ],
      },
      { id: 'tools-git', children: ['git_sync', 'git_settings', 'git_setup'] },
    ],
    []
  )

  const pdfControlsMenuSectionStructure: MenuSectionStructure = useMemo(
    () => ({
      title: t('pdf_preview'),
      id: 'pdf-controls',
      children: [
        'view-pdf-presentation-mode',
        {
          id: 'pdf-zoom-control-group',
          title: t('pdf_zoom'),
          children: [
            'view-pdf-zoom-in',
            'view-pdf-zoom-out',
            'view-pdf-fit-width',
            'view-pdf-fit-height',
          ],
        },
      ],
    }),
    [t]
  )

  const commandPaletteMenuSectionStructure: MenuSectionStructure = useMemo(
    () => ({
      id: 'command-palette-group',
      children: ['command-palette'],
    }),
    []
  )

  const {
    mathPreview,
    setMathPreview,
    breadcrumbs,
    setBreadcrumbs,
    editorTabs,
    setEditorTabs,
    fontSize,
    setFontSize,
  } = useProjectSettingsContext()

  const handleIncreaseFontSize = useCallback(() => {
    setFontSize(increaseFontSize(fontSize))
  }, [fontSize, setFontSize])

  const handleDecreaseFontSize = useCallback(() => {
    setFontSize(decreaseFontSize(fontSize))
  }, [fontSize, setFontSize])

  const handleResetFontSize = useCallback(() => {
    setFontSize(DEFAULT_FONT_SIZE)
  }, [setFontSize])

  const toggleMathPreview = useCallback(() => {
    setMathPreview(!mathPreview)
  }, [setMathPreview, mathPreview])

  const toggleBreadcrumbs = useCallback(() => {
    setBreadcrumbs(!breadcrumbs)
  }, [setBreadcrumbs, breadcrumbs])

  const toggleEditorTabs = useCallback(() => {
    setEditorTabs(!editorTabs)
  }, [setEditorTabs, editorTabs])

  const { setActiveModal } = useRailContext()
  const openKeyboardShortcutsModal = useCallback(() => {
    setActiveModal('keyboard-shortcuts')
  }, [setActiveModal])
  const openContactUsModal = useCallback(() => {
    setActiveModal('contact-us')
  }, [setActiveModal])

  return (
    <>
      <MenuBar
        className="ide-redesign-toolbar-menu-bar"
        id="toolbar-menu-bar-item"
      >
        <CommandDropdown menu={fileMenuStructure} title={t('file')} id="file" />
        <CommandDropdown menu={editMenuStructure} title={t('edit')} id="edit" />
        <CommandDropdown
          menu={insertMenuStructure}
          title={t('insert')}
          id="insert"
        />
        <MenuBarDropdown
          title={t('view')}
          id="view"
          className="ide-redesign-toolbar-dropdown-toggle-subdued ide-redesign-toolbar-button-subdued"
        >
          <ChangeLayoutOptions />
          <ReviewModeOptions />
          <OLDropdownDivider />
          <OLDropdownHeader>{t('editor_settings')}</OLDropdownHeader>
          <MenuBarOption
            eventKey="show_breadcrumbs"
            title={t('show_breadcrumbs')}
            leadingIcon={
              breadcrumbs ? 'check' : <OLDropdownItem.EmptyLeadingIcon />
            }
            onClick={toggleBreadcrumbs}
          />
          <MenuBarOption
            eventKey="show_editor_tabs"
            title={t('show_editor_tabs')}
            leadingIcon={
              editorTabs ? 'check' : <OLDropdownItem.EmptyLeadingIcon />
            }
            onClick={toggleEditorTabs}
          />
          <MenuBarOption
            eventKey="show_equation_preview"
            title={t('show_equation_preview')}
            leadingIcon={
              mathPreview ? 'check' : <OLDropdownItem.EmptyLeadingIcon />
            }
            onClick={toggleMathPreview}
          />
          <OLDropdownDivider />
          <MenuBarOption
            eventKey="increase_font_size"
            title={t('increase_font_size')}
            leadingIcon="text_increase"
            disabled={fontSize >= MAX_FONT_SIZE}
            onClick={handleIncreaseFontSize}
          />
          <MenuBarOption
            eventKey="decrease_font_size"
            title={t('decrease_font_size')}
            leadingIcon="text_decrease"
            disabled={fontSize <= MIN_FONT_SIZE}
            onClick={handleDecreaseFontSize}
          />
          <MenuBarOption
            eventKey="reset_font_size"
            title={t('reset_font_size', { size: DEFAULT_FONT_SIZE })}
            leadingIcon={<OLDropdownItem.EmptyLeadingIcon />}
            disabled={fontSize === DEFAULT_FONT_SIZE}
            onClick={handleResetFontSize}
          />
          <CommandSection
            section={commandPaletteMenuSectionStructure}
            includeDivider
          />
          <CommandSection
            section={pdfControlsMenuSectionStructure}
            includeDivider
          />
        </MenuBarDropdown>
        <CommandDropdown
          menu={formatMenuStructure}
          title={t('format')}
          id="format"
        />
        <CommandDropdown
          menu={toolsMenuStructure}
          title={t('tools')}
          id="tools"
        />
        <MenuBarDropdown
          title={t('help')}
          id="help"
          className="ide-redesign-toolbar-dropdown-toggle-subdued ide-redesign-toolbar-button-subdued"
        >
          <MenuBarOption
            eventKey="keyboard_shortcuts"
            title={t('keyboard_shortcuts')}
            onClick={openKeyboardShortcutsModal}
          />
          {showDocumentation && (
            <MenuBarOption
              title={t('documentation')}
              eventKey="documentation"
              href="/learn"
              target="_blank"
              rel="noopener noreferrer"
            />
          )}
          {showSupport && (
            <>
              <OLDropdownDivider />
              <MenuBarOption
                eventKey="contact_us"
                title={t('contact_us')}
                onClick={openContactUsModal}
              />
            </>
          )}
        </MenuBarDropdown>
      </MenuBar>
      <WordCountModal
        show={showWordCountModal}
        handleHide={() => setShowWordCountModal(false)}
      />
      <JournalTemplateModal
        show={showJournalTemplateModal}
        handleHide={() => setShowJournalTemplateModal(false)}
      />
      <PublicationUnitsModal
        show={showPublicationUnitsModal}
        handleHide={() => setShowPublicationUnitsModal(false)}
      />
      <AbstractToolsModal
        show={showAbstractToolsModal}
        handleHide={() => setShowAbstractToolsModal(false)}
      />
      <AuthorsModal
        show={showAuthorsModal}
        handleHide={() => setShowAuthorsModal(false)}
      />
      <GitCommands />
      <EditorCloneProjectModalWrapper
        show={showCloneProjectModal}
        handleHide={() => setShowCloneProjectModal(false)}
        openProject={openProject}
      />
      {menubarExtraComponents.map(
        ({ import: { default: Component } }, index) => (
          <Component key={index} />
        )
      )}
    </>
  )
}
