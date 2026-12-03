/**
 * Abstract extraction, word/character counting, and LaTeX-to-plain-text
 * conversion for journal submission portals. Strictly read-only.
 *
 * Zero imports so the root `node --test` suite can load this file directly.
 */

export type PlainTextMode = 'ascii' | 'unicode'

export type CitationEntry = {
  author: string
  year: string
}

export type AbstractStats = {
  words: number
  charactersWithSpaces: number
  charactersWithoutSpaces: number
}

export type PlainAbstractResult = {
  plainText: string
  stats: AbstractStats
  warnings: string[]
}

const GREEK: Record<string, [string, string]> = {
  alpha: ['alpha', 'α'],
  beta: ['beta', 'β'],
  gamma: ['gamma', 'γ'],
  delta: ['delta', 'δ'],
  epsilon: ['epsilon', 'ε'],
  varepsilon: ['epsilon', 'ε'],
  zeta: ['zeta', 'ζ'],
  eta: ['eta', 'η'],
  theta: ['theta', 'θ'],
  vartheta: ['theta', 'θ'],
  iota: ['iota', 'ι'],
  kappa: ['kappa', 'κ'],
  lambda: ['lambda', 'λ'],
  mu: ['u', 'μ'],
  nu: ['nu', 'ν'],
  xi: ['xi', 'ξ'],
  pi: ['pi', 'π'],
  rho: ['rho', 'ρ'],
  sigma: ['sigma', 'σ'],
  tau: ['tau', 'τ'],
  upsilon: ['upsilon', 'υ'],
  phi: ['phi', 'φ'],
  varphi: ['phi', 'φ'],
  chi: ['chi', 'χ'],
  psi: ['psi', 'ψ'],
  omega: ['omega', 'ω'],
  Gamma: ['Gamma', 'Γ'],
  Delta: ['Delta', 'Δ'],
  Theta: ['Theta', 'Θ'],
  Lambda: ['Lambda', 'Λ'],
  Xi: ['Xi', 'Ξ'],
  Pi: ['Pi', 'Π'],
  Sigma: ['Sigma', 'Σ'],
  Phi: ['Phi', 'Φ'],
  Psi: ['Psi', 'Ψ'],
  Omega: ['Omega', 'Ω'],
}

const MATH_SYMBOLS: Record<string, [string, string]> = {
  approx: ['~', '≈'],
  sim: ['~', '∼'],
  simeq: ['~=', '≃'],
  equiv: ['==', '≡'],
  neq: ['!=', '≠'],
  ne: ['!=', '≠'],
  leq: ['<=', '≤'],
  le: ['<=', '≤'],
  geq: ['>=', '≥'],
  ge: ['>=', '≥'],
  lesssim: ['<=', '≲'],
  gtrsim: ['>=', '≳'],
  ll: ['<<', '≪'],
  gg: ['>>', '≫'],
  pm: ['+/-', '±'],
  mp: ['-/+', '∓'],
  times: ['x', '×'],
  cdot: ['*', '·'],
  div: ['/', '÷'],
  infty: ['infinity', '∞'],
  degree: [' deg', '°'],
  circ: [' deg', '°'],
  propto: ['~', '∝'],
  to: ['->', '→'],
  rightarrow: ['->', '→'],
  leftarrow: ['<-', '←'],
  leftrightarrow: ['<->', '↔'],
  Rightarrow: ['=>', '⇒'],
  partial: ['d', '∂'],
  nabla: ['grad', '∇'],
  langle: ['<', '⟨'],
  rangle: ['>', '⟩'],
  dots: ['...', '…'],
  ldots: ['...', '…'],
  cdots: ['...', '⋯'],
  quad: [' ', ' '],
  qquad: [' ', ' '],
}

const SUP_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
}

const SUB_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
}

