/**
 * AGU publication-unit (PU) estimate for LaTeX manuscripts:
 *
 *   PU = counted words / 500 + figures + tables
 *
 * A port of the LaTeX path of agu_pu.py from
 * https://github.com/davsar89/AGU_JGR_GRL_publication_units_counter_tex_pdf
 * (commit f2a67de). test/publication-units.test.mjs ports its tests, so keep
 * the two in step. AGU publishes no counting method: its submission system
 * computes PU from counts the author types in, so this estimates an input to
 * that calculation. A wrong number that looks confident is worse than an
 * admitted uncertainty, so constructs the parser cannot handle (an unbalanced
 * brace, an unmatched $, a missing \input target) become warnings that lower
 * the confidence instead of silently truncating the count.
 *
 * No imports, so the root `node --test` suite loads this file directly.
 */

export const WORDS_PER_PU = 500

export type JournalTarget =
  | 'grl'
  | 'jgr'
  | 'commentary'
  | 'frontier'
  | 'review'
  | 'comment'
  | 'reply'
  | 'techreport'

type Journal = {
  name: string
  kind: 'hard' | 'threshold'
  limit: number
  // shown in the target selector
  label: string
}

export const JOURNALS: Record<JournalTarget, Journal> = {
  grl: {
    name: 'Geophysical Research Letters',
    kind: 'hard',
    limit: 12,
    label: 'GRL Research Letter (12 PU limit)',
  },
  jgr: {
    name: 'JGR research article',
    kind: 'threshold',
    limit: 25,
    label: 'Research article, most AGU journals (25 PU threshold)',
  },
  commentary: {
    name: 'AGU Commentary',
    kind: 'hard',
    limit: 6,
    label: 'Commentary (6 PU limit, at most 2 figures and tables)',
  },
  frontier: {
    name: 'GRL Frontier article',
    kind: 'hard',
    limit: 19,
    label: 'GRL Frontier article (19 PU limit)',
  },
  review: {
    name: 'AGU review article',
    kind: 'threshold',
    limit: 30,
    label: 'Review article (30 PU threshold)',
  },
  comment: {
    name: 'Comment on a published paper',
    kind: 'hard',
    limit: 5,
    label: 'Comment on a published paper (about 5 PU)',
  },
  reply: {
    name: 'Reply to a Comment',
    kind: 'hard',
    limit: 5,
    label: 'Reply to a Comment (5 PU limit)',
  },
  techreport: {
    name: 'Technical Reports: Data / Methods',
    kind: 'hard',
    limit: 13,
    label: 'Technical Report: Data or Methods (13 PU limit)',
  },
}

// AGU limits that are not expressed in publication units. Reported as
// warnings: real submission requirements, but not part of the PU arithmetic.
const ABSTRACT_WORD_LIMITS: Partial<Record<JournalTarget, number>> = {
  grl: 150,
  frontier: 150,
}
const DEFAULT_ABSTRACT_WORD_LIMIT = 250
const MAX_KEY_POINTS = 3
const MAX_KEY_POINT_CHARACTERS = 140

const EXCLUDED_SECTION_TITLES = [
  'plain language summary',
  'open research',
  'open research section',
  'open research statement',
  'data availability',
  'data availability statement',
  'availability statement',
  'supporting information',
  'supporting information statement',
]

const PLS_ENVIRONMENTS = ['plainlanguagesummary', 'plain_language_summary']
const EXCLUDED_ENVIRONMENTS = ['keypoints', 'keywords', 'supportinginformation']

const CITE_ROOTS = [
  'citeyearpar',
  'citeyear',
  'citeauthor',
  'citealp',
  'citealt',
  'citeA',
  'citep',
  'citet',
  'cite',
  'Citep',
  'Citet',
  'parencite',
  'textcite',
  'autocite',
  'citenum',
]

const MATH_PLACEHOLDER = 'matheqword'
const DISPLAY_MATH_ENVS = [
  'equation',
  'align',
  'eqnarray',
  'gather',
  'multline',
  'displaymath',
  'flalign',
  'alignat',
]
const ROW_MATH_ENVS = new Set([
  'align',
  'eqnarray',
  'gather',
  'flalign',
  'alignat',
])

// Environments whose bodies are typeset verbatim: % and $ inside them are
// ordinary characters, so comment stripping and the math scanner must not
// treat them as markup.
const VERBATIM_ENVS = ['verbatim', 'lstlisting', 'Verbatim', 'minted', 'alltt']

// \\ may be followed by an optional row-spacing dimension. That bracket is not
// the start of a \[ ... \] display; mistaking it for one deletes every word up
// to the next real \].
const ROW_SPACING_RE =
  /\\\\\s*\[\s*-?[\d.]+\s*(?:pt|em|ex|mm|cm|in|bp|pc|dd|cc|sp)\s*\]/gi

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const isSpace = (ch: string | undefined) => ch !== undefined && /\s/.test(ch)
const ALNUM = /[\p{L}\p{N}]/u
const formatNumber = (n: number) => n.toLocaleString('en-US')

// ---------------------------------------------------------------------------
// Parse-problem channel: the brace/bracket helpers run before a result exists,
// so they report malformed input here and analyzeLatex drains it into the
// result's warnings. Silence is the failure being guarded against.

const parseProblems: string[] = []

function resetParseProblems() {
  parseProblems.length = 0
}

function parseProblem(message: string) {
  if (!parseProblems.includes(message)) parseProblems.push(message)
}

