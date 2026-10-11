// Pure helpers for applying latexindent's output to the editor (no imports, so
// the root `node --test` suite can load this file directly).

export type TextChange = { from: number; to: number; insert: string }

/** Removes the leading whitespace shared by all non-blank lines. */
export function dedent(text: string): { text: string; indent: string } {
  const lines = text.split('\n')
  const leads = lines
    .filter(line => line.trim())
    .map(line => /^[ \t]*/.exec(line)![0])
  let indent = leads[0] ?? ''
  for (const lead of leads) {
    while (!lead.startsWith(indent)) indent = indent.slice(0, -1)
  }
  return {
    text: lines
      .map(line => (line.trim() ? line.slice(indent.length) : line))
      .join('\n'),
    indent,
  }
}

/** Adds `indent` to every non-blank line. */
export function indentLines(text: string, indent: string): string {
  return text
    .split('\n')
    .map(line => (line.trim() ? indent + line : line))
    .join('\n')
}

/** One change covering only the part of `before` that differs from `after`. */
function trimmed(from: number, before: string, after: string): TextChange {
  const max = Math.min(before.length, after.length)
  let start = 0
  while (start < max && before[start] === after[start]) start++
  let end = 0
  while (
    end < max - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++
  }
  return {
    from: from + start,
    to: from + before.length - end,
    insert: after.slice(start, after.length - end),
  }
}

/**
 * Changes that turn `before` (found at `offset` in the document) into `after`.
 * latexindent keeps the line count unless asked to move line breaks, so each
 * changed line becomes its own small change: cursors, collaborators and
 * tracked changes then see only the whitespace that moved.
 * If the line count does differ, one change replaces the differing span, and
 * a cursor inside it moves to the span's end. Upgrade path: a line diff with
 * the `diff` package the frontend already uses.
 */
export function formatChanges(
  offset: number,
  before: string,
  after: string
): TextChange[] {
  if (before === after) return []
  const oldLines = before.split('\n')
  const newLines = after.split('\n')
  if (oldLines.length !== newLines.length) {
    return [trimmed(offset, before, after)]
  }
  const changes: TextChange[] = []
  let pos = offset
  oldLines.forEach((line, i) => {
    if (line !== newLines[i]) changes.push(trimmed(pos, line, newLines[i]))
    pos += line.length + 1
  })
  return changes
}