const ACCENTS: Record<string, Record<string, string>> = {
  "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', n: 'ń', c: 'ć', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', Y: 'Ý' },
  '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', I: 'Ì', O: 'Ò', U: 'Ù' },
  '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û', A: 'Â', E: 'Ê', I: 'Î', O: 'Ô', U: 'Û' },
  '"': { a: 'ä', e: 'ë', i: 'ï', o: 'ö', u: 'ü', y: 'ÿ', A: 'Ä', E: 'Ë', I: 'Ï', O: 'Ö', U: 'Ü' },
  '~': { a: 'ã', n: 'ñ', o: 'õ', A: 'Ã', N: 'Ñ', O: 'Õ' },
  c: { c: 'ç', C: 'Ç', s: 'ş', S: 'Ş' },
  r: { a: 'å', A: 'Å' },
  v: { c: 'č', s: 'š', z: 'ž', r: 'ř', C: 'Č', S: 'Š', Z: 'Ž' },
}

const TEXT_WRAPPER_COMMANDS = new Set([
  'textbf',
  'textit',
  'emph',
  'textrm',
  'textsf',
  'texttt',
  'text',
  'mathrm',
  'mathbf',
  'mathit',
  'mathsf',
  'mathtt',
  'mathcal',
  'mathbb',
  'underline',
  'textsc',
  'textnormal',
  'mbox',
  'hbox',
  'textsuperscript',
  'textsubscript',
  'num',
  'unit',
  'si',
  'ce',
  'url',
  'nolinkurl',
])

const DROP_ARG_COMMANDS = new Set([
  'label',
  'vspace',
  'hspace',
  'phantom',
  'hphantom',
  'vphantom',
  'index',
  'glossary',
])

const CITE_COMMANDS = new Set([
  'citep',
  'Citep',
  'citet',
  'Citet',
  'cite',
  'citealp',
  'citealt',
  'citeauthor',
  'citeyear',
  'citeyearpar',
  'parencite',
  'textcite',
  'autocite',
  'citeA',
])

function stripComments(tex: string): string {
  return tex
    .split(/\r?\n/)
    .map(line => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%') {
          let bs = 0
          for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) bs++
          if (bs % 2 === 0) return line.slice(0, i)
        }
      }
      return line
    })
    .join('\n')
}

function matchDelim(s: string, openIdx: number, open: string, close: string): number {
  let depth = 0
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '\\') {
      i++
      continue
    }
    if (s[i] === open) depth++
    else if (s[i] === close && --depth === 0) return i + 1
  }
  return -1
}

function readBalanced(s: string, idx: number, open: string, close: string): [string, number] | null {
  let i = idx
  while (i < s.length && /\s/.test(s[i])) i++
  if (s[i] !== open) return null
  const end = matchDelim(s, i, open, close)
  if (end < 0) return null
  return [s.slice(i + 1, end - 1), end]
}

function expandInputs(
  path: string,
  readFile: (p: string) => string | null,
  seen = new Set<string>()
): string {
  if (seen.has(path)) return ''
  seen.add(path)
  const content = readFile(path)
  if (content == null) return ''
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  return stripComments(content).replace(
    /\\(?:input|include)\s*\{([^}]+)\}/g,
    (_, target: string) => {
      const clean = target.trim()
      const candidates = [clean, `${clean}.tex`, `${dir}${clean}`, `${dir}${clean}.tex`]
      for (const c of candidates) {
        if (readFile(c) != null) return expandInputs(c, readFile, seen)
      }
      return ''
    }
  )
}

export function extractAbstractLatex(
  mainPath: string,
  readFile: (path: string) => string | null
): string | null {
  const full = expandInputs(mainPath, readFile)
  if (!full) return null

  const envMatch = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(full)
  if (envMatch) {
    return envMatch[1]
      .replace(/\\begin\{plainlanguagesummary\}[\s\S]*?\\end\{plainlanguagesummary\}/gi, '')
      .trim()
  }

  const cmdMatch = /\\abstract\b/.exec(full)
  if (cmdMatch) {
    const arg = readBalanced(full, cmdMatch.index + cmdMatch[0].length, '{', '}')
    if (arg) return arg[0].trim()
  }
  return null
}