function drainParseProblems() {
  return parseProblems.splice(0)
}

export type CountResult = {
  words: number
  wordMin: number
  wordMax: number
  figures: number
  tables: number
  sourceKind: string
  confidence: 'high' | 'medium'
  warnings: string[]
  details: string[]
  // LaTeX only; null means "not recoverable", and the sub-limit check is
  // skipped rather than guessed
  abstractWords: number | null
  keyPoints: string[] | null
}

export function countResult(fields: {
  words: number
  figures: number
  tables: number
  sourceKind?: string
  wordMin?: number | null
  wordMax?: number | null
  confidence?: 'high' | 'medium'
  warnings?: string[]
  details?: string[]
  abstractWords?: number | null
  keyPoints?: string[] | null
}): CountResult {
  const words = Math.max(0, Math.trunc(fields.words))
  // The total must lie inside the range, or the report contradicts itself.
  const wordMin = Math.min(
    Math.max(0, Math.trunc(fields.wordMin ?? words)),
    words
  )
  const wordMax = Math.max(
    Math.max(0, Math.trunc(fields.wordMax ?? words)),
    words
  )
  return {
    words,
    wordMin,
    wordMax,
    figures: fields.figures,
    tables: fields.tables,
    sourceKind: fields.sourceKind ?? 'LaTeX',
    confidence: fields.confidence ?? 'high',
    warnings: fields.warnings ?? [],
    details: fields.details ?? [],
    abstractWords: fields.abstractWords ?? null,
    keyPoints: fields.keyPoints ?? null,
  }
}

export const totalPu = (r: CountResult) =>
  r.words / WORDS_PER_PU + r.figures + r.tables
export const minPu = (r: CountResult) =>
  r.wordMin / WORDS_PER_PU + r.figures + r.tables
export const maxPu = (r: CountResult) =>
  r.wordMax / WORDS_PER_PU + r.figures + r.tables

// ---------------------------------------------------------------------------
// Generic text / brace helpers

/** Whitespace-delimited tokens containing a Unicode letter or digit. */
export function countTokens(text: string) {
  return text.split(/\s+/).filter(token => token && ALNUM.test(token)).length
}

/**
 * Index after the brace matching text[i] === '{', or null when the group never
 * closes: callers must then leave the construct alone, because returning the
 * text length would silently delete the rest of the manuscript.
 */
function matchBrace(text: string, i: number): number | null {
  let depth = 0
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === '{') {
      depth++
    } else if (text[i] === '}') {
      depth--
      if (depth === 0) return i + 1
    }
    i++
  }
  parseProblem(
    "an unbalanced '{' was found; the affected command was left as plain " +
      "text (check for a '%' inside \\url{} or a missing brace)"
  )
  return null
}

/** Index after a balanced optional argument, or null. */
function findBracket(text: string, i: number): number | null {
  let depth = 0
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === '[') {
      depth++
    } else if (text[i] === ']') {
      depth--
      if (depth === 0) return i + 1
    }
    i++
  }
  parseProblem(
    "an unbalanced '[' was found; the affected optional argument was left " +
      'as plain text'
  )
  return null
}

/**
 * [start, end) ranges typeset verbatim: verbatim-like environments, \verb and
 * the argument of \url/\nolinkurl/\path. A % is an ordinary character in all
 * of them, notably in percent-encoded URLs.
 */
function verbatimSpans(text: string): [number, number][] {
  const spans: [number, number][] = []
  for (const environment of VERBATIM_ENVS) {
    const env = escapeRegExp(environment)
    const pattern = new RegExp(
      `\\\\begin\\{${env}\\*?\\}.*?\\\\end\\{${env}\\*?\\}`,
      'gs'
    )
    for (const m of text.matchAll(pattern)) {
      spans.push([m.index, m.index + m[0].length])
    }
  }
  for (const m of text.matchAll(/\\verb\*?(.)/g)) {
    const end = text.indexOf(m[1], m.index + m[0].length)
    spans.push([m.index, end !== -1 ? end + 1 : text.length])
  }
  for (const m of text.matchAll(/\\(?:url|nolinkurl|path)\s*\{/g)) {
    let depth = 0
    let j = m.index + m[0].length - 1
    while (j < text.length) {
      if (text[j] === '{') {
        depth++
      } else if (text[j] === '}') {
        depth--
        if (depth === 0) {
          j++
          break
        }
      }
      j++
    }
    spans.push([m.index, Math.min(j, text.length)])
  }
  return spans
}

const inSpans = (index: number, spans: [number, number][]) =>
  spans.some(([start, end]) => start <= index && index < end)

/** Strips TeX comments, respecting escaped percent signs and verbatim text. */
export function stripComments(text: string) {
  const protectedSpans = verbatimSpans(text)
  const out: string[] = []
  let offset = 0
  for (const line of text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []) {
    let cut: number | null = null
    for (let i = 0; i < line.length; i++) {
      if (line[i] !== '%') continue
      if (inSpans(offset + i, protectedSpans)) continue
      let slashes = 0
      let j = i - 1
      while (j >= 0 && line[j] === '\\') {
        slashes++
        j--
      }
      if (slashes % 2 === 0) {
        cut = i
        break
      }
    }
    if (cut === null) {
      out.push(line)
    } else {
      out.push(line.slice(0, cut) + (line.endsWith('\n') ? '\n' : ''))
    }
    offset += line.length
  }
  return out.join('')
}

/** A project file's text by its path (no leading slash), or null if absent. */
export type ReadFile = (path: string) => string | null | undefined

/** base + name with . and .. resolved; null when it leaves the project. */
function projectPath(base: string, name: string) {
  const parts: string[] = []
  for (const part of (base + name).split('/')) {
    if (part === '..') {
      if (!parts.pop()) return null
    } else if (part && part !== '.') {
      parts.push(part)
    }
  }
  return parts.join('/')
}

/**
 * Reads a project file and recursively expands active \input/\include
 * commands. latexmk runs with -cd (clsi LatexRunner.js), so TeX resolves every
 * target, nested ones too, from the main document's folder: `base`.
 * (agu_pu.py resolves from the including file's folder instead.)
 */
export function readTex(
  path: string,
  readFile: ReadFile,
  base = path.slice(0, path.lastIndexOf('/') + 1),
  seen = new Set<string>()
): string {
  if (seen.has(path)) return ''
  seen.add(path)
  const source = readFile(path)
  if (source == null) throw new Error(`${path} was not found`)
  return stripComments(source).replace(
    /\\(?:input|include)\s*\{([^}]*)\}/g,
    (_match, target: string) => {
      let name = target.trim()
      if (!/\.[^./]+$/.test(name)) name += '.tex'
      const file = projectPath(base, name)
      if (file === null || readFile(file) == null) {
        // Expanding to "" in silence can drop an entire chapter from the
        // count while still reporting high confidence.
        parseProblem(
          `\\input/\\include target '${name}' was not found; its words ` +
            'are missing from this estimate'
        )
        return ''
      }
      return '\n' + readTex(file, readFile, base, seen) + '\n'
    }
  )
}

