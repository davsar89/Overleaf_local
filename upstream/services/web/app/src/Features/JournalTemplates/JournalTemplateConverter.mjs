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
 *
 * A document already in an AGU class (agujournal2019, the older agujournal or
 * AGUTeX) is corrected instead: it gets only what it lacks or does differently
 * from AGU's template, so one that follows the template comes out unchanged.
 */

/** Journals listed in AGU's template, plus AGU Advances and JGR: Machine
 * Learning and Computation from its guidelines. */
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
  'JGR: Machine Learning and Computation',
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

const COPERNICUS_FILES = [
  'copernicus.cls',
  'copernicus.cfg',
  'copernicus.bst',
  'pdfscreen.sty',
  'pdfscreencop.sty',
]
export const TEMPLATES = {
  // the standard article class, laid out as arXiv and ESSOAr take a preprint (preprintLayout)
  article: { name: 'Preprint (arXiv, ESSOAr)', files: [] },
  gmd: {
    name: 'Geoscientific Model Development (GMD)',
    directory: 'copernicus',
    files: COPERNICUS_FILES,
  },
  acp: {
    name: 'Atmospheric Chemistry and Physics (ACP)',
    directory: 'copernicus',
    files: COPERNICUS_FILES,
  },
  agu: {
    name: 'AGU journal',
    // in web/app/templates/journal-templates/agu
    files: ['agujournal2019.cls', 'trackchanges.sty'],
  },
}

export class TemplateError extends Error {}

// AGU's classes: the current one, agujournal (2016-2018, the same commands) and
// AGUTeX (before 2016, see fromAgutex).
const AGU_CLASSES = ['agujournal2019', 'agujournal', 'agutex']

// The journals whose authors must write a Plain Language Summary: those named
// on AGU's submission checklist or its text and graphics requirements page
// (the template's comment lists an older seven).
const PLS_REQUIRED = [
  'AGU Advances',
  'Geochemistry, Geophysics, Geosystems',
  'GeoHealth',
  'Geophysical Research Letters',
  'JGR: Atmospheres',
  'JGR: Biogeosciences',
  'JGR: Earth Surface',
  'JGR: Machine Learning and Computation',
  'JGR: Oceans',
  'JGR: Planets',
  'JGR: Solid Earth',
  'Journal of Advances in Modeling Earth Systems (JAMES)',
  'Reviews of Geophysics',
  'Space Weather',
]

const foldJournal = (/** @type {string} */ name) =>
  ` ${name} `
    .replace(/\\&|&/g, ' and ')
    .replace(/\\[A-Za-z@]+/g, ' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ'‘’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/ journal of geophysical research /g, ' jgr ')
    .replace(/ the /g, ' ')
    .trim()

// ponytail: the common abbreviations and former names; an unknown name gives
// null and the dialog asks for the journal. Add forms here as they turn up.
const JOURNAL_ALIASES = {
  grl: 'Geophysical Research Letters',
  'geophys res lett': 'Geophysical Research Letters',
  james: 'Journal of Advances in Modeling Earth Systems (JAMES)',
  'journal of advances in modeling earth systems':
    'Journal of Advances in Modeling Earth Systems (JAMES)',
  g3: 'Geochemistry, Geophysics, Geosystems',
  'g cubed': 'Geochemistry, Geophysics, Geosystems',
  gcubed: 'Geochemistry, Geophysics, Geosystems',
  gbc: 'Global Biogeochemical Cycles',
  wrr: 'Water Resources Research',
  rog: 'Reviews of Geophysics',
  'rev geophys': 'Reviews of Geophysics',
  ess: 'Earth and Space Science',
  paleoceanography: 'Paleoceanography and Paleoclimatology',
  'jgr a': 'JGR: Space Physics',
  'jgr b': 'JGR: Solid Earth',
  'jgr c': 'JGR: Oceans',
  'jgr d': 'JGR: Atmospheres',
  'jgr e': 'JGR: Planets',
  'jgr f': 'JGR: Earth Surface',
  'jgr g': 'JGR: Biogeosciences',
  'jgr space': 'JGR: Space Physics',
  jgra: 'JGR: Space Physics',
  jgrb: 'JGR: Solid Earth',
  jgrc: 'JGR: Oceans',
  jgrd: 'JGR: Atmospheres',
  jgre: 'JGR: Planets',
  jgrf: 'JGR: Earth Surface',
  jgrg: 'JGR: Biogeosciences',
}
const JOURNALS_BY_FOLD = new Map([
  ...AGU_JOURNALS.map(
    name => /** @type {[string, string]} */ ([foldJournal(name), name])
  ),
  ...Object.entries(JOURNAL_ALIASES).map(
    ([alias, name]) => /** @type {[string, string]} */ ([alias, name])
  ),
])

/**
 * The AGU journal a \journalname means ("GRL", "Journal of Geophysical
 * Research: Oceans", "Earth’s Future"...), or null.
 * @param {string} name
 */
export function matchJournal(name) {
  return JOURNALS_BY_FOLD.get(foldJournal(name)) ?? null
}

/**
 * Where a switch to `template` writes: next to the document, named for the
 * template, so main.tex -> main_agu.tex -> main_arxiv.tex (the preprint).
 * @param {string} path
 * @param {'agu'|'article'|'gmd'|'acp'} template
 */
export function templateFileName(path, template) {
  const m = /^(.*?)(?:_(?:agu|article|arxiv|gmd|acp))?(\.[^./]*)?$/i.exec(path)
  const suffix = template === 'article' ? 'arxiv' : template
  return `${m?.[1] ?? path}_${suffix}${m?.[2] ?? ''}`
}

/**
 * `journal` is the AGU journal \journalname names (null when it names none
 * AGU publishes, such as the template's "Enter journal name here"), or for an
 * article the one kept from its AGU version; `journalText` is as written.
 * @param {string} text
 * @returns {{template: 'agu'|'article'|'gmd'|'acp'|null, documentClass: string|null, journal: string|null, journalText: string|null}}
 */
export function detectTemplate(text) {
  const code = codeView(text)
  const documentClass = findCommands(code, 'documentclass')[0]
  if (!documentClass) {
    return {
      template: null,
      documentClass: null,
      journal: null,
      journalText: null,
    }
  }
  const name = documentClass.args[0].trim()
  if (name === 'copernicus') {
    const options = (documentClass.optional[0] ?? '')
      .split(',')
      .map(s => s.trim())
    const template = options.includes('gmd')
      ? 'gmd'
      : options.includes('acp')
        ? 'acp'
        : null
    return {
      template,
      documentClass: name,
      journal: template ? TEMPLATES[template].name : null,
      journalText: template,
    }
  }
  const agu = AGU_CLASSES.includes(name)
  // LaTeX uses the last \journalname
  const journal = agu
    ? findCommands(code, 'journalname').at(-1)?.args[0]
    : findCommands(
        findKept(text, 'AGU', 'journalname')?.command ?? '',
        'journalname'
      )[0]?.args[0]
  return {
    template: agu ? 'agu' : 'article',
    documentClass: name,
    journal: journal == null ? null : matchJournal(clean(journal)),
    journalText: journal == null ? null : clean(journal),
  }
}

/**
 * @param {string} text
 * @param {{template: 'agu'|'article'|'gmd'|'acp', journal?: string}} target
 * @returns {{text: string, changes: string[], warnings: string[]}}
 */
export function convertDocument(text, { template, journal }) {
  const result = convert(text, { template, journal })
  if (template === 'article') {
    const layout = preprintLayout(result.text)
    result.text = layout.text
    result.changes.push(...layout.changes)
  }
  if (template === 'agu')
    result.warnings = result.warnings.filter(
      w => !w.includes('plainnat is used')
    )
  if (
    template === 'agu' &&
    /\\(?:Cite[a-z]*|citealt|cite(?:t|p|alt|alp)\*)(?![A-Za-z@])/.test(
      codeView(text)
    )
  )
    result.warnings.push(
      'AGU citation commands cannot preserve every natbib capitalization, punctuation or full-author-list variant; review the converted citations.'
    )
  result.warnings = [
    ...new Set([
      ...result.warnings,
      ...documentWarnings(result.text, template),
    ]),
  ].map(w =>
    w.replace(
      /the article (?:class|version|author notes)/g,
      template === 'article'
        ? 'the article version'
        : `the ${TEMPLATES[template].name} version`
    )
  )
  return result
}

/**
 * The document with its compiled BibTeX bibliography written in, for a
 * submission that takes one .tex file: the .bbl replaces \bibliography, which
 * is commented out with \bibliographystyle, as AGU's LaTeX submission
 * guidelines describe.
 * @param {string} text
 * @param {string} bbl
 */
export function inlineBibliography(text, bbl) {
  text = text.replace(/\r\n?/g, '\n')
  const bibliographies = findCommands(codeView(text), 'bibliography')
  const bibliography = bibliographies[0]
  if (!bibliography)
    throw new TemplateError('The main document has no \\bibliography.')
  if (bibliographies.length !== 1)
    throw new TemplateError(
      'Inline export requires one \\bibliography command; combine its bibliography files first.'
    )
  if (!/\\begin\{thebibliography\}/.test(bbl))
    throw new TemplateError(
      'The last compile made no BibTeX bibliography (.bbl): compile the document first.'
    )
  const note = 'replaced by the compiled bibliography for submission'
  text = replaceSpan(
    text,
    bibliography,
    `${commented(text.slice(bibliography.start, bibliography.end), note)}\n${bbl.replace(/\r\n?/g, '\n').trim()}`
  )
  for (const style of findCommands(
    codeView(text),
    'bibliographystyle'
  ).reverse())
    text = disable(text, style.start, style.end, note)
  return text
}

/**
 * A preprint as arXiv and ESSOAr take it: arXiv runs pdfLaTeX when \pdfoutput=1 is in the first
 * lines, and an article without a page layout gets 2.5 cm margins (a journal switch comments
 * geometry out as kept for this version and brings it back). Only what is missing is added.
 * @param {string} text
 */
