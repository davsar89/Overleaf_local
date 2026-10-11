// The word around a caret offset, like the browser's double-click selection.
// A right-click selects nothing on Windows, so the PDF context menu uses this
// to put the editor cursor on the same word a double-click would.
// Checked by test/pdf-word-at.test.mjs.
export function wordAt(text: string, offset: number): string | undefined {
  const before = /[\p{L}\p{M}\p{N}_-]*$/u.exec(text.slice(0, offset))![0]
  const after = /^[\p{L}\p{M}\p{N}_-]*/u.exec(text.slice(offset))![0]
  return before + after || undefined
}