// agujournal2019.cls defines \supportinginfo{title}; everything after it is
// Supporting Information, which AGU excludes entirely: text, figures, tables.
const SUPPORTING_INFO_RE = /\\supportinginfo\b/g

function cutSupportingInformation(text: string) {
  const protectedSpans = verbatimSpans(text)
  for (const m of text.matchAll(SUPPORTING_INFO_RE)) {
    if (!inSpans(m.index, protectedSpans)) return text.slice(0, m.index)
  }
  return text
}

function documentBody(text: string) {
  // Non-greedy so a second document environment (an appended supporting-
  // information file, say) cannot pull the text between them in.
  const m = /\\begin\{document\}(.*?)\\end\{document\}/s.exec(text)
  return cutSupportingInformation(m ? m[1] : text)
}

/** Removes a command, its optional argument and up to nargs brace arguments. */
function stripCommandWithArg(text: string, commands: string[], nargs = 1) {
  for (const command of commands) {
    const pattern = new RegExp(`\\\\${escapeRegExp(command)}\\b\\*?`, 'g')
    const out: string[] = []
    let pos = 0
    for (const m of text.matchAll(pattern)) {
      if (m.index < pos) continue
      let j = m.index + m[0].length
      while (j < text.length && ' \t'.includes(text[j])) j++
      if (j < text.length && text[j] === '[') {
        const end = findBracket(text, j)
        if (end === null) continue
        j = end
      }
      let consumed = 0
      while (consumed < nargs) {
        let k = j
        while (k < text.length && ' \t\r\n'.includes(text[k])) k++
        if (k < text.length && text[k] === '{') {
          const end = matchBrace(text, k)
          if (end === null) break
          j = end
          consumed++
          // \newcommand{\x}[1]{body} puts an optional argument between the
          // brace groups; without this the body leaks.
          let n = j
          while (n < text.length && ' \t'.includes(text[n])) n++
          if (consumed < nargs && n < text.length && text[n] === '[') {
            const bracketEnd = findBracket(text, n)
            if (bracketEnd !== null) j = bracketEnd
          }
        } else {
          break
        }
      }
      out.push(text.slice(pos, m.index))
      pos = j
    }
    out.push(text.slice(pos))
    text = out.join('')
  }
  return text
}

/** Replaces command{visible text} with its visible argument. */
function keepArgOfCommand(text: string, commands: string[]) {
  for (const command of commands) {
    const pattern = new RegExp(`\\\\${escapeRegExp(command)}\\b\\s*`, 'g')
    let changed = true
    while (changed) {
      changed = false
      const out: string[] = []
      let pos = 0
      for (const m of text.matchAll(pattern)) {
        if (m.index < pos) continue
        const j = m.index + m[0].length
        if (j < text.length && text[j] === '{') {
          const end = matchBrace(text, j)
          if (end === null) continue
          out.push(text.slice(pos, m.index))
          out.push(' ' + text.slice(j + 1, end - 1) + ' ')
          pos = end
          changed = true
        }
      }
      out.push(text.slice(pos))
      text = out.join('')
    }
  }
  return text
}

function removeEnvironment(text: string, environment: string) {
  const env = escapeRegExp(environment)
  return text.replace(
    new RegExp(`\\\\begin\\{${env}\\*?\\}.*?\\\\end\\{${env}\\*?\\}`, 'gsi'),
    ' '
  )
}

function plainSectionTitle(title: string) {
  title = title.replace(/\\[A-Za-z@]+\*?/g, ' ')
  title = title.replaceAll('{', ' ').replaceAll('}', ' ').replaceAll('~', ' ')
  return title.toLowerCase().split(/\s+/).filter(Boolean).join(' ')
}