function preprintLayout(text) {
  const changes = []
  if (!/^\s*\\pdfoutput\s*=\s*1/m.test(text.split('\n', 5).join('\n'))) {
    text = `\\pdfoutput=1\n${text}`
    changes.push('Added \\pdfoutput=1 (arXiv compiles with pdfLaTeX)')
  }
  const code = codeView(text)
  if (!loadedPackages(code).has('geometry')) {
    const preamble = code.slice(0, beginDocument(code))
    const at =
      findCommands(preamble, 'usepackage|RequirePackage')[0]?.start ??
      beginDocument(code)
    text = insertLinesBefore(text, at, ['\\usepackage[margin=2.5cm]{geometry}'])
    changes.push('Added \\usepackage[margin=2.5cm]{geometry}')
  }
  return { text, changes }
}

function convert(text, { template, journal }) {
  // Overleaf stores lines without \r, but the line patterns here would miss
  // the ends of CRLF lines from anywhere else
  text = text.replace(/\r\n?/g, '\n')
  const current = detectTemplate(text)
  if (!current.documentClass) {
    throw new TemplateError('The main document has no \\documentclass.')
  }
  if (!/\\begin\{document\}/.test(codeView(text))) {
    throw new TemplateError('The main document has no \\begin{document}.')
  }
  if (!Object.hasOwn(TEMPLATES, template))
    throw new TemplateError('Unknown journal template.')
  if (template === 'gmd' || template === 'acp') {
    if (current.template === 'agu') {
      const article = aguToArticle(text, current, true)
      const result = toCopernicus(article.text, template)
      return {
        text: result.text,
        changes: [...article.changes, ...result.changes],
        warnings: [...article.warnings, ...result.warnings],
      }
    }
    return toCopernicus(text, template)
  }
  if (current.documentClass === 'copernicus') {
    const article = copernicusToArticle(text, template === 'agu')
    if (template === 'article') return article
    const result = convertDocument(article.text, { template, journal })
    result.text = placeJournalSections(result.text, true)
    // The visible fallback is removed only when its saved correspondence can return.
    if (
      codeView(result.text).includes(CORRESPONDENCE_NOTE) &&
      findKept(result.text, 'AGU', 'correspondingauthor')
    ) {
      for (const c of findCommands(codeView(result.text), 'thanks').reverse())
        if (c.args[0].startsWith(CORRESPONDENCE_NOTE))
          result.text = replaceSpan(result.text, c, '')
      for (
        let saved;
        (saved = findKept(result.text, 'AGU', 'correspondingauthor'));
      ) {
        result.text = cut(result.text, saved.start, saved.end)
        const code = codeView(result.text)
        const placeholder = findCommands(code, 'correspondingauthor', {
          args: 2,
        }).find(c => c.args[0] === '=name=')
        if (placeholder)
          result.text = cut(result.text, placeholder.start, placeholder.end)
        if (!codeView(result.text).includes(saved.command)) {
          const at =
            findEnvironment(codeView(result.text), 'keypoints')?.start ??
            findEnvironment(codeView(result.text), 'abstract').start
          result.text = insertLinesBefore(result.text, at, [saved.command])
        }
      }
    }
    return {
      text: result.text,
      changes: [...article.changes, ...result.changes],
      warnings: [...article.warnings, ...result.warnings],
    }
  }
  if (template === 'agu') {
    if (!journal) throw new TemplateError('Choose an AGU journal.')
    return toAgu(text, journal, current)
  }
  if (current.template === 'agu') return aguToArticle(text, current)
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
function matchBracket(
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
 * @returns {{start: number, end: number, optional: string[], parenthetical: string[], args: string[], spans: [number, number][]}[]}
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
  if (text.includes(commented.trimEnd())) return cut(text, start, end)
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
const commented = (
  /** @type {string} */ command,
  /** @type {string} */ note,
  existing = ''
) => {
  const block =
    command
      .split('\n')
      .map(line => `% ${line}`)
      .join('\n') + ` % ${note}`
  return existing.includes(block) ? '' : block
}

const keptNote = (
  /** @type {'article'|'AGU'|'Copernicus'|'Copernicus article'} */ version
) => `kept for the ${version} version`

/**
 * The single-line \name that a switch away from `version` commented out, with
 * the span of its comment line.
 * @param {string} text
 * @param {'article'|'AGU'|'Copernicus'|'Copernicus article'} version
 * @param {string} name
 */
function findKept(text, version, name) {
  const m = new RegExp(
    `^% (\\\\(?:${name})(?![A-Za-z@])[^\\n]*) % (?:[^%\\n]*; )?${keptNote(version)}$`,
    'm'
  ).exec(text)
  return m && { command: m[1], start: m.index, end: m.index + m[0].length }
}

/** Uncomments the \name kept for `version`; null when there is none. */
function restoreKept(
  /** @type {string} */ text,
  /** @type {'article'|'AGU'|'Copernicus'|'Copernicus article'} */ version,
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
 * @param {{line: string, version: 'article'|'AGU'|'Copernicus'|'Copernicus article', from: 'article'|'AGU'|'Copernicus'|'Copernicus article'}} target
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
const DATA_AVAILABILITY_TITLE =
  /^(?:code and data|data and code|data|code) availability(?: statement)?$/i
// AGU's own heading or one a switch renames to it, not a body heading such as
// "Model availability"
const OPEN_RESEARCH_HEADING =
  /^(?:open research(?: section)?|(?:code and data|data and code|data|code) availability(?: statement)?)$/i
const CONFLICT_TITLE =
  /^(?:conflicts? of interest|competing interests?)(?: (?:disclosure|statement|declaration))?$/i
const KEY_POINTS_TITLE = /^key points$/i
const ACKNOWLEDGMENTS_TITLE = /^acknowledge?ments?$/i
const CONCLUSIONS_TITLE = /^(?:(?:summary|discussion) and )?conclusions?\b/i
// The statements each journal asks for when there is no conflict of interest.
const NO_CONFLICT = {
  agu: 'The authors declare there are no conflicts of interest for this manuscript.',
  copernicus: 'The authors declare that they have no conflict of interest.',
}
// Change only a complete declaration, never a quotation, comment or example.
function conflictWording(text, from, to) {
  const code = codeView(text)
  const command = findCommands(code, 'competinginterests')[0]
  const heading = command ? null : findHeading(code, CONFLICT_TITLE)
  const start = command?.spans[0][0] ?? heading?.end
  const end = command?.spans[0][1] ?? (heading && sectionEnd(code, heading.end))
  if (start == null || end == null) return text
  const statement = text.slice(start, end)
  return statement.trim() === from
    ? text.slice(0, start) + statement.replace(from, to) + text.slice(end)
    : text
}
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
// Any document -> AGU. An AGU document gets only what it lacks or does
// differently from AGU's template, so one that follows it comes out unchanged.

const NO_ARGS = { args: 0, optionals: 0 }

const CONFLICTS = {
  natbib: 'agujournal2019 loads apacite for citations',
  cite: 'agujournal2019 loads apacite for citations',
  biblatex: 'agujournal2019 uses BibTeX with apacite',
  authblk: 'agujournal2019 defines its own \\affil',
  geometry: `agujournal2019 sets the page layout; ${keptNote('article')}`,
  // loading it again with options is an "Option clash" error
  apacite: 'agujournal2019 loads apacite itself',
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

const KEY_POINTS_PLACEHOLDER = [
  '\\begin{keypoints}',
  '\\item =enter key point 1 here=',
  '\\item =enter key point 2 here=',
  '\\item =enter key point 3 here=',
  '\\end{keypoints}',
]

/**
 * AGUTeX's affiliation commands become agujournal2019's, and the ones it has
 * no equivalent for are commented out.
 * @param {string} text
 */
function fromAgutex(text) {
  for (const c of findCommands(codeView(text), 'altaffilmark').reverse()) {
    const mark = text.slice(...c.spans[c.spans.length - 1])
    text = text.slice(0, c.start) + `\\affil{${mark}}` + text.slice(c.end)
  }
  const texts = findCommands(codeView(text), 'altaffiltext', { args: 2 })
  for (const c of texts.reverse()) {
    const [id, place] = c.spans.slice(-2).map(([s, e]) => text.slice(s, e))
    text =
      text.slice(0, c.start) +
      `\\affiliation{${id}}{${place}}` +
      text.slice(c.end)
  }
  for (const name of [
    'authoraddr',
    'authorrunninghead',
    'titlerunninghead',
    'begin\\{article\\}',
    'end\\{article\\}',
  ]) {
    const shape = name.includes('{') ? NO_ARGS : {}
    for (let c; (c = findCommands(codeView(text), name, shape)[0]); ) {
      text = disable(text, c.start, c.end, 'AGUTeX only, not in agujournal2019')
    }
  }
  return text
}

/**
 * Key points written as a section ("Key Points" and a list), as the AGU ->
 * article direction writes them: their items and comments, and the text
 * without them.
 * @param {string} text
 */
function takeKeyPointsSection(text) {
  const code = codeView(text)
  const heading = findHeading(code, KEY_POINTS_TITLE)
  const list = heading && findEnvironment(code, 'itemize', heading.end)
  if (!heading || !list || code.slice(heading.end, list.start).trim()) {
    return null
  }
  return {
    points: list.body
      .split(/\\item(?![A-Za-z@])/)
      .slice(1)
      .map(clean),
    notes: commentLines(text, heading.start, list.end),
    text: cut(text, heading.start, list.end),
  }
}

/**
 * An article's title block -> AGU's, where \maketitle was (else at the top of
 * the body) and always before the abstract, which some classes put first.
 * @param {string} text
 * @param {Set<string>} packages
 */
function articleTitleToAgu(text, packages) {
  const placeholders = []
  let code = codeView(text)
  const body = beginDocument(code)
  const maketitle = findCommands(code, 'maketitle', {
    ...NO_ARGS,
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
      // on one line, so all of it stays commented out
      t.optional.length
        ? [`% short title: ${clean(t.optional[0]).replace(/\s+/g, ' ')}`]
        : []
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
  // agujournal2019 prints no date; \date is kept for the switch back, even an
  // empty one, which hides the date. One at a time: commenting out adds a
  // line, which moves later positions.
  for (let date; (date = findCommands(codeView(text), 'date')[0]); ) {
    text = disable(text, date.start, date.end, keptNote('article'))
  }

  const keyPoints = takeKeyPointsSection(text)
  if (keyPoints) text = keyPoints.text
  else placeholders.push('key points')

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
    ...(keyPoints
      ? [
          '\\begin{keypoints}',
          ...keyPoints.points.map(point => `\\item ${point}`),
          '\\end{keypoints}',
          ...keyPoints.notes,
        ]
      : KEY_POINTS_PLACEHOLDER),
  ]
  if (!title.length) placeholders.push('title')
  if (!names) placeholders.push('authors')
  if (!affiliations.length) placeholders.push('affiliations')
  if (!correspondings.length) placeholders.push('corresponding author')
  if (!findEnvironment(codeView(text), 'abstract')) {
    block.push('', ...PLACEHOLDERS.abstract)
    placeholders.push('abstract')
  }
  // a function, so a "$'" in the title is not a replacement pattern
  text = text.replace(TITLE_BLOCK, () => block.join('\n'))
  return {
    text,
    placeholders,
    change: `Title block rewritten for AGU: ${names ? splitNames(names).length : 0} author(s), ${affiliations.length} affiliation(s)`,
  }
}

/**
 * The pieces an AGU title block lacks, as placeholders after the ones it has:
 * agujournal2019 typesets each piece where it stands. Its \maketitle does not
 * exist, so one is commented out.
 * @param {string} text
 */
function completeAguTitle(text) {
  const placeholders = []
  const changes = []
  for (let c; (c = findCommands(codeView(text), 'maketitle', NO_ARGS)[0]); ) {
    text = disable(
      text,
      c.start,
      c.end,
      'agujournal2019 has no \\maketitle; its title commands typeset themselves'
    )
    if (!changes.length)
      changes.push(
        'Commented out \\maketitle, which agujournal2019 does not have'
      )
  }
  /** A position on the line where the last title piece ends. */
  const lastPiece = () => {
    const code = codeView(text)
    return Math.max(
      ...[
        ...findCommands(code, 'title'),
        ...findCommands(code, 'authors'),
        ...findCommands(code, 'affiliation', { args: 2 }),
        ...findCommands(code, 'correspondingauthor', { args: 2 }),
        ...[findEnvironment(code, 'keypoints')].filter(e => e != null),
      ].map(c => c.end - 1)
    )
  }
  let code = codeView(text)
  const title = findCommands(code, 'title')[0]
  if (!title) {
    text = insertLinesBefore(text, findCommands(code, 'authors')[0].start, [
      '\\title{=enter title here=}',
      '',
    ])
    placeholders.push('title')
  } else if (
    title.start < beginDocument(code) &&
    findCommands(code, 'authors')[0].start > beginDocument(code)
  ) {
    // an article's \title only stores it; agujournal2019's prints it
    const line = text.slice(title.start, title.end)
    text = cut(text, title.start, title.end)
    const authors = findCommands(codeView(text), 'authors')[0]
    text = insertLinesBefore(text, authors.start, [line, ''])
    changes.push('Moved \\title into the body, before \\authors')
  }
  code = codeView(text)
  if (!findCommands(code, 'affiliation', { args: 2 }).length) {
    text = insertLinesAfter(text, lastPiece(), [
      '',
      '\\affiliation{1}{=Affiliation Address=}',
    ])
    placeholders.push('affiliations')
  }
  if (
    !findCommands(codeView(text), 'correspondingauthor', { args: 2 }).length
  ) {
    text = insertLinesAfter(text, lastPiece(), [
      '',
      '\\correspondingauthor{=name=}{=email address=}',
    ])
    placeholders.push('corresponding author')
  }
  if (!findEnvironment(codeView(text), 'keypoints')) {
    const keyPoints = takeKeyPointsSection(text)
    if (keyPoints) {
      text = insertLinesAfter(keyPoints.text, lastPiece(), [
        '',
        '\\begin{keypoints}',
        ...keyPoints.points.map(point => `\\item ${point}`),
        '\\end{keypoints}',
        ...keyPoints.notes,
      ])
      changes.push('Key Points section → keypoints environment')
    } else {
      text = insertLinesAfter(text, lastPiece(), [
        '',
        ...KEY_POINTS_PLACEHOLDER,
      ])
      placeholders.push('key points')
    }
  }
  if (!findEnvironment(codeView(text), 'abstract')) {
    text = insertLinesAfter(text, lastPiece(), ['', ...PLACEHOLDERS.abstract])
    placeholders.push('abstract')
  }
  return { text, placeholders, changes }
}

/**
 * @param {string} text
 * @param {string} journal
 * @param {ReturnType<typeof detectTemplate>} current
 */
function toAgu(text, journal, current) {
  const sourceClass = current.documentClass ?? ''
  const fromAgu = current.template === 'agu'
  const changes = fromAgu
    ? []
    : [`Document class: ${sourceClass} → agujournal2019 (journal: ${journal})`]
  const warnings = []
  const placeholders = []
  if (sourceClass === 'agutex') {
    const before = text
    text = fromAgutex(text)
    if (text !== before) {
      changes.push(
        'AGUTeX affiliations → \\affil and \\affiliation; AGUTeX-only commands commented out'
      )
    }
  }
  let code = codeView(text)
  const preamble = code.slice(0, beginDocument(code))
  const packages = loadedPackages(code)
  // natbib reads the "Author(Year)" labels of an inline thebibliography, so
  // there it stays, on top of apacite, with its citations
  const keepNatbib = /\\begin\{thebibliography\}/.test(code)
  const conflicts = (/** @type {string} */ name) =>
    name in CONFLICTS && !(keepNatbib && name === 'natbib')
  const listed = (/** @type {string} */ list, /** @type {string} */ name) =>
    list.split(',').some(item => item.trim() === name)
  // apacite's natbibapa option gives it natbib's citation commands
  const natbibapa = findCommands(preamble, 'usepackage').some(
    use =>
      listed(use.args[0], 'apacite') &&
      listed(use.optional[0] ?? '', 'natbibapa')
  )

  // An AGU title block (\authors and the rest) stays; an article's is rewritten.
  const title = findCommands(code, 'authors').length
    ? completeAguTitle(text)
    : articleTitleToAgu(text, packages)
  text = title.text
  placeholders.push(...title.placeholders)
  if ('change' in title) changes.push(title.change)
  else changes.push(...title.changes)

  // Conflicting packages, newest first so earlier positions stay valid.
  code = codeView(text)
  for (const use of findCommands(
    code.slice(0, beginDocument(code)),
    'usepackage|RequirePackage'
  ).reverse()) {
    const command = text.startsWith('\\R', use.start)
      ? '\\RequirePackage'
      : '\\usepackage'
    const names = use.args[0]
      .split(',')
      .map(name => name.trim())
      .filter(Boolean)
    const conflicting = names.filter(conflicts)
    if (!conflicting.length) continue
    // one line per reason, so that geometry alone comes back on the switch back
    const reasons = Map.groupBy(conflicting, name => CONFLICTS[name])
    const note = [...reasons.keys()].join('; ')
    const kept = names.filter(name => !conflicts(name))
    const options = use.optional.length ? `[${use.optional[0]}]` : ''
    if (!kept.length && reasons.size === 1) {
      text = disable(text, use.start, use.end, note)
    } else {
      const ls = lineStart(text, use.start)
      text = kept.length
        ? text.slice(0, use.start) +
          `${command}${options}{${kept.join(',')}}` +
          text.slice(use.end)
        : cut(text, use.start, use.end)
      text = insertLinesBefore(
        text,
        ls,
        [...reasons].map(
          ([reason, names]) =>
            `% ${command}${options}{${names.join(',')}} % ${reason}`
        )
      )
    }
    changes.push(
      `Disabled ${conflicting.map(name => `${command}{${name}}`).join(', ')}: ${note}`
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
    // biber reads such names; BibTeX stops with "White space in argument"
    for (const r of resources) {
      const name = r.args[0].trim()
      if (/\s/.test(name)) {
        warnings.push(`BibTeX can't read "${name}": rename it without spaces.`)
      }
    }
  }

  // Citations: only when natbib or biblatex defined these commands.
  if (
    (packages.has('natbib') && !keepNatbib) ||
    packages.has('biblatex') ||
    natbibapa
  ) {
    const converted = convertCitations(text)
    text = converted.text
    if (converted.count) {
      changes.push(
        `Converted ${converted.count} citation command(s) to \\cite / \\citeA`
      )
    }
  }

  // Lines kept by an earlier switch to article return.
  const restored = [
    'linenumbers',
    'draftfalse',
    'drafttrue',
    'journalname',
  ].filter(name => {
    const back = restoreKept(text, 'AGU', name)
    if (back) text = back
    return back
  })

  // AGU's preamble lines that are missing. An AGU document, or one that was
  // AGU before a switch, keeps its own packages and spacing (\draftfalse), since
  // the class loads url and lineno itself (and early agujournal2019 versions
  // trackchanges, which clashes when loaded again with [inline]); it only gets
  // the line numbers AGU asks for.
  code = codeView(text)
  const have = loadedPackages(code)
  const wasAgu = fromAgu || findKept(text, 'AGU', 'documentclass') != null
  const additions = wasAgu
    ? []
    : [
        ['url', '\\usepackage{url}'],
        ['lineno', '\\usepackage{lineno}'],
        ['trackchanges', '\\usepackage[inline]{trackchanges}'],
        ['soul', '\\usepackage{soul}'],
      ]
        .filter(([name]) => !have.has(name))
        .map(([, line]) => line)
  const classOptions = findCommands(code, 'documentclass')[0].optional[0] ?? ''
  if (
    !/\\linenumbers(?![A-Za-z@])/.test(code) &&
    !listed(classOptions, 'linenumbers')
  ) {
    additions.push('\\linenumbers')
    if (fromAgu) changes.push('Added \\linenumbers: AGU asks for line numbers')
  }
  if (!hasAguFix(code)) {
    additions.push(...AGU_FIX)
    if (fromAgu) changes.push(AGU_FIX_CHANGE)
  }
  text = insertLinesAfter(
    text,
    findCommands(code, 'documentclass')[0].start,
    additions
  )
  code = codeView(text)
  const before = []
  if (!wasAgu && !/\\draft(?:true|false)(?![A-Za-z@])/.test(code)) {
    before.push('\\draftfalse')
  }
  // LaTeX uses the last \journalname, so the others go
  const journalLines = findCommands(code, 'journalname')
  for (const extra of journalLines.slice(1).reverse()) {
    text = disable(text, extra.start, extra.end, 'a second \\journalname')
  }
  if (journalLines.length > 1) {
    changes.push('Commented out the extra \\journalname lines')
  }
  const journalLine = journalLines[0]
  if (journalLine) {
    if (clean(journalLine.args[0]) !== journal) {
      text =
        text.slice(0, journalLine.start) +
        `\\journalname{${journal}}` +
        text.slice(journalLine.end)
      if (fromAgu) changes.push(`Journal: ${journal}`)
    }
  } else {
    before.push(`\\journalname{${journal}}`)
    if (fromAgu) changes.push(`Journal: ${journal}`)
  }
  text = insertLinesBefore(text, beginDocument(codeView(text)), before)

  // AGU's template has a Plain Language Summary; in an AGU document it is
  // added only where the journal requires one, so a deleted one stays gone.
  code = codeView(text)
  if (
    (!fromAgu || PLS_REQUIRED.includes(journal)) &&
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
      // a blank line below only when there is none, as the switch back
      // removes just one
      const below = lineEnd(text, abstract.end) + 1
      text = insertLinesAfter(text, abstract.end, [
        '',
        ...PLACEHOLDERS.summary,
        ...(text.slice(below, lineEnd(text, below)).trim() ? [''] : []),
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
    if (fromAgu) changes.push('Acknowledgments heading → \\acknowledgments')
  } else if (ackEnvironment) {
    const body = text
      .slice(ackEnvironment.start, ackEnvironment.end)
      .replace(/^\\begin\{[^}]*\}/, '\\acknowledgments\n')
      .replace(/\\end\{[^}]*\}$/, '')
    text =
      text.slice(0, ackEnvironment.start) +
      body +
      text.slice(ackEnvironment.end)
    if (fromAgu) changes.push('acknowledgments environment → \\acknowledgments')
  }
  // Open Research follows the appendices in AGU's template; Copernicus puts
  // availability before them.
  code = codeView(text)
  const openResearch = findHeading(code, OPEN_RESEARCH_HEADING)
  const appendix = findCommands(code, 'appendix', NO_ARGS)[0]
  if (openResearch && appendix && openResearch.start < appendix.start) {
    const end = sectionEnd(code, openResearch.end)
    const tail = code
      .slice(appendix.end)
      .search(
        /\\section\*?\s*\{[^}]*(?:conflicts? of interest|competing interests?|author contributions?)|\\acknowledgments(?![A-Za-z@])|\\bibliography(?![A-Za-z@])|\\begin\{thebibliography\}|\\end\{document\}/i
      )
    if (
      tail !== -1 &&
      !/^\\(?:input|include)(?![A-Za-z@])/.test(code.slice(end))
    ) {
      const block = text.slice(openResearch.start, end).trim()
      text = insertBlockBefore(text, appendix.end + tail, [block, ''])
      text = cut(text, openResearch.start, end)
      changes.push('Moved the Open Research Section after the appendices')
    }
  }
  // AGU's headings: Open Research (its Data Availability Statement since
  // 2022) and, from another class, the conflict disclosure. A heading the
  // switch from Copernicus wrote needs no note of what it was.
  const fromCopernicus = findKept(text, 'Copernicus', 'documentclass') != null
  const headings = /** @type {[RegExp, string][]} */ ([
    [DATA_AVAILABILITY_TITLE, 'Open Research Section'],
    ...(fromAgu
      ? []
      : [[/^competing interests?$/i, 'Conflict of Interest disclosure']]),
  ])
  for (const [pattern, name] of headings) {
    const heading = findHeading(codeView(text), pattern)
    if (!heading) continue
    const [s, e] = heading.spans[heading.spans.length - 1]
    const old = clean(text.slice(s, e))
    text = text.slice(0, s) + name + text.slice(e)
    if (!fromCopernicus && !text.includes(`% was: ${old}`))
      text = insertLinesBefore(text, heading.start, [`% was: ${old}`])
    changes.push(`"${old}" heading → "${name}", as in AGU's template`)
  }
  const aguConflict = conflictWording(
    text,
    NO_CONFLICT.copernicus,
    NO_CONFLICT.agu
  )
  if (text !== aguConflict) {
    text = aguConflict
    changes.push('No-conflict statement in AGU’s wording')
  }
  code = codeView(text)
  const back = []
  if (!findHeading(code, OPEN_RESEARCH_HEADING)) {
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
  if (['subfigure', 'subfig', 'subcaption'].some(name => have.has(name))) {
    warnings.push(
      'AGU does not accept subfigures; combine multi-part figures into one file.'
    )
  }
  const points = (findEnvironment(code, 'keypoints')?.body ?? '')
    .split(/\\item(?![A-Za-z@])/)
    .slice(1)
    .map(clean)
  if (points.length > 3) {
    warnings.push(
      `AGU allows up to three key points; there are ${points.length}.`
    )
  }
  if (points.some(point => point.length > 140)) {
    warnings.push('AGU allows 140 characters per key point; one is longer.')
  }
  if (!fromAgu && sourceClass !== 'article') {
    warnings.push(
      `Converted from the ${sourceClass} class: check the title block and any ${sourceClass}-specific commands.`
    )
  }
  if (sourceClass === 'agutex') {
    warnings.push(
      'Converted from AGUTeX, AGU’s class before 2016: check the title block.'
    )
  }

  if (!fromAgu) {
    text = swapClass(text, {
      line: '\\documentclass[draft]{agujournal2019}',
      version: 'AGU',
      from: 'article',
    })
  } else if (sourceClass !== 'agujournal2019') {
    // the options agujournal2019 has; not AGUTeX's journal options
    const old = findCommands(codeView(text), 'documentclass')[0]
    const line = text.slice(old.start, old.end)
    const options = (old.optional[0] ?? '')
      .split(',')
      .map(option => option.trim())
      .filter(option => ['draft', 'final', 'linenumbers'].includes(option))
    text =
      text.slice(0, old.start) +
      `\\documentclass[${options.join(',') || 'draft'}]{agujournal2019}` +
      text.slice(old.end)
    text = insertLinesAfter(text, old.start, [
      commented(line, `${sourceClass}, an older AGU class`),
    ])
    changes.unshift(`Document class: ${sourceClass} → agujournal2019`)
  }
  if (findKept(text, 'article', 'date') && !fromAgu) {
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
  /^\s*Corresponding author[:,]\s*(?:([^]*?),\s*)?(?:\\texttt\s*\{)?\s*([\w.+-]+@[\w-]+(?:\.[\w-]+)+)\s*\}?\s*$/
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
      let name = clean(a.args[0])
      for (const note of findCommands(name, 'thanks').reverse()) {
        const corresponding = CORRESPONDING_THANKS.exec(note.args[0])
        if (!corresponding) continue
        name = name.slice(0, note.start) + name.slice(note.end)
        correspondings.push({
          name: corresponding[1] || plainName(name),
          email: corresponding[2],
        })
      }
      names.push(
        name + (marks[k].length ? `\\affil{${marks[k].join(',')}}` : '')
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
  splitTopLevel(names, 'authors')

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

/**
 * @param {string} text
 * @param {ReturnType<typeof detectTemplate>} current
 */
function aguToArticle(text, current, journalBridge = false) {
  const changes = [`Document class: ${current.documentClass} → article`]
  const warnings = []
  if (current.documentClass === 'agutex') text = fromAgutex(text)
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
  // \maketitle typesets, so the block goes where the first piece was only
  // when that is in the body, else at the top of the body
  const first = pieces.at(-1)
  const at = first && first.start > beginDocument(code) ? first : null
  for (const p of pieces) if (p !== at) text = cut(text, p.start, p.end)
  text = at
    ? text.slice(0, at.start) + TITLE_BLOCK + text.slice(at.end)
    : insertLinesAfter(text, beginDocument(codeView(text)), [TITLE_BLOCK])

  // AGU's own lines are kept for the switch back (line numbers are AGU's
  // requirement, not an article's). One at a time: commenting out adds a
  // line, which moves later positions.
  const kept = new Set()
  for (const name of [
    'journalname',
    'draftfalse',
    'drafttrue',
    'linenumbers',
  ]) {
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
  const additions = journalBridge
    ? ['apacite']
    : ['graphicx', 'xcolor', 'apacite']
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
  if (
    /\\affil(?![A-Za-z@])/.test(names) &&
    !/\\providecommand\{\\affil\}/.test(code)
  ) {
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
    ? text.replace(TITLE_BLOCK, () => block.join('\n'))
    : cut(text, marker, marker + TITLE_BLOCK.length)
  text = swapClass(text, {
    line: '\\documentclass[11pt,a4paper]{article}',
    version: 'article',
    from: 'AGU',
  })
  changes[0] = `Document class: ${current.documentClass} → ${detectTemplate(text).documentClass}`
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

// Copernicus uses the same class for GMD and ACP; only the journal option and
// availability guidance differ. Keep the existing scanner and article bridge.
const COP_STATEMENTS = {
  codeavailability: 'Code availability',
  dataavailability: 'Data availability',
  codedataavailability: 'Code and data availability',
  authorcontribution: 'Author contributions',
  competinginterests: 'Competing interests',
  sampleavailability: 'Sample availability',
  videosupplement: 'Video supplement',
  ercavailability: 'Interactive computing environment',
  disclaimer: 'Disclaimer',
  copyrightstatement: 'Copyright statement',
  teamlist: 'Team list',
  financialsupport: 'Financial support',
  reviewstatement: 'Review statement',
  sistatement: 'Special issue statement',
}
const COP_PLACEHOLDERS = {
  codedataavailability:
    '=Describe access to the exact code and data versions, archive citations, licences, and any restrictions=',
  dataavailability:
    '=Describe access to the research data, archive citations, and any restrictions=',
  authorcontribution: "=Describe each author's contributions=",
  competinginterests: `=Declare all competing interests, or: ${NO_CONFLICT.copernicus}=`,
}
// Title-page metadata and appendix markup only Copernicus has: the switch to
// article keeps them in comments, and the switch back restores them.
const COP_METADATA = [
  'runningtitle',
  'runningauthor',
  'received',
  'pubdiscuss',
  'revised',
  'accepted',
  'published',
  'firstpage',
  'deceased',
  'equalcontrib',
]
const COP_APPENDIX = ['noappendix', 'appendixfigures', 'appendixtables']
// written by version 0.1.7; removed the same way while untouched
const OLD_COP_PLACEHOLDERS = [
  [
    'competinginterests',
    '=Declare all competing interests, or explicitly state that there are none=',
  ],
]

/** Preserve source comments and macros inside an argument. */
const argumentText = (text, command, index = 0) => {
  const [start, end] = command.spans[command.optional.length + index]
  return text.slice(start, end)
}
const replaceSpan = (text, command, value) =>
  text.slice(0, command.start) + value + text.slice(command.end)

/** Include child subsections, but never guess the contents of an included file. */
function sectionEnd(code, from) {
  const boundary =
    /\\(?:section\*?|appendix|noappendix|acknowledgments|bibliography|bibliographystyle|printbibliography|input|include|begin\{(?:abstract|thebibliography|acknowledgements|appendices|subappendices)\}|end\{(?:document|appendices|subappendices)\}|(?:code|data|codedata|sample|erc)availability|authorcontribution|competinginterests|financialsupport|reviewstatement|sistatement|specialsection|videosupplement|disclaimer|conclusions)(?![A-Za-z@])/g
  boundary.lastIndex = from
  return boundary.exec(code)?.index ?? code.length
}

/** Relocate only the two known AGU sections; the rest of the body stays put. */
function placeJournalSections(text, agu = false) {
  const pattern = agu
    ? /^plain language summary$/i
    : /^(?:key points|plain language summary)$/i
  const code = codeView(text)
  const sections = findCommands(code, 'section', { from: beginDocument(code) })
    .filter(c => pattern.test(c.args[0]))
    .map(c => ({ ...c, end: sectionEnd(code, c.end) }))
    .filter(c => !/^\\(?:input|include)(?![A-Za-z@])/.test(code.slice(c.end)))
  if (!sections.length) return text
  const blocks = sections.map(c =>
    text
      .slice(c.start, c.end)
      .trim()
      .replace(/^\\section\*?/, agu ? '\\section*' : '\\section')
  )
  const destination = source => {
    const view = codeView(source)
    return agu
      ? findEnvironment(view, 'abstract')?.end
      : (findCommands(view, 'conclusions', NO_ARGS)[0]?.start ??
          findHeading(view, CONCLUSIONS_TITLE)?.start ??
          copernicusTail(source, true))
  }
  const at = destination(text)
  if (at == null) return text
  const contiguous = sections.every(
    (c, i) => !i || !code.slice(sections[i - 1].end, c.start).trim()
  )
  const placed = agu
    ? sections[0].start >= at && !code.slice(at, sections[0].start).trim()
    : sections.at(-1).end <= at && !code.slice(sections.at(-1).end, at).trim()
  if (
    contiguous &&
    placed &&
    sections.every((c, i) => text.slice(c.start, c.end).trim() === blocks[i])
  )
    return text
  for (const c of sections.reverse()) text = cut(text, c.start, c.end)
  return agu
    ? insertLinesAfter(text, destination(text), ['', ...blocks, ''])
    : insertLinesBefore(text, destination(text), [...blocks, ''])
}

/** Warnings depend on the current source, so they survive reopening the dialog. */
function documentWarnings(text, template) {
  const code = codeView(text),
    warnings = []
  const inputs = findCommands(code, 'input|include').map(c => c.args[0])
  if (inputs.length)
    warnings.push(
      `Included files are shared and were not converted: ${inputs.join(', ')}. Journal-specific citations or commands in them may prevent compilation; convert those files manually.${template === 'agu' ? ' AGU asks for a single .tex file: merge them before submitting.' : ''}`
    )
  if (
    template !== 'article' &&
    /\\cite/.test(findEnvironment(code, 'abstract')?.body ?? '')
  )
    warnings.push(
      'The abstract contains citations; AGU and Copernicus ask for none unless essential.'
    )
  // AGU returns papers with footnotes other than affiliation and table notes.
  const footnotes =
    template === 'agu' &&
    code
      .slice(beginDocument(code))
      .replace(
        /\\begin\{((?:sideways)?table\*?|tabular[x*]?|longtable)\}[^]*?\\end\{\1\}/g,
        ''
      )
      .match(/\\footnote(?![A-Za-z@])/g)
  if (footnotes)
    warnings.push(
      `AGU allows footnotes only for affiliations and tables; move ${footnotes.length} footnote(s) into the text.`
    )
  const copernicus = template === 'gmd' || template === 'acp'
  if (!copernicus) {
    if (!findKept(text, 'Copernicus', 'documentclass')) return warnings
    const commands = [
      ...new Set(
        code.match(
          /\\(?:chem|unit|tophline|middlehline|bottomhline|belowtable|hhline)(?![A-Za-z@])|\\begin\{(?:reaction|reactions|subreactions)\}/g
        ) ?? []
      ),
    ]
    if (commands.length)
      warnings.push(
        `Copernicus-only constructs remain: ${commands.join(', ')}. Convert them manually before compiling; compilation may fail.`
      )
    return warnings
  }
  if (code.includes(CORRESPONDENCE_NOTE))
    warnings.push(
      'The correspondence name did not exactly match an author. Its supplied name and email are visible in a title footnote; associate it with the correct author before submission.'
    )
  const authors = findCommands(code, 'Author', { args: 2, optionals: 2 })
  const unresolved = authors.filter(c => !c.args[0].trim()).map(c => c.args[1])
  if (unresolved.length)
    warnings.push(
      `Review the unresolved given-name/family-name split for: ${unresolved.join('; ')}. The full supplied names were preserved.`
    )
  const initials = authors
    .map(c => `${c.args[0]} ${c.args[1]}`.trim())
    .filter(name => /^(?:\p{Lu}\.[\s~-]*)+\S/u.test(name))
  if (initials.length)
    warnings.push(
      `Copernicus asks for full first names on the title page; initials only: ${initials.join('; ')}.`
    )
  if (
    /\\(?:def|gdef|edef|xdef|newcommand|renewcommand|providecommand|DeclareRobustCommand|paragraph|subfloat|subfigure|printbibliography|parencites|textcites|rm|bf|it|sl|sf|tt|sc)(?![A-Za-z@])/.test(
      code
    )
  )
    warnings.push(
      'Review custom commands, font switches such as {\\rm ...} (use \\textrm{...}), unsupported citations and sectioning against the Copernicus submission instructions; they were retained.'
    )
  let body = code.slice(
    findEnvironment(code, 'abstract')?.end ?? beginDocument(code),
    copernicusTail(text, true)
  )
  for (const c of findCommands(
    body,
    Object.keys(COP_STATEMENTS).join('|')
  ).reverse())
    body = replaceSpan(body, c, ' '.repeat(c.end - c.start))
  if (/\\(?:section|subsection|subsubsection)\*/.test(body))
    warnings.push(
      'Unnumbered main-text headings remain. Copernicus requires numbered main sections; review them before submission.'
    )
  if (findHeading(code, /^(?:key points|plain language summary)$/i))
    warnings.push(
      'AGU key points or plain-language summary were retained as sections; review whether they belong in this manuscript. The submission short summary is supplied separately.'
    )
  // Packages in the bundled Copernicus 7.16 class/template, not a general package validator.
  const allowed = new Set(
    'etoolbox iftex ifluatex ifxetex newunicodechar ulem fontenc textcomp fontawesome5 upquote regexpatch inputenc ucharacters babel array tabularx graphicx color amssymb amsmath amsthm url accents cancel multirow supertabular algorithmic float algorithm caption subfig listings subfloat natbib rotating lineno tikz times mathtime hvams hvmath pifont hyperref breakurl pdfscreencop'.split(
      ' '
    )
  )
  const extra = [...loadedPackages(code)].filter(p => !allowed.has(p))
  if (extra.length)
    warnings.push(
      `Packages outside the bundled Copernicus class/template were retained: ${extra.join(', ')}. Review their use against the submission instructions.`
    )
  return warnings
}

/** apacite's <prenote>[postnote] becomes natbib's [prenote][postnote]. */
function copernicusCitations(text, apacite, inNote = false) {
  const code = codeView(text)
  const names = apacite
    ? {
        cite: 'citep',
        citeA: 'citet',
        citeNP: 'citealp',
        citeyear: 'citeyearpar',
        citeyearNP: 'citeyear',
        citeauthor: 'citeauthor',
      }
    : {
        parencite: 'citep',
        Parencite: 'Citep',
        textcite: 'citet',
        Textcite: 'Citet',
        autocite: 'citep',
        Autocite: 'Citep',
      }
  const re = new RegExp(
    `\\\\(${Object.keys(names)
      .sort((a, b) => b.length - a.length)
      .join('|')})(?![A-Za-z@])(\\*)?`,
    'g'
  )
  const edits = []
  let consumed = 0
  for (const m of code.matchAll(re)) {
    if (m.index < (inNote ? 0 : beginDocument(code)) || m.index < consumed)
      continue
    let at = skipSpace(code, m.index + m[0].length)
    let pre = null
    if (apacite && code[at] === '<') {
      // A closing > inside a braced note is not its delimiter.
      let end = at + 1,
        depth = 0
      for (; end < code.length; end++) {
        if (code[end] === '\\') {
          end++
          continue
        }
        if (code[end] === '{') depth++
        if (code[end] === '}') depth--
        if (code[end] === '>' && depth === 0) break
      }
      if (end === code.length) continue
      pre = text.slice(at + 1, end)
      at = skipSpace(code, end + 1)
    }
    const notes = []
    while (code[at] === '[' && notes.length < 2) {
      const end = matchBracket(code, at)
      if (end < 0) break
      notes.push(text.slice(at + 1, end - 1))
      at = skipSpace(code, end)
    }
    const end = code[at] === '{' ? matchBrace(code, at) : -1
    if (end < 0) continue
    if (pre !== null) notes.unshift(pre)
    if (pre !== null && notes.length === 1) notes.push('')
    consumed = end
    const yearOnly =
      !apacite && m[2] && /^(?:[Pp]arencite|[Aa]utocite)$/.test(m[1])
    edits.push({
      start: m.index,
      end,
      value: `\\${yearOnly ? 'citeyearpar' : names[m[1]]}${yearOnly ? '' : (m[2] ?? '')}${notes.map(n => `[${copernicusCitations(n, apacite, true)}]`).join('')}${text.slice(at, end)}`,
    })
  }
  for (const edit of edits.reverse()) text = replaceSpan(text, edit, edit.value)
  return text
}

function toCopernicus(text, template) {
  const before = text,
    changes = [],
    warnings = []
  let code = codeView(text)
  const originalClass = findCommands(code, 'documentclass')[0]
  const native = originalClass.args[0].trim() === 'copernicus'
  const packages = loadedPackages(code)
  const apacite = packages.has('apacite') && !packages.has('natbib')
  if (!native) {
    const authors = findCommands(code, 'author')
    const affiliations = findCommands(code, 'affil').filter(
      a =>
        (a.start < beginDocument(code) || packages.has('authblk')) &&
        !authors.some(author => a.start > author.start && a.end <= author.end)
    )
    const mapped = mapAuthors(authors, affiliations)
    const savedAuthors = []
    let savedText = text
    for (let saved; (saved = findKept(savedText, 'Copernicus', 'Author')); ) {
      const author = findCommands(saved.command, 'Author', {
        args: 2,
        optionals: 2,
      })[0]
      if (author) savedAuthors.push(author)
      savedText = cut(savedText, saved.start, saved.end)
    }
    const block = []
    for (const original of [...authors, ...affiliations]) {
      const saved = commented(
        text.slice(original.start, original.end),
        'original author information'
      )
      if (!text.includes(saved)) block.push(saved)
    }
    for (const full of splitNames(mapped.names)) {
      const marks = findCommands(full, 'affil')
        .flatMap(c => c.args[0].split(','))
        .join(',')
      let name = full
      for (const c of findCommands(name, 'affil').reverse())
        name = replaceSpan(name, c, '')
      const email = mapped.correspondings.find(
        c => plainName(c.name) === plainName(name)
      )?.email
      // ponytail: simple names only; preserve complex names whole and ask the
      // author to check the split rather than guessing particles or macros.
      const simple = /^([\p{L}\p{M}.'’-]+)\s+([\p{L}\p{M}.'’-]+)$/u.exec(
        name.trim()
      )
      const saved = savedAuthors.find(a => copernicusName(a) === name.trim())
      block.push(
        `\\Author[${marks || '1'}]${email ? `[${email}]` : ''}${saved ? saved.parenthetical.map(p => `(${p})`).join('') : ''}{${saved ? saved.args[0] : simple ? simple[1] : ''}}{${saved ? saved.args[1] : simple ? simple[2] : name.trim()}}`
      )
    }
    if (!mapped.names) block.push('\\Author[1]{=Given name=}{=Family name=}')
    block.push(
      ...(mapped.affiliations.length
        ? mapped.affiliations.map(([id, place]) => `\\affil[${id}]{${place}}`)
        : ['\\affil[1]{=Full institutional address=}'])
    )
    const unmatched = mapped.correspondings.filter(
      c =>
        !splitNames(mapped.names).some(n => plainName(n) === plainName(c.name))
    )
    for (const c of unmatched) {
      const saved = commented(
        `\\correspondingauthor{${c.name}}{${c.email}}`,
        keptNote('AGU')
      )
      if (!text.includes(saved)) block.push(saved)
    }
    if (
      !mapped.correspondings.length &&
      !findKept(text, 'Copernicus', 'correspondence') &&
      !findCommands(codeView(text), 'correspondence').length
    )
      block.push('\\correspondence{=Corresponding author and email address=}')
    for (const c of [...authors, ...affiliations].sort(
      (a, b) => b.start - a.start
    ))
      text = cut(text, c.start, c.end)
    code = codeView(text)
    const title = findCommands(code, 'title')[0]
    if (!title) block.unshift('\\title{=Enter manuscript title here=}')
    const make = findCommands(code, 'maketitle', NO_ARGS)[0]
    const abstract = findEnvironment(code, 'abstract')
    if (make && abstract && make.start > abstract.start) {
      text = cut(text, make.start, make.end)
      text = insertLinesBefore(
        text,
        findEnvironment(codeView(text), 'abstract').start,
        [...block, '\\maketitle']
      )
    } else if (make) text = insertLinesBefore(text, make.start, block)
    else
      text = insertLinesAfter(text, beginDocument(code), [
        ...block,
        '\\maketitle',
      ])
    if (unmatched.length) {
      const title = findCommands(codeView(text), 'title')[0]
      if (title && !title.args[0].includes(CORRESPONDENCE_NOTE))
        text = titleWithNote(
          text,
          title,
          unmatched.map(c => `${c.name} (\\texttt{${c.email}})`).join('; ')
        )
    }
    warnings.push(
      'Check the given-name/family-name split, all affiliations, and correspondence details; original author declarations are retained in comments.'
    )
    for (const name of ['date']) {
      for (let c; (c = findCommands(codeView(text), name)[0]); )
        text = disable(text, c.start, c.end, keptNote('article'))
    }
    // Remove the small compatibility definition produced by AGU -> article.
    for (const c of findCommands(codeView(text), 'providecommand', {
      args: 1,
    }).reverse()) {
      if (c.args[0] !== '\\affil') continue
      const rest = text.slice(c.end).match(/^\[1\]\{\\textsuperscript\{#1\}\}/)
      if (rest)
        text = disable(
          text,
          c.start,
          c.end + rest[0].length,
          'Copernicus defines affiliations'
        )
    }
    changes.push(
      'Converted title and author information to Copernicus commands'
    )
  }
  code = codeView(text)
  const dc = findCommands(code, 'documentclass')[0]
  const keptClass = !native && findKept(text, 'Copernicus', 'documentclass')
  const originalOptions = keptClass
    ? findCommands(keptClass.command, 'documentclass')[0]?.optional[0]
    : dc.optional[0]
  const classOptions = (originalOptions ?? '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean)
  const extras =
    (native || keptClass) && classOptions.some(o => o === 'gmd' || o === 'acp')
      ? classOptions.filter(
          o => !['gmd', 'acp', 'manuscript', 'noline'].includes(o)
        )
      : []
  const desired = [template, 'manuscript', ...extras]
  const alreadyCorrect =
    native &&
    classOptions.length === desired.length &&
    desired.every(o => classOptions.includes(o))
  const classLine = alreadyCorrect
    ? text.slice(dc.start, dc.end)
    : `\\documentclass[${desired.join(',')}]{copernicus}`
  if (classOptions.includes('noline'))
    warnings.push(
      'Removed noline because review manuscripts require line numbers.'
    )
  if (text.slice(dc.start, dc.end) !== classLine) {
    text = native
      ? replaceSpan(text, dc, classLine)
      : swapClass(text, {
          line: classLine,
          version: 'Copernicus',
          from: 'article',
        })
    // An old retained class must not change the selected journal or review mode.
    text = replaceSpan(
      text,
      findCommands(codeView(text), 'documentclass')[0],
      classLine
    )
    changes.push(
      `Document class: copernicus (${template.toUpperCase()}, manuscript)`
    )
  }
  if (!native) {
    for (const name of [...COP_METADATA, 'correspondence', ...COP_APPENDIX]) {
      for (let restored; (restored = restoreKept(text, 'Copernicus', name)); )
        text = restored
    }
  }
  code = codeView(text)
  for (const use of findCommands(
    code.slice(0, beginDocument(code)),
    'usepackage|RequirePackage'
  ).reverse()) {
    const names = use.args[0].split(',').map(s => s.trim())
    const conflict = names.filter(
      n =>
        [
          'geometry',
          'authblk',
          'apacite',
          'biblatex',
          'natbib',
          'lineno',
          'hyperref',
          'subcaption',
        ].includes(n) &&
        !(n === 'hyperref' && classOptions.includes('nohyperref'))
    )
    if (!conflict.length) continue
    const kept = names.filter(n => !conflict.includes(n))
    const command = text.startsWith('\\R', use.start)
      ? '\\RequirePackage'
      : '\\usepackage'
    const options = use.optional.length ? `[${use.optional[0]}]` : ''
    // no empty line where the kept copy exists already
    const lines = [
      commented(
        `${command}${options}{${conflict.join(',')}}`,
        'Copernicus supplies layout, authors and citations; kept for the Copernicus article version',
        text
      ),
      ...(kept.length ? [`${command}${options}{${kept.join(',')}}`] : []),
    ].filter(Boolean)
    text = lines.length
      ? replaceSpan(text, use, lines.join('\n'))
      : cut(text, use.start, use.end)
    changes.push(`Disabled conflicting package(s): ${conflict.join(', ')}`)
    if (conflict.includes('hyperref') || conflict.includes('subcaption'))
      warnings.push(
        'Copernicus supplies hyperlinks and figure layout. Review any custom hyperlink options or subcaption commands; the original package declarations are retained for the article version.'
      )
  }
  code = codeView(text)
  const legacyCorrespondence = findCommands(code, 'correspondence')[0]
  const hasAuthorEmail = findCommands(code, 'Author', {
    args: 2,
    optionals: 2,
  }).some(c => c.optional[1])
  const correspondenceTitle = findCommands(code, 'title')[0]
  if (
    legacyCorrespondence &&
    !legacyCorrespondence.args[0].startsWith('=') &&
    !hasAuthorEmail &&
    correspondenceTitle &&
    !correspondenceTitle.args[0].includes(CORRESPONDENCE_NOTE)
  ) {
    text = titleWithNote(
      text,
      correspondenceTitle,
      argumentText(text, legacyCorrespondence)
    )
    changes.push('Made unassociated correspondence visible in a title footnote')
  }
  code = codeView(text)
  const titleCommand = findCommands(code, 'title')[0]
  const shortTitle = titleCommand?.optional[0]
  if (shortTitle) {
    text = replaceSpan(
      text,
      titleCommand,
      commented(
        text.slice(titleCommand.start, titleCommand.end),
        'original short title'
      ) + `\n\\title{${argumentText(text, titleCommand)}}`
    )
    changes.push('Moved the short title to Copernicus running title')
  }
  const headerDefaults = {
    title: '=Enter manuscript title here=',
    runningtitle:
      shortTitle || plainName(titleCommand?.args[0] ?? '') || '=Short title=',
    runningauthor: '=Running author names=',
    firstpage: '1',
  }
  for (const [name, value] of Object.entries(headerDefaults)) {
    if (findCommands(codeView(text), name).length) continue
    const make = findCommands(codeView(text), 'maketitle', NO_ARGS)[0]
    text = make
      ? insertLinesBefore(text, make.start, [`\\${name}{${value}}`])
      : insertLinesAfter(text, beginDocument(codeView(text)), [
          `\\${name}{${value}}`,
        ])
    changes.push(`Added \\${name}`)
  }
  if (
    native &&
    !findCommands(codeView(text), 'Author', { args: 2, optionals: 2 }).length &&
    !findCommands(codeView(text), 'author').length &&
    !/\\Author(?![A-Za-z@])/.test(codeView(text))
  ) {
    const make = findCommands(codeView(text), 'maketitle', NO_ARGS)[0]
    const block = [
      '\\Author[1]{=Given name=}{=Family name=}',
      '\\affil[1]{=Full institutional address=}',
    ]
    text = make
      ? insertLinesBefore(text, make.start, block)
      : insertLinesAfter(text, beginDocument(codeView(text)), block)
    changes.push('Added missing author and affiliation placeholders')
  }
  const cited = copernicusCitations(
    text,
    apacite || (!native && !packages.has('natbib') && !packages.has('biblatex'))
  )
  if (cited !== text) {
    text = cited
    changes.push('Converted citations to natbib syntax')
  }
  code = codeView(text)
  const resources = findCommands(code, 'addbibresource')
  if (resources.length) {
    const files = resources.map(r => r.args[0].trim().replace(/\.bib$/i, ''))
    for (const c of findCommands(code, 'printbibliography', {
      args: 0,
    }).reverse())
      text = replaceSpan(text, c, `\\bibliography{${files.join(',')}}`)
    for (const c of findCommands(codeView(text), 'addbibresource').reverse())
      text = disable(text, c.start, c.end, 'Copernicus uses BibTeX')
    if (files.some(f => /\s/.test(f)))
      warnings.push(
        'BibTeX filenames must not contain spaces; rename the bibliography files before compiling.'
      )
    if (!findCommands(codeView(text), 'bibliography').length)
      warnings.push(
        `Add \\bibliography{${files.join(',')}} where the references should appear.`
      )
    changes.push('Converted biblatex resources to BibTeX')
  }
  code = codeView(text)
  for (const c of findCommands(code, 'bibliographystyle').reverse()) {
    if (c.args[0] === 'copernicus') continue
    text = replaceSpan(
      text,
      c,
      commented(text.slice(c.start, c.end), keptNote('article'), text) +
        '\n\\bibliographystyle{copernicus}'
    )
    changes.push('Bibliography style: copernicus')
  }
  code = codeView(text)
  const bib = findCommands(code, 'bibliography')[0]
  if (bib && !findCommands(code, 'bibliographystyle').length) {
    text = insertLinesBefore(text, bib.start, [
      '\\bibliographystyle{copernicus}',
    ])
    changes.push('Bibliography style: copernicus')
  }
  // Recognize existing ordinary end sections; retain their actual contents.
  const unresolvedStatements = new Set()
  for (const [command, label] of Object.entries(COP_STATEMENTS)) {
    const aliases =
      command === 'codedataavailability'
        ? /^(?:(?:code and data|data and code) availability(?: statement)?|open research(?: section)?)$/i
        : command === 'competinginterests'
          ? CONFLICT_TITLE
          : new RegExp(`^${label.replace(/s$/, 's?')}(?: statement)?$`, 'i')
    let from = beginDocument(codeView(text))
    for (;;) {
      code = codeView(text)
      const heading = findCommands(code, 'section', { from }).find(c =>
        aliases.test(clean(c.args[0]))
      )
      if (!heading) break
      const end = sectionEnd(code, heading.end)
      const content = text.slice(heading.end, end).trim()
      if (/^\\(?:input|include)(?![A-Za-z@])/.test(code.slice(end))) {
        warnings.push(
          `${label} reaches an included file. Its section was retained unchanged because the boundary is uncertain; review it manually.`
        )
        unresolvedStatements.add(command)
        from = end + 1
        continue
      }
      text =
        text.slice(0, heading.start) +
        `\\${command}{${content}\n}\n\n` +
        text.slice(end)
      changes.push(`Converted ${label} to Copernicus markup`)
      from = heading.start + 1
    }
  }
  // GMD requires a combined section; ACP accepts separate code/data sections.
  if (template === 'gmd') {
    code = codeView(text)
    const availability = findCommands(
      code,
      'codeavailability|dataavailability|codedataavailability'
    )
    if (
      availability.some(
        c => !text.startsWith('\\codedataavailability', c.start)
      ) ||
      availability.length > 1
    ) {
      if (
        !availability.some(
          c =>
            text.startsWith('\\codeavailability', c.start) ||
            text.startsWith('\\codedataavailability', c.start)
        )
      )
        warnings.push(
          'GMD requires code as well as data availability. Complete the combined statement with any missing code archive, licence or restriction details.'
        )
      const contents = availability
        .map(c => argumentText(text, c).trim())
        .join('\n\n')
      for (const c of availability.slice(1).reverse())
        text = cut(text, c.start, c.end)
      // Keep the first statement's position: an ensuing \input may contain
      // appendices whose structure is deliberately outside this converter.
      text = replaceSpan(
        text,
        availability[0],
        `\\codedataavailability{${contents}\n}`
      )
      changes.push(
        'Combined code and data availability without discarding either statement'
      )
    }
  }
  code = codeView(text)
  const required = [
    template === 'gmd' ? 'codedataavailability' : 'dataavailability',
    'authorcontribution',
    'competinginterests',
  ]
  for (const name of required) {
    code = codeView(text)
    if (
      findCommands(code, name).length ||
      unresolvedStatements.has(name) ||
      (name === 'codedataavailability' &&
        ['codeavailability', 'dataavailability'].some(n =>
          unresolvedStatements.has(n)
        )) ||
      (name === 'dataavailability' &&
        findCommands(code, 'codedataavailability').length)
    )
      continue
    text = insertLinesBefore(
      text,
      Math.min(
        copernicusTail(text, name.includes('availability')),
        name === 'authorcontribution'
          ? (findCommands(code, 'competinginterests')[0]?.start ?? Infinity)
          : Infinity
      ),
      [`\\${name}{${COP_PLACEHOLDERS[name]}}`, '']
    )
    changes.push(`Added ${COP_STATEMENTS[name]} placeholder`)
  }
  const copConflict = conflictWording(
    text,
    NO_CONFLICT.agu,
    NO_CONFLICT.copernicus
  )
  if (text !== copConflict) {
    text = copConflict
    changes.push('No-conflict statement in the Copernicus wording')
  }
  // Acknowledgements use the class environment, preserving the complete section.
  code = codeView(text)
  const ack = findHeading(code, ACKNOWLEDGMENTS_TITLE)
  if (ack) {
    const end = sectionEnd(code, ack.end)
    if (!/^\\(?:input|include)(?![A-Za-z@])/.test(code.slice(end))) {
      text =
        text.slice(0, ack.start) +
        `\\begin{acknowledgements}\n${text.slice(ack.end, end).trim()}\n\\end{acknowledgements}\n\n` +
        text.slice(end)
      changes.push('Converted acknowledgements to Copernicus markup')
    } else
      warnings.push(
        'Acknowledgements reaches an included file; its section was retained for manual review.'
      )
  }
  for (;;) {
    code = codeView(text)
    const availability = findCommands(
      code,
      'codeavailability|dataavailability|codedataavailability'
    ).find(c => {
      const tail = copernicusTail(text, true)
      const remaining = code.slice(c.end, tail)
      return (
        c.start > tail ||
        (!/\\(?:input|include)(?![A-Za-z@])/.test(remaining) &&
          /\\(?:section|conclusions|introduction)(?![A-Za-z@])/.test(remaining))
      )
    })
    if (availability) {
      const statement = text.slice(availability.start, availability.end)
      text = cut(text, availability.start, availability.end)
      text = insertLinesBefore(text, copernicusTail(text, true), [
        statement,
        '',
      ])
      changes.push(
        'Moved code and data availability before appendices and declarations'
      )
    } else break
  }
  // Existing declarations need the same ordering as newly inserted placeholders.
  for (const name of ['authorcontribution', 'competinginterests']) {
    code = codeView(text)
    for (const c of findCommands(code, name).reverse()) {
      if (c.start <= copernicusTail(text)) continue
      const statement = text.slice(c.start, c.end)
      text = cut(text, c.start, c.end)
      text = insertLinesBefore(text, copernicusTail(text), [statement, ''])
      changes.push(`Moved ${COP_STATEMENTS[name]} before acknowledgements`)
    }
  }
  code = codeView(text)
  const appendix = findCommands(code, 'appendix', NO_ARGS)[0]
  const declarations = findCommands(
    code,
    'authorcontribution|competinginterests'
  )[0]
  if (
    appendix &&
    declarations &&
    declarations.start > appendix.start &&
    !findCommands(code, 'noappendix', NO_ARGS).some(
      c => c.start > appendix.start && c.start < declarations.start
    )
  ) {
    text = insertLinesBefore(text, declarations.start, ['\\noappendix', ''])
    changes.push('Ended appendix numbering before author declarations')
  }
  code = codeView(text)
  if (!findEnvironment(code, 'abstract')) {
    const make = findCommands(code, 'maketitle', NO_ARGS)[0]
    text = insertLinesAfter(text, make?.end ?? beginDocument(code), [
      '\\begin{abstract}',
      '=Write the abstract here=',
      '\\end{abstract}',
    ])
    changes.push('Added abstract placeholder')
  }
  code = codeView(text)
  if (native && !findCommands(code, 'maketitle', NO_ARGS).length) {
    text = insertLinesBefore(
      text,
      findEnvironment(code, 'abstract')?.start ?? beginDocument(code) + 16,
      ['\\maketitle']
    )
    changes.push('Added \\maketitle')
  }
  const placed = placeJournalSections(text)
  if (placed !== text) {
    text = placed
    changes.push('Kept AGU sections in the main text before conclusions')
  }
  if (text === before) return { text, changes: [], warnings }
  return { text, changes, warnings }
}

/** Insert end matter before acknowledgements/references; GMD availability precedes appendices. */
function copernicusTail(text, beforeAppendix = false) {
  const code = codeView(text)
  const from = beginDocument(code)
  const subStart = findCommands(code, 'begin')
    .filter(c => c.args[0] === 'subappendices')
    .at(-1)?.start
  const subappendices =
    subStart == null ? null : findEnvironment(code, 'subappendices', subStart)
  const terminalSubappendices =
    subappendices &&
    !/\\(?:section(?!\*)|introduction|conclusions)(?![A-Za-z@])/.test(
      code.slice(subappendices.end)
    )
  const candidates = [
    code.indexOf('\\end{document}'),
    findCommands(code, 'bibliography|bibliographystyle', { from })[0]?.start,
    findEnvironment(code, 'thebibliography')?.start,
    findEnvironment(code, 'acknowledgements')?.start,
    findHeading(code, ACKNOWLEDGMENTS_TITLE)?.start,
  ]
  if (beforeAppendix)
    candidates.push(
      findCommands(code, 'appendix', NO_ARGS)[0]?.start,
      findEnvironment(code, 'appendices')?.start,
      terminalSubappendices ? subappendices.start : undefined,
      findCommands(code, 'authorcontribution|competinginterests')[0]?.start
    )
  return Math.min(
    ...candidates.filter(n => n != null && n >= from),
    text.length
  )
}

const CORRESPONDENCE_NOTE = 'Correspondence requiring author matching: '
/** \title with the correspondence to match to an author as a visible note. */
const titleWithNote = (text, title, note) =>
  replaceSpan(
    text,
    title,
    `\\title${title.optional[0] ? `[${title.optional[0]}]` : ''}{${argumentText(text, title)}\\thanks{${CORRESPONDENCE_NOTE}${note}}}`
  )
const copernicusName = c =>
  [c.parenthetical[0], ...c.args, c.parenthetical[1]].filter(Boolean).join(' ')

function copernicusToArticle(text, journalBridge = false) {
  const changes = ['Converted Copernicus manuscript to standard article'],
    warnings = []
  // Only untouched placeholders that we introduced disappear, line and all.
  for (const [name, value] of [
    ...Object.entries(COP_PLACEHOLDERS),
    ...OLD_COP_PLACEHOLDERS,
  ])
    text = removeLines(text, [`\\${name}{${value}}`])
  let code = codeView(text)
  const authors = findCommands(code, 'Author', { args: 2, optionals: 2 })
  const affils = findCommands(code, 'affil')
  const authorLines = authors.map(
    c =>
      `\\author${c.optional[0] ? `[${c.optional[0]}]` : ''}{${[c.parenthetical[0], argumentText(text, c, 0), argumentText(text, c, 1), c.parenthetical[1]].filter(Boolean).join(' ')}${c.optional[1] ? `\\thanks{Corresponding author: \\texttt{${c.optional[1]}}}` : ''}}`
  )
  for (const author of authors) {
    const saved = commented(
      text.slice(author.start, author.end),
      keptNote('Copernicus')
    )
    if (!text.includes(saved)) authorLines.unshift(saved)
  }
  authorLines.push(
    ...affils.map(
      c =>
        `\\affil${c.optional[0] ? `[${c.optional[0]}]` : ''}{${argumentText(text, c)}}`
    )
  )
  for (const c of [...authors, ...affils].sort((a, b) => b.start - a.start))
    text = cut(text, c.start, c.end)
  if (authorLines.length)
    text = insertLinesBefore(
      text,
      findCommands(codeView(text), 'maketitle', NO_ARGS)[0]?.start ??
        copernicusTail(text),
      authorLines
    )
  for (const name of COP_METADATA) {
    for (const c of findCommands(codeView(text), name).reverse())
      text = disable(text, c.start, c.end, keptNote('Copernicus'))
  }
  for (const c of findCommands(codeView(text), 'correspondence').reverse()) {
    if (c.args[0] === '=Corresponding author and email address=')
      text = cut(text, c.start, c.end)
    else {
      text = disable(text, c.start, c.end, keptNote('Copernicus'))
      if (!authors.some(a => a.optional[1]))
        warnings.push(
          'The Copernicus correspondence declaration is retained in comments for switching back; add the correspondence details to the article author notes.'
        )
    }
  }
  for (const [name, label] of Object.entries(COP_STATEMENTS)) {
    for (const c of findCommands(codeView(text), name).reverse())
      text = replaceSpan(
        text,
        c,
        `\\section*{${label}}\n${argumentText(text, c)}\n`
      )
  }
  for (const c of findCommands(codeView(text), 'specialsection', {
    args: 2,
  }).reverse())
    text = replaceSpan(
      text,
      c,
      `\\section*{${argumentText(text, c, 0)}}\n${argumentText(text, c, 1)}\n`
    )
  for (const [name, label] of [
    ['introduction', 'Introduction'],
    ['conclusions', 'Conclusions'],
  ]) {
    for (const c of findCommands(codeView(text), name, { args: 0 }).reverse())
      text = replaceSpan(text, c, `\\section{${c.optional[0] || label}}`)
  }
  for (const c of findCommands(codeView(text), 'begin|end').reverse()) {
    if (c.args[0] !== 'acknowledgements') continue
    text = text.startsWith('\\begin', c.start)
      ? replaceSpan(text, c, '\\section*{Acknowledgements}')
      : cut(text, c.start, c.end)
  }
  for (const c of findCommands(
    codeView(text),
    COP_APPENDIX.join('|'),
    NO_ARGS
  ).reverse())
    text = disable(text, c.start, c.end, keptNote('Copernicus'))
  text = swapClass(text, {
    line: '\\documentclass[11pt,a4paper]{article}',
    version: 'article',
    from: 'Copernicus',
  })
  for (let back; (back = restoreKept(text, 'article', 'date')); ) text = back
  // Restore compatible article packages only: apacite/biblatex would conflict
  // with the natbib citations now in the manuscript.
  for (;;) {
    const kept = findKept(
      text,
      'Copernicus article',
      'usepackage|RequirePackage'
    )
    if (!kept) break
    const declaration = findCommands(
      kept.command,
      'usepackage|RequirePackage'
    )[0]
    const names = declaration?.args[0].split(',') ?? []
    const options = declaration?.optional[0]
      ? `[${declaration.optional[0]}]`
      : ''
    const compatible = names
      .map(n => n.trim())
      .filter(n => !['apacite', 'biblatex'].includes(n))
    // no empty line where the original declaration is kept already
    const lines = [
      commented(kept.command, 'original package declaration', text),
      ...(compatible.length
        ? [`\\usepackage${options}{${compatible.join(',')}}`]
        : []),
    ].filter(Boolean)
    text = lines.length
      ? replaceSpan(text, kept, lines.join('\n'))
      : cut(text, kept.start, kept.end)
  }
  code = codeView(text)
  const have = loadedPackages(code)
  const savedStyle = findKept(text, 'article', 'bibliographystyle')
  const savedStyleName = savedStyle
    ? findCommands(savedStyle.command, 'bibliographystyle')[0]?.args[0]
    : null
  const numericStyle = [
    'plain',
    'abbrv',
    'unsrt',
    'ieeetr',
    'acm',
    'siam',
    'alpha',
  ].includes(savedStyleName)
  const compatibleStyle =
    savedStyle &&
    !/^(?:apacite|agu)/.test(savedStyleName) &&
    (numericStyle || /nat$/.test(savedStyleName) || have.has('natbib'))
  const needed = [
    'natbib',
    ...(journalBridge ? [] : ['graphicx', 'amsmath', 'amssymb', 'xcolor']),
    ...(authorLines.length ? ['authblk'] : []),
  ].filter(n => !have.has(n))
  text = insertLinesAfter(
    text,
    findCommands(code, 'documentclass')[0].start,
    needed.map(
      n =>
        `\\usepackage${n === 'natbib' && numericStyle ? '[numbers]' : ''}{${n}}`
    )
  )
  // Adding packages above moved the saved line; find it again before cutting.
  const styleLine = findKept(text, 'article', 'bibliographystyle')
  if (compatibleStyle) text = cut(text, styleLine.start, styleLine.end)
  else if (savedStyle)
    warnings.push(
      `The original bibliography style ${savedStyleName} is retained in comments; plainnat is used for the converted citations.`
    )
  for (const c of findCommands(codeView(text), 'bibliographystyle').reverse()) {
    if (c.args[0] === 'copernicus')
      text = replaceSpan(
        text,
        c,
        compatibleStyle ? savedStyle.command : '\\bibliographystyle{plainnat}'
      )
  }
  if (!findCommands(codeView(text), 'bibliographystyle').length) {
    const bib = findCommands(codeView(text), 'bibliography')[0]
    if (bib)
      text = insertLinesBefore(text, bib.start, [
        compatibleStyle ? savedStyle.command : '\\bibliographystyle{plainnat}',
      ])
  }
  return { text, changes, warnings }
}
