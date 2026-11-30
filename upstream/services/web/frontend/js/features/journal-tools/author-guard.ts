import { EditorState, StateField, Text, Transaction } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import {
  headEnd,
  readAuthors,
} from '../../../../app/src/Features/JournalTemplates/AuthorList.mjs'

/**
 * Desktop: the main document's authors and affiliations are edited with Tools > Authors and
 * affiliations (authors-modal.tsx), which numbers the affiliations. The menu bar sets the main
 * document's id and `open`, which opens that dialog.
 */
export const authorGuard: {
  open: (() => void) | null
  rootDocId: string | null
} = { open: null, rootDocId: null }

// `root`: the main document when the span was found; another one makes it stale
type Locked = {
  root: string | null
  span: { from: number; to: number } | null
  headEnd: number
}

/** The locked author block of a main document (AuthorList.mjs), and where its head ends. */
function locked(docId: string, doc: Text): Locked {
  const root = authorGuard.rootDocId
  if (docId !== root) return { root, span: null, headEnd: Infinity }
  const text = doc.toString()
  const read = readAuthors(text)
  return {
    root,
    span: read?.locked ? { from: read.start, to: read.end } : null,
    headEnd: read?.headEnd ?? headEnd(text),
  }
}

/**
 * Drops a local edit inside the main document's locked author block and opens the dialog instead.
 * Changes from the server (the dialog's own, the folder, Git, template switches) always pass, as
 * do undo, redo and Format document. The block is found again only when an edit reaches the
 * document's head (before its abstract), so typing in the body costs nothing.
 */
export const authorBlockGuard = (docId: string) => {
  const field = StateField.define<Locked>({
    create: state => locked(docId, state.doc),
    update(value, tr) {
      if (value.root !== authorGuard.rootDocId) return locked(docId, tr.state.doc)
      if (!tr.docChanged) return value
      let first = Infinity
      tr.changes.iterChangedRanges(from => {
        first = Math.min(first, from)
      })
      if (first < value.headEnd) return locked(docId, tr.state.doc)
      return {
        root: value.root,
        span: value.span && {
          from: tr.changes.mapPos(value.span.from),
          to: tr.changes.mapPos(value.span.to),
        },
        headEnd: tr.changes.mapPos(value.headEnd),
      }
    },
    provide: field =>
      EditorView.decorations.compute([field], state => {
        const { span } = state.field(field)
        return span
          ? Decoration.set(
              Decoration.mark({
                class: 'ol-cm-author-block',
                attributes: {
                  title: 'Edit with Tools > Authors and affiliations',
                },
              }).range(span.from, span.to)
            )
          : Decoration.none
      }),
  })

  return [
    field,
    EditorState.transactionFilter.of(tr => {
      if (
        !tr.docChanged ||
        tr.annotation(Transaction.remote) ||
        tr.isUserEvent('undo') ||
        tr.isUserEvent('redo') ||
        tr.isUserEvent('input.format')
      )
        return tr
      let value = tr.startState.field(field)
      // the main document changed since: no transaction has rescanned yet
      if (value.root !== authorGuard.rootDocId)
        value = locked(docId, tr.startState.doc)
      const { span } = value
      if (!span) return tr
      let inside = false
      tr.changes.iterChangedRanges((from, to) => {
        // an insertion strictly inside, or a change overlapping it; next to it is fine
        if (from < span.to && to > span.from) inside = true
      })
      if (!inside) return tr
      authorGuard.open?.()
      return []
    }),
    EditorView.baseTheme({
      '.ol-cm-author-block': {
        backgroundColor: 'rgba(120, 120, 120, 0.12)',
      },
    }),
  ]
}