const HEADING_LEVELS: Record<string, number> = {
  section: 1,
  subsection: 2,
  subsubsection: 3,
}
const headingRe = () => /\\(section|subsection|subsubsection)\*?\s*\{/g
// Structural commands that always end an excluded section, whatever its level.
const structureTerminatorRe = () =>
  /\\acknowledg(?:e)?ments\b|\\appendix\b|\\bibliography\b|\\printbibliography\b|\\begin\{thebibliography\}|\\supportinginfo\b|\\end\{document\}/gi

/**
 * Matches AGU's excluded headings by pattern, not exact spelling: authors
 * write "Open Research Section", "Code and Data Availability" and more.
 */
function titleIsExcluded(
  title: string,
  wanted: Set<string>,
  includePls: boolean
) {
  if (wanted.has(title)) return true
  if (
    title.includes('open research') ||
    title.includes('supporting information')
  ) {
    return true
  }
  if (title.includes('availability')) return true
  if (!includePls && title.includes('plain language summary')) return true
  return false
}

/**
 * Removes named sections without swallowing acknowledgments or appendices.
 * Termination is level-aware: a \section-level exclusion runs until the next
 * \section or a structural command, so its nested \subsections stay excluded.
 */
function removeNamedSections(
  text: string,
  titles: string[],
  includePls = false
) {
  const wanted = new Set(titles.map(plainSectionTitle))
  const ranges: [number, number][] = []
  for (const m of text.matchAll(headingRe())) {
    const level = HEADING_LEVELS[m[1]]
    const brace = text.lastIndexOf('{', m.index + m[0].length - 1)
    if (brace < m.index) continue
    const endTitle = matchBrace(text, brace)
    if (endTitle === null) continue
    const title = plainSectionTitle(text.slice(brace + 1, endTitle - 1))
    if (!titleIsExcluded(title, wanted, includePls)) continue
    let stop = text.length
    const terminator = structureTerminatorRe()
    terminator.lastIndex = endTitle
    const structural = terminator.exec(text)
    if (structural) stop = structural.index
    const following = headingRe()
    following.lastIndex = endTitle
    for (let f = following.exec(text); f; f = following.exec(text)) {
      if (HEADING_LEVELS[f[1]] <= level) {
        stop = Math.min(stop, f.index)
        break
      }
    }
    ranges.push([m.index, stop])
  }
  // A nested excluded subsection makes overlapping ranges; removing the inner
  // one first would invalidate the outer one's indices, so coalesce first.
  const merged: [number, number][] = []
  for (const [start, stop] of ranges.sort(
    (a, b) => a[0] - b[0] || a[1] - b[1]
  )) {
    const last = merged.at(-1)
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], stop)
    } else {
      merged.push([start, stop])
    }
  }
  for (const [start, stop] of merged.reverse()) {
    text = text.slice(0, start) + ' ' + text.slice(stop)
  }
  return text
}

/**
 * Measures the abstract and key points before they are folded away: AGU limits
 * both independently of the PU total.
 */
function extractManuscriptParts(
  body: string
): [number | null, string[] | null] {
  let abstractWords: number | null = null
  const abstract = /\\begin\{abstract\}(.*?)\\end\{abstract\}/s.exec(body)
  if (abstract) {
    let text = abstract[1]
    for (const environment of PLS_ENVIRONMENTS) {
      text = removeEnvironment(text, environment)
    }
    text = keepArgOfCommand(text, ['textbf', 'textit', 'emph'])
    text = text.replace(/\\[A-Za-z@]+\*?/g, ' ')
    abstractWords = countTokens(text.replaceAll('{', ' ').replaceAll('}', ' '))
  }
  let keyPoints: string[] | null = null
  const points = /\\begin\{keypoints\}(.*?)\\end\{keypoints\}/s.exec(body)
  if (points) {
    keyPoints = points[1]
      .split(/\\item\b/)
      .slice(1)
      .filter(item => item.trim())
      .map(item => item.split(/\s+/).filter(Boolean).join(' '))
  }
  return [abstractWords, keyPoints]
}

function stripExcludedStructures(text: string, includePls = false) {
  for (const environment of EXCLUDED_ENVIRONMENTS) {
    text = removeEnvironment(text, environment)
  }
  if (!includePls) {
    for (const environment of PLS_ENVIRONMENTS) {
      text = removeEnvironment(text, environment)
    }
  }
  const titles = EXCLUDED_SECTION_TITLES.filter(
    title => !(includePls && title === 'plain language summary')
  )
  return removeNamedSections(text, titles, includePls)
}

// ---------------------------------------------------------------------------
// LaTeX floats, mathematics and citations

function extractCaption(environmentBody: string) {
  const captions: string[] = []
  // \caption* is an unnumbered caption; its text still counts
  for (const m of environmentBody.matchAll(/\\caption\b\*?\s*/g)) {
    let j = m.index + m[0].length
    if (j < environmentBody.length && environmentBody[j] === '[') {
      const end = findBracket(environmentBody, j)
      if (end === null) continue
      j = end
    }
    while (j < environmentBody.length && isSpace(environmentBody[j])) j++
    if (j < environmentBody.length && environmentBody[j] === '{') {
      const end = matchBrace(environmentBody, j)
      if (end === null) continue
      captions.push(environmentBody.slice(j + 1, end - 1))
    }
  }
  return captions.join(' ')
}

const FLOAT_ENVS = [
  'figure',
  'table',
  'sidewaysfigure',
  'sidewaystable',
  'wrapfigure',
  'longtable',
]