function cleanBibAuthor(raw: string): string {
  const clean = raw
    .replace(/~/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const authors = clean.split(/\s+and\s+/i).map(a => a.trim()).filter(Boolean)
  if (authors.length === 0) return ''
  const surname = (a: string) => {
    if (a.includes(',')) return a.split(',')[0].trim()
    const parts = a.split(/\s+/)
    return parts[parts.length - 1]
  }
  if (authors.length === 1) return surname(authors[0])
  if (authors.length === 2) return `${surname(authors[0])} and ${surname(authors[1])}`
  return `${surname(authors[0])} et al.`
}

export function parseCitationMap(
  bblText = '',
  bibTexts: string[] = []
): Map<string, CitationEntry> {
  const map = new Map<string, CitationEntry>()

  // 1. Parse .bib files first (fallback)
  for (const bib of bibTexts) {
    const entryRe = /@\w+\s*\{\s*([^,\s]+)\s*,/g
    let m: RegExpExecArray | null
    while ((m = entryRe.exec(bib)) !== null) {
      const key = m[1].trim()
      const end = matchDelim(bib, m.index + m[0].indexOf('{'), '{', '}')
      if (end < 0) continue
      const body = bib.slice(m.index + m[0].length, end - 1)
      const field = (name: string) => {
        const re = new RegExp(`\\b${name}\\s*=\\s*`, 'i')
        const fm = re.exec(body)
        if (!fm) return ''
        let i = fm.index + fm[0].length
        if (body[i] === '{') {
          const r = readBalanced(body, i, '{', '}')
          return r ? r[0] : ''
        }
        if (body[i] === '"') {
          const q = body.indexOf('"', i + 1)
          return q >= 0 ? body.slice(i + 1, q) : ''
        }
        const bare = /^[^\s,}]+/.exec(body.slice(i))
        return bare ? bare[0] : ''
      }
      const author = cleanBibAuthor(field('author') || field('editor'))
      const year = field('year').replace(/[^0-9a-z]/gi, '')
      if (author || year) map.set(key, { author, year })
    }
  }

  // 2. Parse .bbl (overrides .bib with compiled labels)
  const bibItemRe = /\\bibitem\s*/g
  let bm: RegExpExecArray | null
  while ((bm = bibItemRe.exec(bblText)) !== null) {
    let i = bm.index + bm[0].length
    let label = ''
    const opt = readBalanced(bblText, i, '[', ']')
    if (opt) {
      label = opt[0]
      i = opt[1]
    }
    const keyArg = readBalanced(bblText, i, '{', '}')
    if (!keyArg || !label) continue
    const key = keyArg[0].trim()
    const plainLabel = label
      .replace(/\\natexlab\{([^}]*)\}/g, '$1')
      .replace(/~/g, ' ')
      .replace(/[{}]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    const paren = /^(.*?)\((\d{4}[a-z]?)\)/.exec(plainLabel)
    if (paren) {
      map.set(key, { author: paren[1].trim(), year: paren[2] })
    } else {
      const comma = /^(.*?),\s*(\d{4}[a-z]?)$/.exec(plainLabel)
      if (comma) {
        map.set(key, { author: comma[1].trim(), year: comma[2] })
      } else {
        map.set(key, { author: plainLabel, year: '' })
      }
    }
  }

  return map
}

function formatCitation(
  cmd: string,
  keys: string[],
  pre: string,
  post: string,
  citations: Map<string, CitationEntry>,
  warnings: string[]
): string {
  const parts = keys.map(rawKey => {
    const key = rawKey.trim()
    const entry = citations.get(key)
    if (!entry) {
      const msg = `Unresolved citation: ${key}`
      if (!warnings.includes(msg)) warnings.push(msg)
      return key
    }
    const { author, year } = entry
    if (cmd === 'citeauthor') return author || key
    if (cmd === 'citeyear' || cmd === 'citeyearpar') return year || key
    if (cmd === 'citet' || cmd === 'Citet' || cmd === 'textcite' || cmd === 'citeA') {
      return year ? `${author} (${year})` : author
    }
    return year ? `${author}, ${year}` : author
  })

  const joined = parts.join('; ')
  const withNotes = [pre.trim(), joined, post.trim()].filter(Boolean).join(', ')
  if (
    cmd === 'citep' ||
    cmd === 'Citep' ||
    cmd === 'parencite' ||
    cmd === 'cite' ||
    cmd === 'autocite' ||
    cmd === 'citeyearpar'
  ) {
    return `(${withNotes})`
  }
  return withNotes
}

function toScript(text: string, map: Record<string, string>, fallbackPrefix: string, mode: PlainTextMode): string {
  const clean = text.trim()
  if (mode === 'unicode') {
    const chars = [...clean]
    if (chars.length > 0 && chars.every(ch => ch in map)) {
      return chars.map(ch => map[ch]).join('')
    }
  }
  if (fallbackPrefix === '_' && /^[0-9A-Za-z]+$/.test(clean)) {
    return clean
  }
  return `${fallbackPrefix}${clean}`
}

function convertMath(expr: string, mode: PlainTextMode): string {
  const idx = mode === 'unicode' ? 1 : 0
  let s = expr.trim()

  // \frac{a}{b} -> a/b, \sqrt{a} -> sqrt(a) / √a
  s = replaceCommandWithArgs(s, 'frac', 2, ([a, b]) => `${convertMath(a, mode)}/${convertMath(b, mode)}`)
  s = replaceCommandWithArgs(s, 'sqrt', 1, ([a]) =>
    mode === 'unicode' ? `√(${convertMath(a, mode)})` : `sqrt(${convertMath(a, mode)})`
  )
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '')

  // Unwrap text/font commands inside math
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|mathcal|mathbb|operatorname)\s*\{([^{}]*)\}/g, '$1')
  s = s.replace(/\\(?:rm|bf|it|sf|tt|cal)\b\s*/g, '')

  // Replace Greek and math symbol commands
  s = s.replace(/\\([A-Za-z]+)/g, (match, name: string) => {
    if (name in GREEK) return GREEK[name][idx]
    if (name in MATH_SYMBOLS) return MATH_SYMBOLS[name][idx]
    if (name === 'text' || name === 'mbox') return ''
    return name
  })
  s = s.replace(/\\[,;:! ]/g, ' ')

  // Superscripts & subscripts: ^{...}, ^x, _{...}, _x
  s = s.replace(/\^\{([^{}]*)\}/g, (_, inner: string) => toScript(inner, SUP_MAP, '^', mode))
  s = s.replace(/\^([0-9A-Za-z+-])/g, (_, ch: string) => toScript(ch, SUP_MAP, '^', mode))
  s = s.replace(/_\{([^{}]*)\}/g, (_, inner: string) => toScript(inner, SUB_MAP, '_', mode))
  s = s.replace(/_([0-9A-Za-z])/g, (_, ch: string) => toScript(ch, SUB_MAP, '_', mode))

  return s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim()
}

