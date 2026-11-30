// @ts-check
/**
 * Scanning LaTeX source: a "code view" is the same text with comments and
 * verbatim content blanked, so commands are found only where LaTeX would see
 * them and every position still matches the original text. Pure, with no
 * imports: the converter, the author list, the editor and the root
 * `node --test` suite all load it.
 */
const VERBATIM_ENVS = ['verbatim', 'Verbatim', 'lstlisting', 'minted', 'alltt']

/** @param {string} text */
export function codeView(text) {
  const out = text.split('')
  /** @param {number} start @param {number} end */
  const blank = (start, end) => {
    for (let i = start; i < end; i++) if (out[i] !== '\n') out[i] = ' '
  }
  /** @type {[number, number][]} spans where % is an ordinary character */
  const literal = []
  /** @type {[number, number][]} spans whose content is not LaTeX code */
  const verbatim = []
  for (const env of VERBATIM_ENVS) {
    const re = new RegExp(
      `\\\\begin\\{${env}\\*?\\}[^]*?\\\\end\\{${env}\\*?\\}`,
      'g'
    )
    for (const m of text.matchAll(re))
      verbatim.push([m.index, m.index + m[0].length])
  }
  for (const m of text.matchAll(/\\verb\*?([^A-Za-z\s*])/g)) {
    const end = text.indexOf(m[1], m.index + m[0].length)
    verbatim.push([m.index, end === -1 ? text.length : end + 1])
  }
  for (const m of text.matchAll(/\\(?:url|nolinkurl|path)\s*\{/g)) {
    const end = matchBrace(text, m.index + m[0].length - 1)
    literal.push([m.index, end === -1 ? text.length : end])
  }
  literal.push(...verbatim)
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
    } else if (
      text[i] === '%' &&
      !literal.some(([start, end]) => start <= i && i < end)
    ) {
      const eol = text.indexOf('\n', i)
      blank(i, eol === -1 ? text.length : eol)
      i = eol === -1 ? text.length : eol
    }
  }
  for (const [start, end] of verbatim) blank(start, end)
  return out.join('')
}

/** Index after the brace matching text[i] === '{', or -1 when it never closes. */
export function matchBrace(/** @type {string} */ text, /** @type {number} */ i) {
  let depth = 0
  for (let j = i; j < text.length; j++) {
    if (text[j] === '\\') j++
    else if (text[j] === '{') depth++
    else if (text[j] === '}' && --depth === 0) return j + 1
  }
  return -1
}

/** Index after the ']' closing an optional argument at text[i] === '['. */
export function matchBracket(
  /** @type {string} */ text,
  /** @type {number} */ i,
  close = ']'
) {
  let depth = 0
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') j++
    else if (text[j] === '{') depth++
    else if (text[j] === '}') depth--
    else if (text[j] === close && depth === 0) return j + 1
  }
  return -1
}

export const skipSpace = (/** @type {string} */ text, /** @type {number} */ i) => {
  while (i < text.length && /\s/.test(text[i])) i++
  return i
}

/**
 * Every \name in a code view, with its optional and brace arguments (as code,
 * so without comments) and their spans (to read the original text). A command
 * whose braces never close is skipped: it is left alone instead of the rest of
 * the document being treated as its argument. `name` may be a regex fragment.
 * @param {string} code
 * @param {string} name
 * @returns {{start: number, end: number, optional: string[], parenthetical: string[], args: string[], spans: [number, number][]}[]}
 */
export function findCommands(code, name, { args = 1, optionals = 1, from = 0 } = {}) {
  const found = []
  const re = new RegExp(`\\\\(?:${name})(?![A-Za-z@])\\*?`, 'g')
  re.lastIndex = from
  for (let m = re.exec(code); m; m = re.exec(code)) {
    let j = m.index + m[0].length
    const optional = []
    /** @type {[number, number][]} */
    const spans = []
    for (let k = 0; k < optionals; k++) {
      const s = skipSpace(code, j)
      if (code[s] !== '[') break
      const e = matchBracket(code, s)
      if (e === -1) break
      optional.push(code.slice(s + 1, e - 1))
      spans.push([s + 1, e - 1])
      j = e
    }
    // Copernicus Author accepts (prefix)(suffix) before its two name fields.
    const parenthetical = []
    if (name === 'Author')
      for (let k = 0; k < 2; k++) {
        const s = skipSpace(code, j)
        const e = code[s] === '(' ? matchBracket(code, s, ')') : -1
        if (e === -1) break
        parenthetical.push(code.slice(s + 1, e - 1))
        j = e
      }
    const argv = []
    for (let k = 0; k < args; k++) {
      const s = skipSpace(code, j)
      const e = code[s] === '{' ? matchBrace(code, s) : -1
      if (e === -1) break
      argv.push(code.slice(s + 1, e - 1))
      spans.push([s + 1, e - 1])
      j = e
    }
    if (argv.length < args) continue
    found.push({
      start: m.index,
      end: j,
      optional,
      parenthetical,
      args: argv,
      spans,
    })
    re.lastIndex = j
  }
  return found
}