function floatSource(text: string, includePls = false) {
  text = documentBody(stripComments(text))
  text = stripExcludedStructures(text, includePls)
  text = removeEnvironment(text, 'thebibliography')
  return removeEnvironment(text, 'references')
}

// A caption beginning "Figure S1"/"Table S2" belongs to supporting
// information, which is not a counted display element.
const SUPPLEMENTARY_CAPTION_RE = /^\s*(?:Figure|Fig\.?|Table)\s*S\d/i

const FIGURE_ENVS = ['figure', 'sidewaysfigure', 'wrapfigure']
const TABLE_ENVS = ['table', 'sidewaystable', 'longtable']

function* iterFloats(text: string, environments: string[]) {
  for (const environment of environments) {
    const env = escapeRegExp(environment)
    const pattern = new RegExp(
      `\\\\begin\\{${env}\\*?\\}(.*?)\\\\end\\{${env}\\*?\\}`,
      'gs'
    )
    for (const m of text.matchAll(pattern)) yield m[1]
  }
}

function countFloatKind(text: string, environments: string[]) {
  let count = 0
  for (const body of iterFloats(text, environments)) {
    if (SUPPLEMENTARY_CAPTION_RE.test(extractCaption(body))) continue
    count++
  }
  return count
}

function countFloats(text: string, includePls = false): [number, number] {
  text = floatSource(text, includePls)
  return [countFloatKind(text, FIGURE_ENVS), countFloatKind(text, TABLE_ENVS)]
}

function replaceFloatsWithCaptions(text: string) {
  for (const environment of FLOAT_ENVS) {
    const pattern = new RegExp(
      `\\\\begin\\{${environment}\\*?\\}(.*?)\\\\end\\{${environment}\\*?\\}`,
      'gs'
    )
    text = text.replace(
      pattern,
      (_m, body: string) => ' ' + extractCaption(body) + ' '
    )
  }
  return text
}

const citeRe = () =>
  new RegExp(
    `\\\\(?:${[...CITE_ROOTS].sort((a, b) => b.length - a.length).join('|')})\\*?(?![A-Za-z@])`,
    'g'
  )

function extractCiteCommands(text: string) {
  const commands: string[] = []
  for (const m of text.matchAll(citeRe())) {
    let j = m.index + m[0].length
    for (let n = 0; n < 2; n++) {
      let k = j
      while (k < text.length && ' \t'.includes(text[k])) k++
      if (k < text.length && text[k] === '[') {
        const end = findBracket(text, k)
        if (end === null) break
        j = end
      } else {
        break
      }
    }
    while (j < text.length && isSpace(text[j])) j++
    if (j < text.length && text[j] === '{') {
      const end = matchBrace(text, j)
      if (end !== null) j = end
    }
    commands.push(text.slice(m.index, j))
  }
  return commands.join(' ')
}

const NESTED_MATH_ENVS = [
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'smallmatrix',
  'cases',
  'array',
  'subarray',
  'aligned',
  'gathered',
  'split',
]

/**
 * Numbered rows of a multi-row display environment. Rows of a nested
 * pmatrix/cases/array are not separate equations.
 */
function mathRows(body: string) {
  for (const environment of NESTED_MATH_ENVS) {
    const env = escapeRegExp(environment)
    body = body.replace(
      new RegExp(`\\\\begin\\{${env}\\*?\\}.*?\\\\end\\{${env}\\*?\\}`, 'gs'),
      ' nestedmath '
    )
  }
  const rows = body.split(/(?<!\\)\\\\(?:\s*\[[^\]]*\])?/)
  return Math.max(1, rows.filter(row => /[A-Za-z0-9]/.test(row)).length)
}

/** Replaces math spans with placeholders; returns display and inline counts. */
function replaceMath(text: string, wordsPerEq = 1): [string, number, number] {
  const counts = { display: 0, inline: 0 }
  const token = (amount: number) => (' ' + MATH_PLACEHOLDER).repeat(amount)

  // Remove \\[4pt] row spacing first: \[ ... \] matching would otherwise
  // swallow everything up to the next real \].
  text = text.replace(ROW_SPACING_RE, ' ')

  for (const environment of DISPLAY_MATH_ENVS) {
    const pattern = new RegExp(
      `\\\\begin\\{${environment}\\*?\\}(.*?)\\\\end\\{${environment}\\*?\\}`,
      'gs'
    )
    text = text.replace(pattern, (whole: string, body: string) => {
      const amount = ROW_MATH_ENVS.has(environment) ? mathRows(body) : 1
      counts.display += amount
      return ' ' + extractCiteCommands(whole) + token(amount * wordsPerEq) + ' '
    })
  }

  text = text.replace(/\\\[.*?\\\]/gs, whole => {
    counts.display++
    return ' ' + extractCiteCommands(whole) + token(wordsPerEq) + ' '
  })
  text = text.replace(/\\\(.*?\\\)/gs, whole => {
    counts.inline++
    return ' ' + extractCiteCommands(whole) + token(wordsPerEq) + ' '
  })

  const out: string[] = []
  let i = 0
  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      out.push(text.slice(i, i + 2))
      i += 2
      continue
    }
    if (text[i] !== '$') {
      out.push(text[i])
      i++
      continue
    }
    const display = i + 1 < text.length && text[i + 1] === '$'
    const delimiter = display ? '$$' : '$'
    const start = i + delimiter.length
    let j = start
    while (j < text.length) {
      if (text[j] === '\\') {
        j += 2
        continue
      }
      if (text.startsWith(delimiter, j)) break
      j++
    }
    if (j >= text.length) {
      // An unmatched '$' would otherwise consume the rest of the manuscript
      // and report a confident, much-too-small count.
      parseProblem(
        "an unmatched '$' was found; it was treated as ordinary text " +
          'and the surrounding words were still counted'
      )
      out.push(' ')
      i++
      continue
    }
    const span = text.slice(start, j)
    i = Math.min(text.length, j + delimiter.length)
    counts[display ? 'display' : 'inline']++
    out.push(' ' + extractCiteCommands(span) + token(wordsPerEq) + ' ')
  }
  return [out.join(''), counts.display, counts.inline]
}

