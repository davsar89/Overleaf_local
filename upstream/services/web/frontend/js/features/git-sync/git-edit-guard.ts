import { EditorState, Transaction } from '@codemirror/state'

/**
 * Desktop: set (by GitCommands) while the Git remote has commits the project lacks and the user
 * hasn't said "Not now": an edit is then held back and `ask` opens Sync with Git instead, so editing
 * starts from the latest version.
 */
export const editGuard: { ask: (() => void) | null } = { ask: null }

/** Drops a local edit while `editGuard.ask` is set; changes from the server always pass. */
export const gitEditGuard = () =>
  EditorState.transactionFilter.of(tr => {
    if (!editGuard.ask || !tr.docChanged || tr.annotation(Transaction.remote))
      return tr
    editGuard.ask()
    return []
  })