/** First \begin{name}...\end{name} in a code view, with its body. */
export function findEnvironment(
  /** @type {string} */ code,
  /** @type {string} */ name,
  from = 0
) {
  const re = new RegExp(
    `\\\\begin\\{${name}\\}([^]*?)\\\\end\\{${name}\\}`,
    'g'
  )
  re.lastIndex = from
  const m = re.exec(code)
  return m && { start: m.index, end: m.index + m[0].length, body: m[1] }
}

/** Splits at top-level \and, or at \\ (with its optional * and [length]). */
export function splitTopLevel(
  /** @type {string} */ text,
  /** @type {'and'|'newline'|'authors'} */ by
) {
  const parts = []
  let depth = 0
  let last = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}') depth--
    else if (text[i] === '\\') {
      let next = i + 2 // past an escaped character
      if (
        depth === 0 &&
        (by === 'and' || by === 'authors') &&
        /^\\and(?![A-Za-z@])/.test(text.slice(i, i + 5))
      ) {
        next = i + 4
      } else if (depth === 0 && by === 'newline' && text[i + 1] === '\\') {
        if (text[next] === '*') next++
        const bracket = skipSpace(text, next)
        if (text[bracket] === '[' && matchBracket(text, bracket) !== -1) {
          next = matchBracket(text, bracket)
        }
      } else {
        i++
        continue
      }
      parts.push(text.slice(last, i))
      last = next
      i = next - 1
    } else if (depth === 0 && by === 'authors') {
      const separator = /^(?:,|\s+and\s+)/.exec(text.slice(i))
      if (separator) {
        parts.push(text.slice(last, i))
        last = i + separator[0].length
        i = last - 1
      }
    }
  }
  parts.push(text.slice(last))
  return parts.map(clean).filter(Boolean)
}

/** Collapses the blanked-out comment space left in moved pieces. */
export const clean = (/** @type {string} */ s) =>
  s
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()

// ---------------------------------------------------------------------------
// Editing helpers. Each step re-reads the code view after editing.

export const lineStart = (/** @type {string} */ text, /** @type {number} */ i) =>
  text.lastIndexOf('\n', i - 1) + 1

export const lineEnd = (/** @type {string} */ text, /** @type {number} */ i) => {
  const end = text.indexOf('\n', i)
  return end === -1 ? text.length : end
}

/**
 * Removes [start, end), and the whole line when nothing else is left on it,
 * without leaving two blank lines where the removed line stood between them.
 */
export function cut(
  /** @type {string} */ text,
  /** @type {number} */ start,
  /** @type {number} */ end
) {
  const ls = lineStart(text, start)
  const le = lineEnd(text, end)
  const rest = text.slice(end, le)
  if (!text.slice(ls, start).trim() && rest.trim().startsWith('%')) {
    return text.slice(0, start) + rest.trimStart() + text.slice(le) // keep its comment
  }
  if (text.slice(ls, start).trim() || rest.trim()) {
    return text.slice(0, start) + text.slice(end)
  }
  let after = Math.min(le + 1, text.length)
  const previousBlank =
    ls > 0 && !text.slice(lineStart(text, ls - 1), ls - 1).trim()
  if (previousBlank && text[after] === '\n') after++
  return text.slice(0, ls) + text.slice(after)
}

export const insertLinesAfter = (
  /** @type {string} */ text,
  /** @type {number} */ i,
  /** @type {string[]} */ lines
) => {
  if (!lines.length) return text
  const le = lineEnd(text, i)
  return text.slice(0, le) + '\n' + lines.join('\n') + text.slice(le)
}

export const insertLinesBefore = (
  /** @type {string} */ text,
  /** @type {number} */ i,
  /** @type {string[]} */ lines
) => {
  if (!lines.length) return text
  const ls = lineStart(text, i)
  return text.slice(0, ls) + lines.join('\n') + '\n' + text.slice(ls)
}

export const beginDocument = (/** @type {string} */ code) =>
  code.search(/\\begin\{document\}/)

/** The packages the preamble loads. */
export function loadedPackages(/** @type {string} */ code) {
  const preamble = code.slice(0, beginDocument(code))
  return new Set(
    [
      ...findCommands(preamble, 'usepackage'),
      ...findCommands(preamble, 'RequirePackage'),
    ].flatMap(c => c.args[0].split(',').map(name => name.trim()))
  )
}