/** \bibitem[label]{key} pairs, from the document or a compiled .bbl. */
export function extractBibitemLabels(text: string): Record<string, string> {
  const labels: Record<string, string> = {}
  text = stripComments(text)
  for (const m of text.matchAll(/\\bibitem\s*/g)) {
    let j = m.index + m[0].length
    let label = ''
    if (j < text.length && text[j] === '[') {
      const end = findBracket(text, j)
      if (end === null) continue
      label = text.slice(j + 1, end - 1)
      j = end
    }
    while (j < text.length && isSpace(text[j])) j++
    if (j < text.length && text[j] === '{') {
      const end = matchBrace(text, j)
      if (end === null) continue
      const key = text.slice(j + 1, end - 1).trim()
      if (key && label) labels[key] = label
    }
  }
  return labels
}

// apacite hides the rendered words of a short citation inside macros;
// stripping them blindly undercounts the "(Smith et al., 2020)" AGU prints.
const APACITE_MACROS: [RegExp, string][] = [
  [/\\protect\b/g, ' '],
  [/\\BOthersPeriod\s*(?:\{[^}]*\})?/g, ' et al. '],
  [/\\BOthers\s*(?:\{[^}]*\})?/g, ' et al. '],
  [/\\BBA\s*(?:\{[^}]*\})?/g, ' & '],
  [/\\BCBL\s*(?:\{[^}]*\})?/g, ' , '],
  [/\\BCBT\s*(?:\{[^}]*\})?/g, ' , '],
]

// natbib/plainnat/agufull labels are short(year)full; only the part through
// the year is printed in the text.
const YEAR_GROUP_RE = /\(\s*\d{4}[a-z]?\s*\)/g

export function labelWordCount(label: string) {
  const citeauthoryear = /\\citeauthoryear\s*/.exec(label)
  if (citeauthoryear) {
    const args: string[] = []
    let j = citeauthoryear.index + citeauthoryear[0].length
    while (args.length < 3) {
      while (j < label.length && isSpace(label[j])) j++
      if (j >= label.length || label[j] !== '{') break
      const end = matchBrace(label, j)
      if (end === null) break
      args.push(label.slice(j + 1, end - 1))
      j = end
    }
    // apacite emits {full}{short}{year}; `named` emits {short}{year}
    if (args.length >= 3) {
      label = args[1] + ' ' + args[2]
    } else if (args.length === 2) {
      label = args[0] + ' ' + args[1]
    }
    for (const [pattern, replacement] of APACITE_MACROS) {
      label = label.replace(pattern, replacement)
    }
  } else {
    // Keep everything through the last year-shaped group, so a corporate
    // author "NOAA (National Oceanic...)(2020)" is not cut before its year.
    const years = [...label.matchAll(YEAR_GROUP_RE)]
    const year = years.at(-1)
    if (year) label = label.slice(0, year.index + year[0].length)
  }
  label = label.replaceAll('~', ' ')
  label = label.replace(/\\[A-Za-z@]+\*?/g, ' ')
  label = label.replace(/[{}()]/g, ' ')
  return Math.max(1, countTokens(label))
}

/**
 * Replaces citations with word tokens. Returns the text, the key count, the
 * resolved count, 0 (the low delta, kept for parity with agu_pu.py) and the
 * high delta: the point estimate already uses the lowest plausible cost.
 */
export function processCitations(
  text: string,
  wordsPerCite: number | null,
  labels: Record<string, string> = {}
): [string, number, number, number, number] {
  const out: string[] = []
  let pos = 0
  let totalKeys = 0
  let resolved = 0
  let highDelta = 0
  for (const m of text.matchAll(citeRe())) {
    if (m.index < pos) continue
    out.push(text.slice(pos, m.index))
    let j = m.index + m[0].length
    const notes: string[] = []
    for (let n = 0; n < 2; n++) {
      let k = j
      while (k < text.length && ' \t'.includes(text[k])) k++
      if (k < text.length && text[k] === '[') {
        const end = findBracket(text, k)
        if (end === null) break
        notes.push(text.slice(k + 1, end - 1))
        j = end
      } else {
        break
      }
    }
    while (j < text.length && isSpace(text[j])) j++
    let keys: string[] = []
    if (j < text.length && text[j] === '{') {
      const end = matchBrace(text, j)
      if (end === null) {
        out.push(m[0])
        pos = m.index + m[0].length
        continue
      }
      keys = text
        .slice(j + 1, end - 1)
        .split(',')
        .map(key => key.trim())
        .filter(Boolean)
      j = end
    }
    totalKeys += keys.length
    let point = 0
    for (const key of keys) {
      if (wordsPerCite !== null) {
        point += wordsPerCite
      } else if (key in labels) {
        point += labelWordCount(labels[key])
        resolved++
      } else {
        point += 2
        highDelta += 2
      }
    }
    // A note may itself contain a citation: \citep[see][and \citealp{z}]{a}.
    let noteText = notes.join(' ')
    if (noteText && /\\[A-Za-z@]*cite/i.test(noteText)) {
      const [inner, innerKeys, innerResolved, , innerHigh] = processCitations(
        noteText,
        wordsPerCite,
        labels
      )
      noteText = inner
      totalKeys += innerKeys
      resolved += innerResolved
      highDelta += innerHigh
    }
    out.push(' ' + noteText + ' ' + 'citetoken '.repeat(point))
    pos = j
  }
  out.push(text.slice(pos))
  return [out.join(''), totalKeys, resolved, 0, highDelta]
}