function replaceCommandWithArgs(
  input: string,
  cmd: string,
  argCount: number,
  replacer: (args: string[]) => string
): string {
  const re = new RegExp(`\\\\${cmd}\\b`, 'g')
  let out = ''
  let cursor = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(input)) !== null) {
    let pos = m.index + m[0].length
    const args: string[] = []
    let ok = true
    for (let k = 0; k < argCount; k++) {
      const r = readBalanced(input, pos, '{', '}')
      if (!r) {
        ok = false
        break
      }
      args.push(r[0])
      pos = r[1]
    }
    if (!ok) continue
    out += input.slice(cursor, m.index) + replacer(args)
    cursor = pos
    re.lastIndex = pos
  }
  return out + input.slice(cursor)
}

function replaceAccents(input: string): string {
  let s = input
  s = s.replace(/\\(['`^"~])\{?([A-Za-z])\}?/g, (m, acc: string, ch: string) => ACCENTS[acc]?.[ch] ?? ch)
  s = s.replace(/\\([crv])\{([A-Za-z])\}/g, (m, acc: string, ch: string) => ACCENTS[acc]?.[ch] ?? ch)
  s = s.replace(/\\aa\b/g, 'å').replace(/\\AA\b/g, 'Å').replace(/\\o\b/g, 'ø').replace(/\\O\b/g, 'Ø')
  return s
}

export function latexAbstractToPlainText(
  rawLatex: string,
  options: { mode?: PlainTextMode; citations?: Map<string, CitationEntry> } = {}
): PlainAbstractResult {
  const mode = options.mode ?? 'ascii'
  const citations = options.citations ?? new Map<string, CitationEntry>()
  const warnings: string[] = []

  let s = stripComments(rawLatex)

  // Resolve citations with optional [pre][post] arguments in a single pass
  if (/\\(?:cite|parencite|textcite|autocite)/i.test(s)) {
    let out = ''
    let i = 0
    while (i < s.length) {
      if (s[i] === '\\') {
        const cm = /^\\([A-Za-z]+)\*?/.exec(s.slice(i))
        if (cm && CITE_COMMANDS.has(cm[1])) {
          let pos = i + cm[0].length
          const opts: string[] = []
          for (let k = 0; k < 2; k++) {
            const opt = readBalanced(s, pos, '[', ']')
            if (!opt) break
            opts.push(opt[0])
            pos = opt[1]
          }
          const arg = readBalanced(s, pos, '{', '}')
          if (arg) {
            const pre = opts.length === 2 ? opts[0] : ''
            const post = opts.length === 2 ? opts[1] : (opts[0] ?? '')
            const keys = arg[0].split(',').filter(k => k.trim())
            out += formatCitation(cm[1], keys, pre, post, citations, warnings)
            i = arg[1]
            continue
          }
        }
      }
      out += s[i++]
    }
    s = out
  }

  for (const cmd of ['SI', 'qty']) {
    s = replaceCommandWithArgs(s, cmd, 2, ([val, unit]) => `${val} ${unit}`)
  }
  s = replaceCommandWithArgs(s, 'href', 2, ([, text]) => text)
  s = replaceCommandWithArgs(s, 'texorpdfstring', 2, ([, pdf]) => pdf)

  // Handle \ref / \eqref / \pageref
  for (const cmd of ['ref', 'eqref', 'pageref', 'autoref', 'cref', 'Cref']) {
    s = replaceCommandWithArgs(s, cmd, 1, ([target]) => {
      const msg = `Cross-reference left in abstract: \\${cmd}{${target}}`
      if (!warnings.includes(msg)) warnings.push(msg)
      return `[${target}]`
    })
  }

  // Convert LaTeX non-breaking spaces before inline math so ASCII `~` (~approx) stays intact
  s = s.replace(/(^|[^\\])~/g, '$1 ')

  // Convert inline math: \( ... \) and $ ... $
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_, expr: string) => convertMath(expr, mode))
  s = s.replace(/(^|[^\\])\$([^$]+)\$/g, (_, pre: string, expr: string) => `${pre}${convertMath(expr, mode)}`)

  // Drop non-text commands with arguments
  for (const cmd of DROP_ARG_COMMANDS) {
    s = replaceCommandWithArgs(s, cmd, 1, () => '')
  }

  // Unwrap formatting commands (repeat for nested wrappers like \textbf{\emph{...}})
  for (let pass = 0; pass < 4; pass++) {
    let changed = false
    for (const cmd of TEXT_WRAPPER_COMMANDS) {
      const next = replaceCommandWithArgs(s, cmd, 1, ([inner]) => {
        changed = true
        return inner
      })
      s = next
    }
    if (!changed) break
  }

  // Accents and escaped special characters
  s = replaceAccents(s)
  s = s
    .replace(/\\([%&$#_{}])/g, '$1')
    .replace(/\\textasciitilde\b/g, '~')
    .replace(/\\textbackslash\b/g, '\\')

  // Quotes and dashes
  s = s
    .replace(/``/g, '"')
    .replace(/''/g, '"')
    .replace(/---/g, mode === 'unicode' ? '—' : '--')
    .replace(/--/g, mode === 'unicode' ? '–' : '-')
    .replace(/\\(?:newline|par)\b/g, '\n\n')
    .replace(/\\\\(?:\[[^\]]*\])?/g, ' ')

  // Strip remaining bare LaTeX control words (e.g. \noindent, \rm, \centering)
  s = s.replace(/\\[A-Za-z@]+\*?/g, '')
  s = s.replace(/[{}]/g, '')

  // Normalize whitespace while preserving paragraph breaks
  const paragraphs = s
    .split(/\n\s*\n/)
    .map(p => p.replace(/\s+/g, ' ').replace(/\s+([,.;:?!])/g, '$1').trim())
    .filter(Boolean)
  const plainText = paragraphs.join('\n\n')

  return {
    plainText,
    stats: countAbstractStats(plainText),
    warnings,
  }
}

export function countAbstractStats(plainText: string): AbstractStats {
  const trimmed = plainText.trim()
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0
  const charactersWithSpaces = trimmed.length
  const charactersWithoutSpaces = trimmed.replace(/\s+/g, '').length
  return { words, charactersWithSpaces, charactersWithoutSpaces }
}
