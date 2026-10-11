// @ts-check
/**
 * Switches a main LaTeX document between the standard article class and AGU's
 * agujournal2019 template. Pure string functions with no imports, so the root
 * `node --test` suite loads them directly.
 *
 * Only the class, the title block, the template's required parts and
 * conflicting packages change. Body text is kept, except natbib/biblatex
 * citations: AGU allows only \cite and \citeA, and they would not compile once
 * natbib is disabled. Nothing is deleted: lines that have to go are commented
 * out with a reason, and lines only the other template uses (the class line,
 * \date, geometry, \journalname, \draftfalse, \linenumbers) are "kept for" it
 * and come back on the switch back. Comments inside pieces that move (title,
 * authors, key points) follow them as comment lines. What only the switch to
 * AGU added (unfilled placeholders, AGU_FIX) goes again on the way back.
 */

/** Journals listed in AGU's template, plus AGU Advances from its guidelines. */
export const AGU_JOURNALS = [
  'AGU Advances',
  'Earth and Space Science',
  "Earth's Future",
  'Geochemistry, Geophysics, Geosystems',
  'GeoHealth',
  'Geophysical Research Letters',
  'Global Biogeochemical Cycles',
  'JGR: Atmospheres',
  'JGR: Biogeosciences',
  'JGR: Earth Surface',
  'JGR: Oceans',
  'JGR: Planets',
  'JGR: Solid Earth',
  'JGR: Space Physics',
  'Journal of Advances in Modeling Earth Systems (JAMES)',
  'Paleoceanography and Paleoclimatology',
  'Radio Science',
  'Reviews of Geophysics',
  'Space Weather',
  'Tectonics',
  'Water Resources Research',
]

export const TEMPLATES = {
  article: { name: 'Standard article', files: [] },
  agu: {
    name: 'AGU journal',
    // in web/app/templates/journal-templates/agu
    files: ['agujournal2019.cls', 'trackchanges.sty'],
  },
}

export class TemplateError extends Error {}

/**
 * `journal` is the AGU journal, or for an article the one kept from its AGU
 * version. `needsAguFix`: an AGU document without AGU_FIX.
 * @param {string} text
 * @returns {{template: 'agu'|'article'|null, documentClass: string|null, journal: string|null, needsAguFix: boolean}}
 */
export function detectTemplate(text) {
  const code = codeView(text)
  const documentClass = findCommands(code, 'documentclass')[0]
  if (!documentClass) {
    return {
      template: null,
      documentClass: null,
      journal: null,
      needsAguFix: false,
    }
  }
  const name = documentClass.args[0].trim()
  const agu = name === 'agujournal2019'
  const journal = agu
    ? findCommands(code, 'journalname')[0]?.args[0]
    : findCommands(
        findKept(text, 'AGU', 'journalname')?.command ?? '',
        'journalname'
      )[0]?.args[0]
  return {
    template: agu ? 'agu' : 'article',
    documentClass: name,
    journal: journal == null ? null : clean(journal),
    needsAguFix: agu && !hasAguFix(code),
  }
}

/**
 * @param {string} text
 * @param {{template: 'agu'|'article', journal?: string}} target
 * @returns {{text: string, changes: string[], warnings: string[]}}
 */
export function convertDocument(text, { template, journal }) {
  const current = detectTemplate(text)
  if (!current.template) {
    throw new TemplateError('The main document has no \\documentclass.')
  }
  if (!/\\begin\{document\}/.test(codeView(text))) {
    throw new TemplateError('The main document has no \\begin{document}.')
  }
  if (template === 'agu') {
    if (!journal) throw new TemplateError('Choose an AGU journal.')
    return current.template === 'agu'
      ? setJournal(text, journal)
      : articleToAgu(text, journal, current.documentClass ?? '')
  }
  if (current.template === 'agu') return aguToArticle(text)
  return { text, changes: [], warnings: [] }
}

// ---------------------------------------------------------------------------
// Scanning: a "code view" is the same text with comments and verbatim content
// blanked, so commands are found only where LaTeX would see them and every
// position still matches the original text.

const VERBATIM_ENVS = ['verbatim', 'Verbatim', 'lstlisting', 'minted', 'alltt']

/** @param {string} text */
function codeView(text) {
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
function matchBrace(/** @type {string} */ text, /** @type {number} */ i) {
  let depth = 0
  for (let j = i; j < text.length; j++) {
    if (text[j] === '\\') j++
    else if (text[j] === '{') depth++
    else if (text[j] === '}' && --depth === 0) return j + 1
  }
  return -1
}

/** Index after the ']' closing an optional argument at text[i] === '['. */
function matchBracket(/** @type {string} */ text, /** @type {number} */ i) {
  let depth = 0
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') j++
    else if (text[j] === '{') depth++
    else if (text[j] === '}') depth--
    else if (text[j] === ']' && depth === 0) return j + 1
  }
  return -1
}

const skipSpace = (/** @type {string} */ text, /** @type {number} */ i) => {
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
 * @returns {{start: number, end: number, optional: string[], args: string[], spans: [number, number][]}[]}
 */
function findCommands(code, name, { args = 1, optionals = 1, from = 0 } = {}) {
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
    found.push({ start: m.index, end: j, optional, args: argv, spans })
    re.lastIndex = j
  }
  return found
}

/** First \begin{name}...\end{name} in a code view, with its body. */
function findEnvironment(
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
function splitTopLevel(
  /** @type {string} */ text,
  /** @type {'and'|'newline'} */ by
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
        by === 'and' &&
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
    }
  }
  parts.push(text.slice(last))
  return parts.map(clean).filter(Boolean)
}

/** Collapses the blanked-out comment space left in moved pieces. */
const clean = (/** @type {string} */ s) =>
  s
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()

// ---------------------------------------------------------------------------
// Editing helpers. Each step re-reads the code view after editing.