function removeReferences(text: string) {
  text = removeEnvironment(text, 'thebibliography')
  text = removeEnvironment(text, 'references')
  text = stripCommandWithArg(text, ['bibliography', 'bibliographystyle'])
  return stripCommandWithArg(text, ['printbibliography'], 0)
}

export type AnalyzeOptions = {
  includePls?: boolean
  wordsPerCite?: number | null
  wordsPerEq?: number
  labels?: Record<string, string>
}

export function analyzeLatex(
  text: string,
  {
    includePls = false,
    wordsPerCite = null,
    wordsPerEq = 1,
    labels = {},
  }: AnalyzeOptions = {}
): CountResult {
  if (wordsPerEq < 0) throw new Error('wordsPerEq must be non-negative')
  if (wordsPerCite !== null && wordsPerCite < 0) {
    throw new Error('wordsPerCite must be non-negative')
  }

  resetParseProblems()
  const raw = stripComments(text)
  const [figures, tables] = countFloats(raw, includePls)
  let body = documentBody(raw)
  const [abstractWords, keyPoints] = extractManuscriptParts(body)
  body = stripExcludedStructures(body, includePls)
  body = removeReferences(body)

  body = stripCommandWithArg(body, ['affiliation'], 2)
  body = stripCommandWithArg(body, ['correspondingauthor'], 2)
  body = stripCommandWithArg(body, ['keypoints'], 3)
  body = stripCommandWithArg(body, [
    'title',
    'authors',
    'author',
    'authoraddr',
    'thanks',
    'keywords',
    'date',
    'journalname',
    'runningtitle',
    'runningauthor',
    'authorrunninghead',
    'titlerunninghead',
    'note',
    'annote',
    'remove',
  ])
  // \affil is normally nested inside an already removed author command
  body = stripCommandWithArg(body, ['affil'], 1)

  body = replaceFloatsWithCaptions(body)
  // AGU excludes table text; a bare tabular outside a float would otherwise
  // leak its cells and column specification into the count.
  for (const environment of [
    'tabular',
    'tabularx',
    'tabulary',
    'longtable',
    'array',
  ]) {
    body = removeEnvironment(body, environment)
  }
  let displayEq: number, inlineEq: number
  ;[body, displayEq, inlineEq] = replaceMath(body, wordsPerEq)
  let citeKeys: number, resolved: number, lowDelta: number, highDelta: number
  ;[body, citeKeys, resolved, lowDelta, highDelta] = processCitations(
    body,
    wordsPerCite,
    labels
  )

  // \def\x{body} has no brace around the name, so strip it separately
  body = body.replace(/\\def\s*\\[A-Za-z@]+\s*(?:#\d)*\s*(?=\{)/g, ' \\relax ')
  body = stripCommandWithArg(body, ['relax'], 1)
  // \newcommand{\x}[1]{body} takes two brace groups
  body = stripCommandWithArg(
    body,
    ['newcommand', 'renewcommand', 'providecommand', 'DeclareRobustCommand'],
    2
  )
  body = stripCommandWithArg(body, [
    'ref',
    'eqref',
    'autoref',
    'nameref',
    'pageref',
    'cref',
    'Cref',
    'label',
    'includegraphics',
    'url',
    'nolinkurl',
    'path',
    'usepackage',
    'documentclass',
    'setcounter',
    'vspace',
    'hspace',
    'input',
    'include',
    'lstset',
    'graphicspath',
  ])
  // href: remove the URL but leave the second, visible argument
  body = stripCommandWithArg(body, ['href'], 1)
  // AGU permits footnotes only for affiliations and table notes, both
  // excluded, so footnote text is not counted prose
  body = stripCommandWithArg(body, ['footnote', 'footnotetext'])
  body = keepArgOfCommand(body, [
    'section',
    'subsection',
    'subsubsection',
    'paragraph',
    'textbf',
    'textit',
    'textrm',
    'textsc',
    'textsf',
    'texttt',
    'emph',
    'text',
    'mbox',
    'caption',
    'underline',
    'textsuperscript',
    'textsubscript',
    'so',
    'uline',
    'add',
  ])
  body = body.replace(/\\begin\{[^}]*\}/g, ' ')
  body = body.replace(/\\end\{[^}]*\}/g, ' ')
  body = body.replace(/\\item(?:\[[^\]]*\])?/g, ' ')
  body = body.replace(/\\acknowledg(?:e)?ments\b/gi, ' ')
  body = body.replace(/\\[A-Za-z@]+\*?/g, ' ')
  body = body.replace(/\\[^A-Za-z]/g, ' ')
  body = body.replaceAll('{', ' ').replaceAll('}', ' ').replaceAll('~', ' ')
  body = body.replaceAll('&', ' ')

  const words = countTokens(body)
  const warnings = drainParseProblems()
  const unresolved = wordsPerCite === null ? citeKeys - resolved : 0
  if (unresolved) {
    warnings.push(
      `${unresolved} citation key(s) could not be resolved from a .bbl; ` +
        'the upper word bound allows four words per key'
    )
  }
  if (/\\(?:if|newif|else|fi)\b/.test(raw)) {
    warnings.push('TeX conditionals were found and are not expanded')
  }
  if (wordsPerCite === 0 && citeKeys) {
    warnings.push(
      `--words-per-cite 0 excluded all ${citeKeys} citation(s); AGU ` +
        'counts in-text citations'
    )
  }
  if (raw.includes('�')) {
    warnings.push(
      'the file did not decode cleanly as UTF-8; the count may be ' +
        'unreliable (re-save the source as UTF-8)'
    )
  }

  return countResult({
    words,
    wordMin: words + lowDelta,
    wordMax: words + highDelta,
    figures,
    tables,
    sourceKind: 'LaTeX',
    confidence: warnings.length ? 'medium' : 'high',
    warnings,
    abstractWords,
    keyPoints,
    details: [
      `${displayEq + inlineEq} equations ` +
        `(${displayEq} display + ${inlineEq} inline) counted at ` +
        `${wordsPerEq} word(s) each`,
      `${citeKeys} citation key(s); ` +
        (wordsPerCite === null
          ? `${resolved} resolved from bibliography labels`
          : `counted at ${wordsPerCite} word(s) each by ` +
            '--words-per-cite (bibliography labels not consulted)'),
      'included: abstract, text, citations, acknowledgments, captions, appendices',
      'excluded: metadata, key points, PLS, table cells, Open Research, ' +
        'references, supporting information',
    ],
  })
}

