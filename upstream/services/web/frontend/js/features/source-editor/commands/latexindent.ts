import { EditorView } from '@codemirror/view'
import { indentUnit } from '@codemirror/language'
import { postJSON } from '@/infrastructure/fetch-json'
import getMeta from '@/utils/meta'
import { debugConsole } from '@/utils/debugging'
import {
  dedent,
  formatChanges,
  indentLines,
} from '../utils/latexindent-changes'
import { showLatexindentToast } from '../components/latexindent-toasts'

let running = false

/**
 * Formats the selected lines, or the whole file when nothing is selected, with
 * the latexindent bundled in the desktop app. Selected lines keep their place
 * in the file's indentation. One Ctrl+Z undoes the whole format.
 */
export function formatWithLatexindent(view: EditorView): boolean {
  if (view.state.readOnly) {
    return false
  }
  if (!running) {
    running = true
    format(view).finally(() => {
      running = false
    })
  }
  return true
}

async function format(view: EditorView) {
  const { state } = view
  const { doc } = state
  const { main } = state.selection
  let from = 0
  let to = doc.length
  if (!main.empty) {
    from = doc.lineAt(main.from).from
    const last = doc.lineAt(main.to)
    // a selection that ends at the start of a line leaves that line out
    to = last.from === main.to && main.to > from ? last.from - 1 : last.to
  }
  const original = state.sliceDoc(from, to)
  // latexindent indents from column 0, so a selection is sent without its base
  // indentation and gets it back afterwards
  const { text, indent } = main.empty
    ? { text: original, indent: '' }
    : dedent(original)

  let formatted: string
  try {
    ;({ text: formatted } = await postJSON<{ text: string }>(
      `/project/${getMeta('ol-project_id')}/latexindent`,
      { body: { text, indent: state.facet(indentUnit) } }
    ))
  } catch (error) {
    debugConsole.error('latexindent failed', error)
    showLatexindentToast('failed')
    return
  }

  if (view.state.doc !== doc) {
    // typing or a collaborator's edit arrived meanwhile; don't overwrite it
    showLatexindentToast('changed')
    return
  }
  const changes = formatChanges(from, original, indentLines(formatted, indent))
  if (changes.length) {
    view.dispatch({ changes, userEvent: 'input.format' })
  }
}