const lineStart = (/** @type {string} */ text, /** @type {number} */ i) =>
  text.lastIndexOf('\n', i - 1) + 1

const lineEnd = (/** @type {string} */ text, /** @type {number} */ i) => {
  const end = text.indexOf('\n', i)
  return end === -1 ? text.length : end
}

/**
 * Removes [start, end), and the whole line when nothing else is left on it,
 * without leaving two blank lines where the removed line stood between them.
 */
function cut(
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

/** Comments out [start, end) on lines of its own, keeping the original text. */
function disable(
  /** @type {string} */ text,
  /** @type {number} */ start,
  /** @type {number} */ end,
  /** @type {string} */ note
) {
  const commented =
    text
      .slice(start, end)
      .split('\n')
      .map(line => `% ${line}`)
      .join('\n') + ` % ${note}\n`
  const ls = lineStart(text, start)
  const rest = cut(text, start, end)
  return rest.slice(0, ls) + commented + rest.slice(ls)
}

const insertLinesAfter = (
  /** @type {string} */ text,
  /** @type {number} */ i,
  /** @type {string[]} */ lines
) => {
  if (!lines.length) return text
  const le = lineEnd(text, i)
  return text.slice(0, le) + '\n' + lines.join('\n') + text.slice(le)
}

const insertLinesBefore = (
  /** @type {string} */ text,
  /** @type {number} */ i,
  /** @type {string[]} */ lines
) => {
  if (!lines.length) return text
  const ls = lineStart(text, i)
  return text.slice(0, ls) + lines.join('\n') + '\n' + text.slice(ls)
}

/** Inserts a block of lines with a blank line on each side. */
const insertBlockBefore = (
  /** @type {string} */ text,
  /** @type {number} */ i,
  /** @type {string[]} */ lines
) => {
  const ls = lineStart(text, i)
  const previousBlank =
    ls === 0 || !text.slice(lineStart(text, ls - 1), ls - 1).trim()
  return insertLinesBefore(text, i, [...(previousBlank ? [] : ['']), ...lines])
}

const beginDocument = (/** @type {string} */ code) =>
  code.search(/\\begin\{document\}/)

/** Commented-out copy of a command, one "% " per line, then the note. */
const commented = (/** @type {string} */ command, /** @type {string} */ note) =>
  command
    .split('\n')
    .map(line => `% ${line}`)
    .join('\n') + ` % ${note}`

const keptNote = (/** @type {'article'|'AGU'} */ version) =>
  `kept for the ${version} version`

/**
 * The single-line \name that a switch away from `version` commented out, with
 * the span of its comment line.
 * @param {string} text
 * @param {'article'|'AGU'} version
 * @param {string} name
 */
function findKept(text, version, name) {
  const m = new RegExp(
    `^% (\\\\${name}(?![A-Za-z@])[^\\n]*) % (?:[^%\\n]*; )?${keptNote(version)}$`,
    'm'
  ).exec(text)
  return m && { command: m[1], start: m.index, end: m.index + m[0].length }
}

/** Uncomments the \name kept for `version`; null when there is none. */
function restoreKept(
  /** @type {string} */ text,
  /** @type {'article'|'AGU'} */ version,
  /** @type {string} */ name
) {
  const kept = findKept(text, version, name)
  return kept && text.slice(0, kept.start) + kept.command + text.slice(kept.end)
}

/**
 * Puts the target's class line in place of the current one: the line kept by
 * an earlier switch (an amsart document gets amsart back), else `line`. The
 * current line is kept, right below, for the switch back.
 * @param {string} text
 * @param {{line: string, version: 'article'|'AGU', from: 'article'|'AGU'}} target
 */
function swapClass(text, { line, version, from }) {
  const kept = findKept(text, version, 'documentclass')
  if (kept) {
    line = kept.command
    text = cut(text, kept.start, kept.end)
  }
  const current = findCommands(codeView(text), 'documentclass')[0]
  const old = text.slice(current.start, current.end)
  text = text.slice(0, current.start) + line + text.slice(current.end)
  return insertLinesAfter(text, current.start, [commented(old, keptNote(from))])
}

/** The comments inside [start, end), as comment lines. */
function commentLines(
  /** @type {string} */ text,
  /** @type {number} */ start,
  /** @type {number} */ end
) {
  return text
    .slice(start, end)
    .split('\n')
    .flatMap(line => {
      const comment = /(?:^|[^\\])(?:\\\\)*%(.*)$/.exec(line)?.[1]
      return comment?.trim() ? [`%${comment}`] : []
    })
}

// What agujournal2019 (2019) needs with current LaTeX and hyperref:
// - Its copy of LaTeX's \@array centres tables with \vcenter, which works only
//   in math mode, and LaTeX 2026-06 stopped putting tabular in math mode (its
//   own \@array uses \vcenter@text): every [c] tabular fails with "Missing $
//   inserted". \vcenter@text inside AGU's \@array fixes it; on older LaTeX it
//   is undefined and nothing changes.
// - The class loads apacite, so a document's hyperref comes after it and
//   rewrites \bibcite to wrap each citation label in a link, which apacite's
//   \cite cannot expand ("Argument of \@@cite has an extra }"). hyperref skips
//   that rewrite when \hyper@nopatch@bib is defined; apacite adds its own links.
const AGU_FIX = [
  '% Fixes agujournal2019 needs with current LaTeX: tables (LaTeX 2026-06 sets',
  '% them outside math mode) and apacite citations when hyperref is loaded.',
  '\\makeatletter',
  '\\@ifundefined{vcenter@text}{}{\\let\\agu@array\\@array\\def\\@array{\\let\\vcenter\\vcenter@text\\agu@array}}',
  '\\def\\hyper@nopatch@bib{}',
  '\\makeatother',
]
const AGU_FIX_CHANGE =
  'Added the fixes agujournal2019 needs with current LaTeX (tables, and citations with hyperref)'
const hasAguFix = (/** @type {string} */ code) =>
  /\\vcenter@text(?![A-Za-z@])/.test(code)

/** Packages loaded before \begin{document}. */
function loadedPackages(/** @type {string} */ code) {
  const preamble = code.slice(0, beginDocument(code))
  return new Set(
    [
      ...findCommands(preamble, 'usepackage'),
      ...findCommands(preamble, 'RequirePackage'),
    ].flatMap(c => c.args[0].split(',').map(name => name.trim()))
  )
}

/** Heading commands in the body whose title matches a pattern. */
function findHeading(/** @type {string} */ code, /** @type {RegExp} */ title) {
  const from = beginDocument(code)
  return findCommands(code, 'section', { from }).find(c =>
    title.test(clean(c.args[0]))
  )
}

const PLS_TITLE = /plain language summary/i
const OPEN_RESEARCH_TITLE = /open research|availability/i
const CONFLICT_TITLE = /conflicts? of interest|competing interests?/i
const KEY_POINTS_TITLE = /^key points$/i
const ACKNOWLEDGMENTS_TITLE = /^acknowledge?ments?$/i
// Marks where the title block goes while the rest of the document is edited.
const TITLE_BLOCK = '\u0001TITLE-BLOCK\u0001'

// AGU's required parts, added by the switch to AGU when missing. The switch
// back removes them while they are exactly as added.
const PLACEHOLDERS = {
  abstract: [
    '\\begin{abstract}',
    '=enter your abstract here=',
    '\\end{abstract}',
  ],
  summary: [
    '\\section*{Plain Language Summary}',
    '=Enter your Plain Language Summary here or delete this section=',
  ],
  openResearch: [
    '\\section*{Open Research Section}',
    '=Enter where the data and software supporting the conclusions can be obtained=',
  ],
  conflicts: [
    '\\section*{Conflict of Interest disclosure}',
    '=Enter a conflict of interest statement, or: The authors declare there are no conflicts of interest for this manuscript.=',
  ],
  acknowledgments: ['\\acknowledgments', '=Enter acknowledgments here='],
}
// an unfilled "=enter title here=" style placeholder
const unfilled = (/** @type {string} */ s) => /^=[^=\n]*=$/.test(clean(s))

/** Removes `lines` where they stand as whole lines of the text. */
function removeLines(
  /** @type {string} */ text,
  /** @type {string[]} */ lines
) {
  const block = lines.join('\n')
  const at = text.indexOf(block)
  const whole =
    at !== -1 &&
    (at === 0 || text[at - 1] === '\n') &&
    (text[at + block.length] ?? '\n') === '\n'
  return whole ? cut(text, at, at + block.length) : text
}

// ---------------------------------------------------------------------------
// AGU journal change

function setJournal(/** @type {string} */ text, /** @type {string} */ journal) {
  const changes = []
  let code = codeView(text)
  if (!hasAguFix(code)) {
    const documentClass = findCommands(code, 'documentclass')[0]
    text = insertLinesAfter(text, documentClass.start, AGU_FIX)
    changes.push(AGU_FIX_CHANGE)
    code = codeView(text)
  }
  const existing = findCommands(code, 'journalname')[0]
  if (!existing || clean(existing.args[0]) !== journal) {
    const command = `\\journalname{${journal}}`
    text = existing
      ? text.slice(0, existing.start) + command + text.slice(existing.end)
      : insertLinesBefore(text, beginDocument(code), [command])
    changes.push(`Journal: ${journal}`)
  }
  return { text, changes, warnings: [] }
}

// ---------------------------------------------------------------------------
// Standard article (or another class) -> AGU

const CONFLICTS = {
  natbib: 'agujournal2019 loads apacite for citations',
  cite: 'agujournal2019 loads apacite for citations',
  biblatex: 'agujournal2019 uses BibTeX with apacite',
  authblk: 'agujournal2019 defines its own \\affil',
  geometry: `agujournal2019 sets the page layout; ${keptNote('article')}`,
}

// apacite equivalents; AGU allows only \cite and \citeA in practice
const CITATIONS = {
  citep: 'cite',
  Citep: 'cite',
  citet: 'citeA',
  Citet: 'citeA',
  citealp: 'citeNP',
  citealt: 'citeNP',
  citeyearpar: 'citeyear',
  citeyear: 'citeyearNP',
  parencite: 'cite',
  Parencite: 'cite',
  textcite: 'citeA',
  Textcite: 'citeA',
  autocite: 'cite',
  Autocite: 'cite',
}

/**
 * @param {string} text
 * @param {string} journal
 * @param {string} sourceClass
 */
function articleToAgu(text, journal, sourceClass) {
  const changes = [
    `Document class: ${sourceClass} → agujournal2019 (journal: ${journal})`,
  ]
  const warnings = []
  const placeholders = []
  let code = codeView(text)
  const packages = loadedPackages(code)
  // natbib reads the "Author(Year)" labels of an inline thebibliography, so
  // there it stays, on top of apacite, with its citations
  const keepNatbib = /\\begin\{thebibliography\}/.test(code)
  const conflicts = (/** @type {string} */ name) =>
    name in CONFLICTS && !(keepNatbib && name === 'natbib')

  // The title block goes where \maketitle was, else at the top of the body,
  // and always before the abstract (some classes put the abstract first).
  const body = beginDocument(code)
  const maketitle = findCommands(code, 'maketitle', {
    args: 0,
    optionals: 0,
    from: body,
  })[0]
  const abstractStart =
    findEnvironment(code, 'abstract', body)?.start ?? Infinity
  if (maketitle && maketitle.start < abstractStart) {
    text =
      text.slice(0, maketitle.start) + TITLE_BLOCK + text.slice(maketitle.end)
  } else {
    if (maketitle) text = cut(text, maketitle.start, maketitle.end)
    text =
      abstractStart === Infinity
        ? insertLinesAfter(text, body, [TITLE_BLOCK])
        : insertLinesBefore(text, abstractStart, [TITLE_BLOCK, ''])
  }
  code = codeView(text)

  const title = findCommands(code, 'title')
  const authors = findCommands(code, 'author')
  const affils = packages.has('authblk') ? findCommands(code, 'affil') : []
  const notesOf = (/** @type {{start: number, end: number}[]} */ pieces) =>
    pieces.flatMap(p => commentLines(text, p.start, p.end))
  const titleNotes = [
    // agujournal2019's \title has no short form
    ...title.flatMap(t =>
      t.optional.length ? [`% short title: ${clean(t.optional[0])}`] : []
    ),
    ...notesOf(title),
  ]
  const authorNotes = notesOf([...authors, ...affils])
  const { names, affiliations, correspondings } = mapAuthors(authors, affils)
  for (const c of [...title, ...authors, ...affils].sort(
    (a, b) => b.start - a.start
  )) {
    text = cut(text, c.start, c.end)
  }
  // agujournal2019 prints no date; a date given is kept for the switch back.
  // One at a time: commenting out adds a line, which moves later positions.
  for (let date; (date = findCommands(codeView(text), 'date')[0]); ) {
    text = date.args[0].trim()
      ? disable(text, date.start, date.end, keptNote('article'))
      : cut(text, date.start, date.end)
  }

  // Key points written as a section by the AGU -> article direction come back.
  code = codeView(text)
  let keyPoints = [
    '=enter key point 1 here=',
    '=enter key point 2 here=',
    '=enter key point 3 here=',
  ]
  /** @type {string[]} */
  let keyNotes = []
  const keyHeading = findHeading(code, KEY_POINTS_TITLE)
  const list = keyHeading && findEnvironment(code, 'itemize', keyHeading.end)
  if (keyHeading && list && !code.slice(keyHeading.end, list.start).trim()) {
    keyPoints = list.body
      .split(/\\item(?![A-Za-z@])/)
      .slice(1)
      .map(clean)
    keyNotes = commentLines(text, keyHeading.start, list.end)
    text = cut(text, keyHeading.start, list.end)
  } else {
    placeholders.push('key points')
  }

  // Conflicting packages, newest first so earlier positions stay valid.
  code = codeView(text)
  const preamble = code.slice(0, beginDocument(code))
  for (const use of findCommands(preamble, 'usepackage').reverse()) {
    const listed = use.args[0]
      .split(',')
      .map(name => name.trim())
      .filter(Boolean)
    const conflicting = listed.filter(conflicts)
    if (!conflicting.length) continue
    const note = [...new Set(conflicting.map(name => CONFLICTS[name]))].join(
      '; '
    )
    const kept = listed.filter(name => !conflicts(name))
    const options = use.optional.length ? `[${use.optional[0]}]` : ''
    if (kept.length) {
      text =
        text.slice(0, use.start) +
        `\\usepackage${options}{${kept.join(',')}}` +
        text.slice(use.end)
      text = insertLinesBefore(text, use.start, [
        `% \\usepackage${options}{${conflicting.join(',')}} % ${note}`,
      ])
    } else {
      text = disable(text, use.start, use.end, note)
    }
    changes.push(
      `Disabled ${conflicting.map(name => `\\usepackage{${name}}`).join(', ')}: ${note}`
    )
  }

  code = codeView(text)
  for (const style of findCommands(code, 'bibliographystyle').reverse()) {
    text = disable(
      text,
      style.start,
      style.end,
      'agujournal2019 sets the bibliography style'
    )
    changes.push(
      'Disabled \\bibliographystyle: agujournal2019 sets the bibliography style'
    )
  }

  // biblatex resources become one BibTeX \bibliography.
  code = codeView(text)
  const resources = findCommands(code, 'addbibresource')
  if (resources.length) {
    const bibFiles = resources
      .map(r => r.args[0].trim().replace(/\.bib$/i, ''))
      .join(',')
    const print = findCommands(code, 'printbibliography', { args: 0 })
    for (const p of print.reverse()) {
      const original = text.slice(p.start, p.end)
      text =
        text.slice(0, p.start) +
        `\\bibliography{${bibFiles}}` +
        text.slice(p.end)
      text = insertLinesBefore(text, p.start, [
        commented(original, 'agujournal2019 uses \\bibliography'),
      ])
    }
    code = codeView(text)
    for (const r of findCommands(code, 'addbibresource').reverse()) {
      text = disable(text, r.start, r.end, 'agujournal2019 uses \\bibliography')
    }
    if (print.length) {
      changes.push(`biblatex bibliography → \\bibliography{${bibFiles}}`)
    } else {
      warnings.push(
        `Add \\bibliography{${bibFiles}} where the reference list should go.`
      )
    }
  }

  // Citations: only when natbib or biblatex defined these commands.
  if ((packages.has('natbib') && !keepNatbib) || packages.has('biblatex')) {
    const converted = convertCitations(text)
    text = converted.text
    if (converted.count) {
      changes.push(
        `Converted ${converted.count} citation command(s) to \\cite / \\citeA`
      )
    }
  }

  // Lines kept by an earlier switch to article return.
  const restored = ['linenumbers', 'draftfalse', 'journalname'].filter(name => {
    const back = restoreKept(text, 'AGU', name)
    if (back) text = back
    return back
  })

  // AGU's preamble lines that are missing.
  code = codeView(text)
  const have = loadedPackages(code)
  const additions = [
    ['url', '\\usepackage{url}'],
    ['lineno', '\\usepackage{lineno}'],
    ['trackchanges', '\\usepackage[inline]{trackchanges}'],
    ['soul', '\\usepackage{soul}'],
  ]
    .filter(([name]) => !have.has(name))
    .map(([, line]) => line)
  if (!/\\linenumbers(?![A-Za-z@])/.test(code)) additions.push('\\linenumbers')
  if (!hasAguFix(code)) additions.push(...AGU_FIX)
  text = insertLinesAfter(
    text,
    findCommands(code, 'documentclass')[0].start,
    additions
  )
  code = codeView(text)
  const before = []
  if (!/\\draftfalse(?![A-Za-z@])/.test(code)) before.push('\\draftfalse')
  const journalLine = findCommands(code, 'journalname')[0]
  if (journalLine) {
    text =
      text.slice(0, journalLine.start) +
      `\\journalname{${journal}}` +
      text.slice(journalLine.end)
    code = codeView(text)
  } else {
    before.push(`\\journalname{${journal}}`)
  }
  text = insertLinesBefore(text, beginDocument(code), before)

  // The title block itself.
  const block = [
    `\\title{${title.length ? clean(title[0].args[0]) : '=enter title here='}}`,
    ...titleNotes,
    '',
    `\\authors{${names || '=list all authors here='}}`,
    ...authorNotes,
    '',
    ...(affiliations.length
      ? affiliations.map(([id, place]) => `\\affiliation{${id}}{${place}}`)
      : ['\\affiliation{1}{=Affiliation Address=}']),
    '',
    ...(correspondings.length
      ? correspondings.map(c => `\\correspondingauthor{${c.name}}{${c.email}}`)
      : ['\\correspondingauthor{=name=}{=email address=}']),
    '',
    '\\begin{keypoints}',
    ...keyPoints.map(point => `\\item ${point}`),
    '\\end{keypoints}',
    ...keyNotes,
  ]
  changes.push(
    `Title block rewritten for AGU: ${names ? splitNames(names).length : 0} author(s), ${affiliations.length} affiliation(s)`
  )
  if (!title.length) placeholders.push('title')
  if (!names) placeholders.push('authors')
  if (!affiliations.length) placeholders.push('affiliations')
  if (!correspondings.length) placeholders.push('corresponding author')
  code = codeView(text)
  if (!findEnvironment(code, 'abstract')) {
    block.push('', ...PLACEHOLDERS.abstract)
    placeholders.push('abstract')
  }
  text = text.replace(TITLE_BLOCK, block.join('\n'))

  code = codeView(text)
  if (
    !findHeading(code, PLS_TITLE) &&
    !findEnvironment(code, 'plainlanguagesummary')
  ) {
    const abstract = findEnvironment(code, 'abstract', beginDocument(code))
    if (abstract) {
      // Body text without a heading of its own would read, and be counted by
      // AGU, as part of the summary.
      const next = code
        .slice(abstract.end)
        .replace(
          /^(?:\s|\\(?:newpage|clearpage|pagebreak|bigskip|medskip|smallskip)(?![A-Za-z@]))*/,
          ''
        )
      if (
        !/^\\(?:part|chapter|section|subsection|acknowledgments|bibliography|end\{document\})(?![A-Za-z@])/.test(
          next
        )
      ) {
        warnings.push(
          'The text after the abstract has no section heading, so it now sits under the Plain Language Summary heading; start it with one, such as \\section{Introduction}.'
        )
      }
      text = insertLinesAfter(text, abstract.end, [
        '',
        ...PLACEHOLDERS.summary,
        '',
      ])
      placeholders.push('Plain Language Summary')
    }
  }

  // Back matter in AGU's order: Open Research, conflict of interest,
  // acknowledgments, then the bibliography.
  code = codeView(text)
  const ackHeading = findHeading(code, ACKNOWLEDGMENTS_TITLE)
  const ackEnvironment = findEnvironment(code, 'acknowledge?ments?')
  if (ackHeading) {
    text =
      text.slice(0, ackHeading.start) +
      '\\acknowledgments' +
      text.slice(ackHeading.end)
  } else if (ackEnvironment) {
    const body = text
      .slice(ackEnvironment.start, ackEnvironment.end)
      .replace(/^\\begin\{[^}]*\}/, '\\acknowledgments\n')
      .replace(/\\end\{[^}]*\}$/, '')
    text =
      text.slice(0, ackEnvironment.start) +
      body +
      text.slice(ackEnvironment.end)
  }
  code = codeView(text)
  const back = []
  if (!findHeading(code, OPEN_RESEARCH_TITLE)) {
    back.push(...PLACEHOLDERS.openResearch, '')
    placeholders.push('Open Research Section')
  }
  if (!findHeading(code, CONFLICT_TITLE)) {
    back.push(...PLACEHOLDERS.conflicts, '')
    placeholders.push('conflict of interest disclosure')
  }
  const acknowledgments = code.search(/\\acknowledgments(?![A-Za-z@])/)
  if (acknowledgments === -1) {
    back.push(...PLACEHOLDERS.acknowledgments, '')
    placeholders.push('acknowledgments')
  }
  const references = code
    .slice(beginDocument(code))
    .search(
      /\\bibliography(?![A-Za-z@])|\\begin\{thebibliography\}|\\end\{document\}/
    )
  if (!back.length) {
    // nothing missing
  } else if (acknowledgments !== -1) {
    text = insertBlockBefore(text, acknowledgments, back)
  } else if (references !== -1) {
    text = insertBlockBefore(text, beginDocument(code) + references, back)
  } else {
    text = text.replace(/\n*$/, '\n\n' + back.join('\n'))
  }

  if (placeholders.length) {
    changes.push(`Added placeholders to fill in: ${placeholders.join(', ')}`)
  }
  code = codeView(text)
  if (/\\(?:input|include)\s*\{/.test(code)) {
    warnings.push(
      'AGU asks for a single .tex file; merge the \\input/\\include files before submitting.'
    )
  }
  if (['subfigure', 'subfig', 'subcaption'].some(name => have.has(name))) {
    warnings.push(
      'AGU does not accept subfigures; combine multi-part figures into one file.'
    )
  }
  if (sourceClass !== 'article') {
    warnings.push(
      `Converted from the ${sourceClass} class: check the title block and any ${sourceClass}-specific commands.`
    )
  }

  text = swapClass(text, {
    line: '\\documentclass[draft]{agujournal2019}',
    version: 'AGU',
    from: 'article',
  })
  if (findKept(text, 'article', 'date')) {
    changes.push('\\date commented out: agujournal2019 prints no date')
  }
  if (restored.length) {
    changes.push(
      `Restored ${restored.map(name => `\\${name}`).join(', ')} from the AGU version`
    )
  }
  return { text, changes, warnings }
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
// \thanks{Corresponding author: [Name, ]email}; aguToArticle writes the name
// and \texttt{email}.
const CORRESPONDING_THANKS =
  /^\s*Corresponding author:\s*(?:([^]*?),\s*)?(?:\\texttt\s*\{)?\s*([\w.+-]+@[\w-]+(?:\.[\w-]+)+)\s*\}?\s*$/
const SIZE = String.raw`(?:\\(?:small|footnotesize|scriptsize|normalsize|it|em|rm|sffamily|itshape)(?![A-Za-z@])\s*)*`
const MARK = String.raw`\\textsuperscript\s*\{([^}]*)\}|\$\s*\^\s*\{([^}]*)\}\s*\$|\$\s*\^\s*([^\s\${}])\s*\$`
// "\textsuperscript{1}Place", "$^{1}$Place" or "$^1$Place", after size commands
const NUMBERED_LINE = new RegExp(`^${SIZE}(?:${MARK})\\s*([^]*)$`)
const MARKS = new RegExp(MARK, 'g')

/** The address of a line that holds only an email: a label, the address, \texttt/\url/\href. */
function emailOnly(/** @type {string} */ line) {
  const email = EMAIL.exec(line)?.[0]
  const rest =
    email &&
    line
      .split(email)
      .join('')
      .replace(
        /\\(?:texttt|url|href|small|footnotesize|scriptsize|normalsize|it|tt|rm)(?![A-Za-z@])|mailto:|e-?mail|correspondence|corresponding author|contact|[\s{}:;,.()]/gi,
        ''
      )
  return email && !rest ? email : null
}

/**
 * Article author commands -> AGU's \authors list, numbered affiliations and
 * corresponding authors. Reads plain \author{A \and B}, "Name\\Dept\\Univ"
 * lines, "Name$^{1}$ ... \\ $^{1}$Univ" superscripts, authblk's \author[1]{..}
 * + \affil[1]{..}, and the \author block that aguToArticle writes.
 * Corresponding authors are those named in a "Corresponding author" \thanks,
 * else the first author with an email line; other emails stay with their
 * author as \thanks notes.
 * @param {{optional: string[], args: string[]}[]} authors
 * @param {{optional: string[], args: string[]}[]} affils
 */
function mapAuthors(authors, affils) {
  /** @type {[string, string][]} */
  const affiliations = []
  /** @type {{name: string, email: string}[]} */
  const correspondings = []
  const names = []
  if (affils.length || authors.some(a => a.optional.length)) {
    const marks = authors.map(
      a => a.optional[0]?.split(',').map(mark => mark.trim()) ?? []
    )
    affils.forEach((a, i) => {
      const id = a.optional[0]?.trim() || String(i + 1)
      // \affil[*]{Corresponding author: email} names the authors marked *
      const email = emailOnly(clean(a.args[0]))
      if (!email) {
        affiliations.push([id, clean(a.args[0])])
        return
      }
      authors.forEach((author, k) => {
        if (!marks[k].includes(id)) return
        correspondings.push({ name: plainName(clean(author.args[0])), email })
        marks[k] = marks[k].filter(mark => mark !== id)
      })
    })
    authors.forEach((a, k) => {
      names.push(
        clean(a.args[0]) +
          (marks[k].length ? `\\affil{${marks[k].join(',')}}` : '')
      )
    })
    return { names: joinNames(names), affiliations, correspondings }
  }
  const people = authors
    .flatMap(a => splitTopLevel(a.args[0], 'and'))
    .map(part => {
      // one part may list several authors ("A, B, and C"), each with a note
      /** @type {{name: string, email: string}[]} */
      const found = []
      for (const t of findCommands(part, 'thanks').reverse()) {
        const m = CORRESPONDING_THANKS.exec(t.args[0])
        if (!m) continue
        const before = splitTopLevel(part.slice(0, t.start), 'newline').at(-1)
        const author = before?.split(/,\s*(?:and\s+)?|\s+and\s+/).at(-1)
        found.unshift({
          name: m[1] ? clean(m[1]) : plainName(author ?? ''),
          email: m[2],
        })
        part = part.slice(0, t.start) + part.slice(t.end)
      }
      const [name = '', ...lines] = splitTopLevel(part, 'newline')
      return { name, lines, found }
    })
  let emailMakesCorresponding = !people.some(p => p.found.length)
  const numbers = new Map()
  for (const person of people) {
    let name = person.name
    const own = []
    const notes = []
    const numbered = person.lines.flatMap(line => {
      const n = NUMBERED_LINE.exec(line)
      return n ? [[(n[1] ?? n[2] ?? n[3]).trim(), clean(n[4])]] : []
    })
    if (numbered.length) {
      for (const [id, place] of numbered) {
        if (!affiliations.some(a => a[0] === id && a[1] === place)) {
          affiliations.push([id, place])
        }
      }
      name = name.replace(
        MARKS,
        (_, a, b, c) => `\\affil{${(a ?? b ?? c).trim()}}`
      )
    }
    for (const line of person.lines) {
      const email = emailOnly(line)
      if (NUMBERED_LINE.test(line)) {
        // an affiliation, above
      } else if (email && emailMakesCorresponding) {
        correspondings.push({ name: ownerOf(email, name), email })
        emailMakesCorresponding = false
      } else if (email) {
        notes.push(`\\thanks{\\texttt{${email}}}`)
      } else {
        own.push(line)
      }
    }
    correspondings.push(...person.found)
    let mark = ''
    if (own.length) {
      const place = own.join(', ')
      if (!numbers.has(place)) {
        numbers.set(place, String(numbers.size + 1))
        affiliations.push([numbers.get(place), place])
      }
      mark = `\\affil{${numbers.get(place)}}`
    }
    names.push(name + mark + notes.join(''))
  }
  return { names: joinNames(names), affiliations, correspondings }
}

/**
 * Inserts `note` after `name` and the \affil/\thanks marks that follow it in an
 * author list, or at the end when the name is not in it.
 */
function attachToName(
  /** @type {string} */ names,
  /** @type {string} */ name,
  /** @type {string} */ note
) {
  const at = name ? names.indexOf(name) : -1
  if (at === -1) return names + note
  let i = at + name.length
  for (let m; (m = /^\s*\\(?:affil|thanks)\s*\{/.exec(names.slice(i))); ) {
    const end = matchBrace(names, i + m[0].length - 1)
    if (end === -1) break
    i = end
  }
  return names.slice(0, i) + note + names.slice(i)
}

/** AGU's style: "A", "A and B", "A, B, and C"; an already joined list is kept. */
function joinNames(/** @type {string[]} */ names) {
  if (names.length < 3) return names.join(' and ')
  return names.slice(0, -1).join(', ') + ', and ' + names.at(-1)
}

const splitNames = (/** @type {string} */ names) =>
  splitTopLevel(names.replace(/,?\s+and\s+/g, ', '), 'and')
    .flatMap(n => n.split(/,(?![^{]*\})/))
    .map(n => n.trim())
    .filter(Boolean)

/**
 * Which author of a name line ("A. Smith, B. Jones and C. Brown") an email
 * belongs to: the one with a name part in the address, else the first.
 */
function ownerOf(/** @type {string} */ email, /** @type {string} */ names) {
  const fold = (/** @type {string} */ s) =>
    s
      .normalize('NFD')
      .replace(/[^A-Za-z]/g, '')
      .toLowerCase()
  const local = fold(email.split('@')[0])
  const authors = splitNames(plainName(names))
  return (
    authors.find(author =>
      author.split(/[\s.~-]+/).some(part => {
        const word = fold(part)
        return word.length > 2 && local.includes(word)
      })
    ) ??
    authors[0] ??
    ''
  )
}

/** A name without its \affil marks and \thanks notes. */
function plainName(/** @type {string} */ name) {
  for (const c of findCommands(name, 'affil|thanks').reverse()) {
    name = name.slice(0, c.start) + name.slice(c.end)
  }
  return clean(name)
}

/** natbib/biblatex citation commands -> apacite, notes [pre][post] -> <pre>[post]. */
function convertCitations(/** @type {string} */ text) {
  const code = codeView(text)
  const names = Object.keys(CITATIONS).sort((a, b) => b.length - a.length)
  const re = new RegExp(`\\\\(${names.join('|')})(?![A-Za-z@])\\*?`, 'g')
  const from = beginDocument(code)
  const edits = []
  for (const m of code.matchAll(re)) {
    if (m.index < from) continue
    const [c] = findCommands(code, m[1], { optionals: 2, from: m.index })
    if (!c || c.start !== m.index) continue
    // original text, so nothing inside a citation is lost
    const [keys, ...reversedNotes] = c.spans
      .map(([s, e]) => text.slice(s, e))
      .reverse()
    const notes = reversedNotes.reverse()
    const command = CITATIONS[/** @type {keyof typeof CITATIONS} */ (m[1])]
    const replacement =
      notes.length === 2
        ? `\\${command}<${notes[0]}>${notes[1] ? `[${notes[1]}]` : ''}{${keys}}`
        : notes.length === 1
          ? `\\${command}[${notes[0]}]{${keys}}`
          : `\\${command}{${keys}}`
    edits.push({ start: c.start, end: c.end, replacement })
  }
  for (const e of edits.reverse()) {
    text = text.slice(0, e.start) + e.replacement + text.slice(e.end)
  }
  return { text, count: edits.length }
}

// ---------------------------------------------------------------------------
// AGU -> standard article

function aguToArticle(/** @type {string} */ text) {
  const changes = ['Document class: agujournal2019 → article']
  const warnings = []
  // What the switch to AGU added and nobody filled in goes again.
  const before = text
  for (const lines of [...Object.values(PLACEHOLDERS), AGU_FIX]) {
    text = removeLines(text, lines)
  }
  if (text !== before) {
    changes.push('Removed the unfilled AGU placeholders and the AGU table fix')
  }
  let code = codeView(text)
  const title = findCommands(code, 'title')[0]
  const authors = findCommands(code, 'authors')[0]
  const affiliations = findCommands(code, 'affiliation', { args: 2 })
  const correspondings = findCommands(code, 'correspondingauthor', {
    args: 2,
  })
  const keypoints = findEnvironment(code, 'keypoints')
  const notesOf = (
    /** @type {({start: number, end: number}|null|undefined)[]} */ pieces
  ) => pieces.flatMap(p => (p ? commentLines(text, p.start, p.end) : []))
  const titleNotes = notesOf([title])
  const authorNotes = notesOf([authors, ...affiliations, ...correspondings])
  const keyNotes = notesOf([keypoints])
  const pieces = [title, authors, ...affiliations, ...correspondings, keypoints]
    .filter(p => p != null)
    .sort((a, b) => b.start - a.start)
  if (pieces.length) {
    for (const p of pieces.slice(0, -1)) text = cut(text, p.start, p.end)
    const first = /** @type {{start: number, end: number}} */ (pieces.at(-1))
    text = text.slice(0, first.start) + TITLE_BLOCK + text.slice(first.end)
  } else {
    text = insertLinesAfter(text, beginDocument(code), [TITLE_BLOCK])
  }

  // AGU's own lines are kept for the switch back (line numbers are AGU's
  // requirement, not an article's). One at a time: commenting out adds a
  // line, which moves later positions.
  const kept = new Set()
  for (const name of ['journalname', 'draftfalse', 'linenumbers']) {
    const shape = name === 'journalname' ? {} : { args: 0, optionals: 0 }
    for (let c; (c = findCommands(codeView(text), name, shape)[0]); ) {
      text = disable(text, c.start, c.end, keptNote('AGU'))
      kept.add(`\\${name}`)
    }
  }
  // the article's date and page layout, kept by the switch to AGU
  const dated = restoreKept(text, 'article', 'date')
  if (dated) text = dated
  let relaid = 0
  for (let back; (back = restoreKept(text, 'article', 'usepackage')); relaid++)
    text = back

  // What agujournal2019 loaded for the document, now loaded explicitly.
  code = codeView(text)
  const have = loadedPackages(code)
  const additions = ['graphicx', 'xcolor', 'apacite']
  if (/\\begin\{sideways(?:figure|table)\}/.test(code))
    additions.push('rotating')
  // a natbib loaded on top of apacite already handles the citations
  const added = additions.filter(
    name => !have.has(name) && !(name === 'apacite' && have.has('natbib'))
  )
  // apacite after hyperref: a hyperref loaded later breaks its \cite (see AGU_FIX)
  const hyperref = findCommands(code, 'usepackage')
    .filter(use => /(?:^|,)\s*hyperref\s*(?:,|$)/.test(use.args[0]))
    .at(-1)
  if (hyperref && added.includes('apacite')) {
    text = insertLinesAfter(text, hyperref.end - 1, ['\\usepackage{apacite}'])
  }
  const lines = added
    .filter(name => !(hyperref && name === 'apacite'))
    .map(name => `\\usepackage{${name}}`)
  // unfilled placeholders ("=list all authors here=") are left out
  const names =
    authors && !unfilled(authors.args[0]) ? clean(authors.args[0]) : ''
  if (/\\affil(?![A-Za-z@])/.test(names)) {
    lines.push('\\providecommand{\\affil}[1]{\\textsuperscript{#1}}')
  }
  text = insertLinesAfter(
    text,
    findCommands(code, 'documentclass')[0].start,
    lines
  )

  code = codeView(text)
  for (const a of findCommands(code, 'acknowledge?ments', {
    args: 0,
    optionals: 0,
  }).reverse()) {
    text =
      text.slice(0, a.start) + '\\section*{Acknowledgments}' + text.slice(a.end)
  }
  code = codeView(text)
  const bibliography = findCommands(code, 'bibliography')[0]
  if (bibliography && !findCommands(code, 'bibliographystyle').length) {
    text = insertLinesBefore(text, bibliography.start, [
      '\\bibliographystyle{apacite}',
    ])
  }

  let authorList = names
  for (const c of correspondings) {
    if (unfilled(c.args[0]) && unfilled(c.args[1])) continue
    const name = clean(c.args[0])
    authorList = attachToName(
      authorList,
      name,
      `\\thanks{Corresponding author: ${name}, \\texttt{${clean(c.args[1])}}}`
    )
  }
  const places = affiliations
    .filter(a => !unfilled(a.args[1]))
    .map(a => `\\textsuperscript{${clean(a.args[0])}}${clean(a.args[1])}`)
  const titleText =
    title && !unfilled(title.args[0]) ? clean(title.args[0]) : ''
  const points = (keypoints?.body ?? '')
    .split(/\\item(?![A-Za-z@])/)
    .slice(1)
    .map(clean)
    .filter(point => !unfilled(point))
  // a title block only when something in it was filled in
  const block =
    titleText || authorList || places.length
      ? [
          `\\title{${titleText}}`,
          ...titleNotes,
          `\\author{${[authorList, ...places].join('\\\\\n')}}`,
          ...authorNotes,
          '\\maketitle',
        ]
      : [...titleNotes, ...authorNotes]
  if (points.length) {
    block.push(
      '',
      '\\section*{Key Points}',
      '\\begin{itemize}',
      ...points.map(p => `\\item ${p}`),
      '\\end{itemize}'
    )
  }
  block.push(...keyNotes)
  const marker = text.indexOf(TITLE_BLOCK)
  text = block.length
    ? text.replace(TITLE_BLOCK, block.join('\n'))
    : cut(text, marker, marker + TITLE_BLOCK.length)
  text = swapClass(text, {
    line: '\\documentclass{article}',
    version: 'article',
    from: 'AGU',
  })
  changes[0] = `Document class: agujournal2019 → ${detectTemplate(text).documentClass}`
  changes.push(
    `Title block rewritten as \\title, \\author and \\maketitle${points.length ? '; key points kept as a section' : ''}`
  )
  if (kept.size) {
    changes.push(
      `${[...kept].join(', ')} commented out, kept for the AGU version`
    )
  }
  if (dated) changes.push('Restored \\date from the article version')
  if (relaid)
    changes.push('Restored \\usepackage{geometry} from the article version')
  if (added.length) {
    changes.push(`Loaded what agujournal2019 provided: ${added.join(', ')}`)
  }

  code = codeView(text)
  const aguOnly = ['glossary', 'acronyms', 'notation'].filter(env =>
    new RegExp(`\\\\begin\\{${env}\\}`).test(code)
  )
  if (/\\supportinginfo(?![A-Za-z@])/.test(code))
    aguOnly.push('\\supportinginfo')
  if (aguOnly.length) {
    warnings.push(
      `These AGU-only parts do not exist in the article class: ${aguOnly.join(', ')}.`
    )
  }
  return { text, changes, warnings }
}