/**
 * The project's root document with its \input files, citation labels from the
 * document and the compiled .bbl (output.bbl), then analyzeLatex.
 */
export function analyzeLatexFile(
  path: string,
  readFile: ReadFile,
  { bbl = '', ...options }: AnalyzeOptions & { bbl?: string } = {}
): CountResult {
  resetParseProblems()
  const raw = readTex(path, readFile)
  const labels = extractBibitemLabels(bbl ? raw + '\n' + bbl : raw)
  // analyzeLatex resets the log, so carry what reading raised across the call
  const earlier = drainParseProblems()
  const result = analyzeLatex(raw, { ...options, labels })
  for (const problem of earlier) {
    if (!result.warnings.includes(problem)) result.warnings.push(problem)
  }
  if (result.warnings.length) result.confidence = 'medium'
  return result
}

export type Verdict = 'within' | 'over' | 'uncertain'

/** status is agu_pu.py's text; verdict is the PU rule alone. */
export function statusFor(result: CountResult, journal: JournalTarget) {
  const { name, kind, limit } = JOURNALS[journal]
  let status: string
  let verdict: Verdict
  if (maxPu(result) <= limit) {
    verdict = 'within'
    status =
      kind === 'threshold'
        ? `AT OR BELOW ${limit}-PU threshold`
        : 'WITHIN limit'
  } else if (minPu(result) > limit) {
    verdict = 'over'
    status = kind === 'threshold' ? `ABOVE ${limit}-PU threshold` : 'OVER limit'
  } else {
    verdict = 'uncertain'
    status = 'UNCERTAIN - estimated range crosses the journal threshold'
  }
  // A Commentary can breach both rules at once
  const tooManyElements =
    journal === 'commentary' && result.figures + result.tables > 2
  if (tooManyElements) status += '; OVER display-element limit (maximum two)'
  return { name, status, verdict, tooManyElements }
}

/** AGU limits that are not measured in publication units. */
export function subLimitWarnings(result: CountResult, journal: JournalTarget) {
  const messages: string[] = []
  const limit = ABSTRACT_WORD_LIMITS[journal] ?? DEFAULT_ABSTRACT_WORD_LIMIT
  if (result.abstractWords !== null && result.abstractWords > limit) {
    messages.push(
      `abstract is ${formatNumber(result.abstractWords)} words; ` +
        `${JOURNALS[journal].name} allows at most ${limit}`
    )
  }
  if (result.keyPoints !== null) {
    if (result.keyPoints.length > MAX_KEY_POINTS) {
      messages.push(
        `${result.keyPoints.length} key points; AGU allows at most ${MAX_KEY_POINTS}`
      )
    }
    result.keyPoints.forEach((point, index) => {
      const length = [...point].length
      if (length > MAX_KEY_POINT_CHARACTERS) {
        messages.push(
          `key point ${index + 1} is ${length} characters; the limit ` +
            `is ${MAX_KEY_POINT_CHARACTERS}`
        )
      }
    })
  }
  return messages
}

/** The default target for a \journalname: GRL letters, reviews, else 25 PU. */
export function targetForJournal(journalName: string | null): JournalTarget {
  if (journalName === 'Geophysical Research Letters') return 'grl'
  if (journalName === 'Reviews of Geophysics') return 'review'
  return 'jgr'
}

/** The \journalname of a document, ignoring comments. */
export function journalNameOf(text: string) {
  const m = /\\journalname\s*\{([^}]*)\}/.exec(stripComments(text))
  return m ? m[1].trim() : null
}
