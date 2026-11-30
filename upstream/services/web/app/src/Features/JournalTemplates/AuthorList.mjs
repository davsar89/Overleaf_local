// @ts-check
/**
 * The authors and affiliations of a main document, in the form its class uses:
 * - agu: agujournal2019's \authors{A\affil{1}, B\affil{1,2}, and C\affil{2}},
 *   \affiliation{n}{..} and \correspondingauthor{name}{email};
 * - copernicus: \Author[1,2][email]{Given}{Family} and \affil[n]{..}, with
 *   \deceased and \equalcontrib, which count authors by position;
 * - authblk: an article's \author[1,2]{Name} and \affil[n]{..};
 * - superscript: the one \author{A\affil{1} and B\affil{2}\\
 *   \textsuperscript{1}Place} that the switch from AGU writes.
 * Any other article \author is 'freeform': read by the converter
 * (freeFormAuthors) and written as authblk.
 *
 * Affiliation numbers are not stored: rendering numbers the affiliations by
 * first use, walking the authors in order, and drops the unused ones. Reading
 * keeps names and notes as written, so rendering an unedited list gives the
 * same text back. Only such a block is "locked": the editor refuses hand edits
 * there (author-guard.ts) and Tools > Authors and affiliations edits it.
 *
 * Pure, importing only LatexScan.mjs: the controller, the converter, the
 * editor and the root `node --test` suite load it.
 */
import {
  beginDocument,
  clean,
  codeView,
  cut,
  findCommands,
  insertLinesAfter,
  insertLinesBefore,
  lineStart,
  loadedPackages,
  splitTopLevel,
} from './LatexScan.mjs'

/**
 * @typedef {'agu'|'copernicus'|'authblk'|'superscript'} Format
 * @typedef {{
 *   name: string[],
 *   notes: string,
 *   affiliations: number[],
 *   email: string,
 *   emailNote: string,
 *   deceased?: string,
 *   equal?: number,
 * }} Author
 *   name: [full name], or [given, family] for Copernicus, as written.
 *   notes: what follows the name, as written: \thanks{Present address: ..},
 *   or Copernicus' (prefix)(suffix).
 *   affiliations: indices into the list's affiliations.
 *   email: set for a corresponding author; emailNote: how the document gives
 *   it (\thanks{Corresponding author: ..} or \correspondingauthor{..}{..}),
 *   kept while the email stays.
 *   deceased: Copernicus \deceased's date ('' without one); absent when alive.
 *   equal: Copernicus \equalcontrib's group, the same number for each member.
 * @typedef {{authors: Author[], affiliations: string[]}} AuthorList
 * @typedef {ReturnType<typeof findCommands>[number]} Command
 */

export const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
/**
 * A \thanks naming a corresponding author: "Corresponding author: [Name, ]email",
 * the email plain or in \texttt, \url or \href{mailto:..}. Groups: 1 the name,
 * 2 the email.
 */
export const CORRESPONDING_NOTE = new RegExp(
  String.raw`^\s*Corresponding author[:,]\s*(?:([^]*?),\s*)?(?:\\(?:texttt|url)\s*\{|\\href\s*\{\s*mailto:[^}]*\}\s*\{)?\s*(${EMAIL.source})\s*\}?\s*$`
)

/** A template's placeholder such as "=list all authors here=". */
export const unfilled = (/** @type {string} */ s) => /^=[^=\n]*=$/.test(clean(s))

/** AGU's style: "A", "A and B", "A, B, and C". */
export function joinNames(/** @type {string[]} */ names) {
  if (names.length < 3) return names.join(' and ')
  return names.slice(0, -1).join(', ') + ', and ' + names.at(-1)
}

const inComment = (/** @type {string} */ text, /** @type {number} */ i) =>
  /(?:^|[^\\])(?:\\\\)*%/.test(text.slice(lineStart(text, i), i))

/**
 * Where the title part of a document ends: at its abstract, else at the first
 * \section of the body, else at the end. Every format puts its authors there,
 * and scanning only that part keeps the editor's check fast.
 */
export function headEnd(/** @type {string} */ text) {
  for (const m of text.matchAll(/\\begin\s*\{abstract\}/g))
    if (!inComment(text, m.index)) return m.index
  const body = /^[ \t]*\\begin\s*\{document\}/m.exec(text)
  if (body) {
    const section = /^[ \t]*\\section(?![A-Za-z@])/gm
    section.lastIndex = body.index
    const m = section.exec(text)
    if (m) return m.index
  }
  return text.length
}

/** The text of a command's k-th brace argument, as written. */
const arg = (
  /** @type {string} */ text,
  /** @type {Command} */ c,
  /** @type {number} */ k
) => text.slice(...c.spans[c.optional.length + k])

/** The text of a command's k-th optional argument, as written. */
const opt = (
  /** @type {string} */ text,
  /** @type {Command} */ c,
  /** @type {number} */ k
) => (k < c.optional.length ? text.slice(...c.spans[k]) : '')

const marksOf = (/** @type {string} */ s) =>
  s
    .split(',')
    .map(mark => mark.trim())
    .filter(Boolean)

/**
 * A name entry as written: the name, then its AGU-style \affil marks and the
 * \thanks notes, one of which may name it as corresponding author.
 * @param {string} entry
 */
export function parseName(entry) {
  const found = findCommands(codeView(entry), 'affil|thanks', { optionals: 0 })
  const name = entry.slice(0, found[0]?.start ?? entry.length)
  /** @type {string[]} */
  const marks = []
  let notes = ''
  let email = ''
  let emailNote = ''
  let last = name.length
  for (const c of found) {
    notes += entry.slice(last, c.start)
    const whole = entry.slice(c.start, c.end)
    const corresponding = !email && CORRESPONDING_NOTE.exec(c.args[0])
    if (entry.startsWith('\\affil', c.start)) marks.push(...marksOf(c.args[0]))
    else if (corresponding) {
      email = corresponding[2]
      emailNote = whole
    } else notes += whole
    last = c.end
  }
  notes += entry.slice(last)
  return { name, marks, notes, email, emailNote }
}

/** Without LaTeX commands, braces, accents, case and extra spaces, to match names. */
const fold = (/** @type {string} */ s) =>
  s
    .replace(/\\[A-Za-z@]+\s*/g, '')
    .replace(/[{}~]/g, ' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/**
 * The author format of the head of a document's code, or null for another class.
 * @param {string} code
 * @returns {Format | 'freeform' | null}
 */
function formatOf(code) {
  const documentClass = findCommands(code, 'documentclass')[0]?.args[0].trim()
  if (documentClass === 'agujournal2019' || documentClass === 'agujournal')
    return 'agu'
  if (documentClass === 'copernicus') return 'copernicus'
  if (documentClass !== 'article') return null
  if (loadedPackages(code).has('authblk')) return 'authblk'
  const authors = findCommands(code, 'author')
  // every line after the names is "\textsuperscript{n}Place"
  if (
    authors.length === 1 &&
    /\\providecommand\s*\{\\affil\}/.test(code) &&
    splitTopLevel(authors[0].args[0], 'newline')
      .slice(1)
      .every(line => /^\\textsuperscript\{[^}]*\}/.test(line))
  )
    return 'superscript'
  return 'freeform'
}

const COMMANDS = {
  agu: [
    ['authors', {}],
    ['affiliation', { args: 2 }],
    ['correspondingauthor', { args: 2 }],
  ],
  copernicus: [
    ['Author', { args: 2, optionals: 2 }],
    ['affil', {}],
    ['deceased', {}],
    ['equalcontrib', { optionals: 0 }],
  ],
  authblk: [
    ['author', {}],
    ['affil', {}],
  ],
  superscript: [['author', {}]],
  freeform: [['author', {}]],
}

/**
 * The document's author format and author commands (in its head), by name.
 * @param {string} text
 */
function locate(text) {
  const end = headEnd(text)
  const code = codeView(text.slice(0, end))
  const format = formatOf(code)
  /** @type {Record<string, Command[]>} */
  const byName = {}
  for (const [name, shape] of format ? COMMANDS[format] : [])
    byName[/** @type {string} */ (name)] = findCommands(
      code,
      /** @type {string} */ (name),
      /** @type {object} */ (shape)
    )
  const commands = Object.values(byName)
    .flat()
    .sort((a, b) => a.start - b.start)
  return { format, code, byName, commands, headEnd: end }
}

/**
 * Affiliations by id, in the order the document lists them; placeholders
 * are left out.
 * @param {[string, string][]} entries id and text
 */
function affiliationTable(entries) {
  const filled = entries.filter(([, place]) => !unfilled(place))
  return {
    affiliations: filled.map(([, place]) => place),
    indexOf: (/** @type {string[]} */ marks) =>
      marks
        .map(mark => filled.findIndex(([id]) => id === mark))
        .filter(i => i !== -1),
  }
}

/** @type {Record<Format, (text: string, byName: Record<string, Command[]>) => {list: AuthorList, unmatched: {name: string, email: string}[]}>} */
const READ = {
  agu(text, byName) {
    const { affiliations, indexOf } = affiliationTable(
      byName.affiliation.map(c => [clean(c.args[0]), arg(text, c, 1)])
    )
    const list = byName.authors[0]
      ? splitTopLevel(arg(text, byName.authors[0], 0), 'authors')
      : []
    /** @type {Author[]} */
    const authors = list
      .filter(entry => !unfilled(entry))
      .map(entry => {
        const { name, marks, notes, email, emailNote } = parseName(entry)
        return {
          name: [name],
          notes,
          affiliations: indexOf(marks),
          email,
          emailNote,
        }
      })
    const unmatched = []
    for (const c of byName.correspondingauthor) {
      if (unfilled(c.args[0]) && unfilled(c.args[1])) continue
      const named = fold(c.args[0])
      const family = named.split(' ').at(-1)
      const author =
        authors.find(a => fold(a.name[0]) === named) ??
        authors.find(a => fold(a.name[0]).split(' ').at(-1) === family)
      if (author && !author.email) {
        author.email = arg(text, c, 1)
        author.emailNote = text.slice(c.start, c.end)
      } else unmatched.push({ name: clean(c.args[0]), email: clean(c.args[1]) })
    }
    return { list: { authors, affiliations }, unmatched }
  },

  copernicus(text, byName) {
    const { affiliations, indexOf } = affiliationTable(
      byName.affil.map(c => [c.optional[0]?.trim() ?? '', arg(text, c, 0)])
    )
    /** @type {Author[]} */
    const authors = byName.Author.map(c => {
      // what lies between the [..] options and {Given}: (prefix)(suffix)
      const options = c.optional.length
        ? c.spans[c.optional.length - 1][1] + 1
        : c.start + (/^\\Author\*?/.exec(text.slice(c.start))?.[0].length ?? 0)
      return {
        name: [arg(text, c, 0), arg(text, c, 1)],
        notes: text.slice(options, c.spans[c.optional.length][0] - 1),
        affiliations: indexOf(marksOf(c.optional[0] ?? '')),
        email: opt(text, c, 1),
        emailNote: '',
      }
    })
    for (const c of byName.deceased) {
      const author = authors[Number(clean(c.args[0])) - 1]
      if (author) author.deceased = opt(text, c, 0)
    }
    byName.equalcontrib.forEach((c, group) => {
      for (const mark of marksOf(c.args[0])) {
        const author = authors[Number(mark) - 1]
        if (author) author.equal = group
      }
    })
    return {
      list: {
        authors: authors.filter(a => !a.name.every(n => !n.trim() || unfilled(n))),
        affiliations,
      },
      unmatched: [],
    }
  },

  authblk(text, byName) {
    const { affiliations, indexOf } = affiliationTable(
      byName.affil.map(c => [c.optional[0]?.trim() ?? '', arg(text, c, 0)])
    )
    const authors = byName.author.map(c => {
      const { name, marks, notes, email, emailNote } = parseName(
        arg(text, c, 0)
      )
      return {
        name: [name],
        // \affil marks inside the name are not authblk's: kept, so the block
        // does not render back the same and stays unlocked
        notes: marks.length ? `\\affil{${marks}}${notes}` : notes,
        affiliations: indexOf(marksOf(c.optional[0] ?? '')),
        email,
        emailNote,
      }
    })
    return { list: { authors, affiliations }, unmatched: [] }
  },

  superscript(text, byName) {
    const [names, ...places] = splitTopLevel(
      arg(text, byName.author[0], 0),
      'newline'
    )
    const { affiliations, indexOf } = affiliationTable(
      places.map(line => {
        const m = /^\\textsuperscript\{([^}]*)\}([^]*)$/.exec(line)
        return m ? [m[1].trim(), m[2]] : ['', line]
      })
    )
    const authors = splitTopLevel(names ?? '', 'authors').map(entry => {
      const { name, marks, notes, email, emailNote } = parseName(entry)
      return {
        name: [name],
        notes,
        affiliations: indexOf(marks),
        email,
        emailNote,
      }
    })
    return { list: { authors, affiliations }, unmatched: [] }
  },
}

/**
 * The list numbered for rendering: affiliations by first use, walking the
 * authors in order. `order` holds the used affiliations' indices in number
 * order, `marks` each author's numbers and `places` the used affiliations.
 * @param {AuthorList} list
 */
export function numberAffiliations(list) {
  /** @type {number[]} */
  const order = []
  for (const a of list.authors)
    for (const i of a.affiliations) if (!order.includes(i)) order.push(i)
  return {
    order,
    marks: list.authors.map(a =>
      [...new Set(a.affiliations.map(i => order.indexOf(i) + 1))].sort(
        (x, y) => x - y
      )
    ),
    places: order.map(i => list.affiliations[i]),
  }
}

const newNote = (/** @type {string} */ email) =>
  `\\thanks{Corresponding author: \\texttt{${email}}}`

/** An article's note for a corresponding author: the document's own while it holds the email. */
const articleNote = (/** @type {Author} */ a) =>
  !a.email
    ? ''
    : a.emailNote.startsWith('\\thanks') && a.emailNote.includes(a.email)
      ? a.emailNote
      : newNote(a.email)

/** @type {Record<Format, (list: AuthorList) => string>} */
const RENDER = {
  agu(list) {
    const { marks, places } = numberAffiliations(list)
    const lines = [
      `\\authors{${joinNames(
        list.authors.map(
          (a, k) =>
            a.name[0] +
            (marks[k].length ? `\\affil{${marks[k].join(',')}}` : '') +
            a.notes
        )
      )}}`,
    ]
    if (places.length)
      lines.push('', ...places.map((p, i) => `\\affiliation{${i + 1}}{${p}}`))
    const corresponding = list.authors.filter(a => a.email)
    if (corresponding.length)
      lines.push(
        '',
        ...corresponding.map(a =>
          a.emailNote.startsWith('\\correspondingauthor') &&
          a.emailNote.includes(a.email) &&
          a.emailNote.includes(a.name[0].trim())
            ? a.emailNote
            : `\\correspondingauthor{${a.name[0].trim()}}{${a.email}}`
        )
      )
    return lines.join('\n')
  },

  copernicus(list) {
    const { marks, places } = numberAffiliations(list)
    const lines = list.authors.map(
      (a, k) =>
        `\\Author[${marks[k].join(',')}]${a.email ? `[${a.email}]` : ''}${a.notes}{${a.name[0]}}{${a.name[1] ?? ''}}`
    )
    lines.push(...places.map((p, i) => `\\affil[${i + 1}]{${p}}`))
    list.authors.forEach((a, k) => {
      if (a.deceased != null)
        lines.push(`\\deceased${a.deceased ? `[${a.deceased}]` : ''}{${k + 1}}`)
    })
    // groups in the order of their first member; a group of one says nothing
    const groups = [
      ...new Set(list.authors.flatMap(a => (a.equal == null ? [] : [a.equal]))),
    ]
    for (const group of groups) {
      const members = list.authors.flatMap((a, k) =>
        a.equal === group ? [k + 1] : []
      )
      if (members.length > 1) lines.push(`\\equalcontrib{${members.join(',')}}`)
    }
    return lines.join('\n')
  },

  authblk(list) {
    const { marks, places } = numberAffiliations(list)
    return [
      ...list.authors.map(
        (a, k) =>
          `\\author${marks[k].length ? `[${marks[k].join(',')}]` : ''}{${a.name[0]}${a.notes}${articleNote(a)}}`
      ),
      ...places.map((p, i) => `\\affil[${i + 1}]{${p}}`),
    ].join('\n')
  },

  superscript(list) {
    const { marks, places } = numberAffiliations(list)
    const names = joinNames(
      list.authors.map(
        (a, k) =>
          a.name[0] +
          (marks[k].length ? `\\affil{${marks[k].join(',')}}` : '') +
          a.notes +
          articleNote(a)
      )
    )
    return `\\author{${[
      names,
      ...places.map((p, i) => `\\textsuperscript{${i + 1}}${p}`),
    ].join('\\\\\n')}}`
  },
}

/**
 * The document with its author block replaced by `list`, in the document's
 * format (a free-form article's becomes authblk). The block goes where the
 * first author command was; anything between the old commands stays, after
 * it. Without one, it goes after \title, else before \maketitle, else at the
 * start of the body (in the preamble for an article).
 * @param {string} text
 * @param {AuthorList} list
 */
export function renderAuthors(text, list) {
  const located = locate(text)
  if (!located.format) throw new Error('No author format for this class')
  return write(text, located, list)
}

/**
 * @param {string} text
 * @param {ReturnType<typeof locate>} located
 * @param {AuthorList} list
 */
function write(text, { format, code, commands }, list) {
  const target = format === 'freeform' ? 'authblk' : format
  if (!target) throw new Error('No author format for this class')
  const block = RENDER[target](list)
  if (commands.length) {
    const [first] = commands
    const together = commands.every(
      (c, i) => i === 0 || !text.slice(commands[i - 1].end, c.start).trim()
    )
    if (together)
      text = text.slice(0, first.start) + block + text.slice(commands[commands.length - 1].end)
    else {
      for (const c of commands.slice(1).reverse()) text = cut(text, c.start, c.end)
      text = text.slice(0, first.start) + block + text.slice(first.end)
    }
  } else {
    const title = findCommands(code, 'title')[0]
    const make = findCommands(code, 'maketitle', { args: 0, optionals: 0 })[0]
    const body = beginDocument(code)
    text = title
      ? insertLinesAfter(text, title.end - 1, ['', block])
      : make
        ? insertLinesBefore(text, make.start, [block, ''])
        : target === 'authblk'
          ? insertLinesBefore(text, body, [block])
          : insertLinesAfter(text, body, [block])
  }
  if (target === 'authblk' && format === 'freeform') {
    // authblk defines \affil; the AGU switch's \providecommand would clash
    for (const c of findCommands(codeView(text), 'providecommand').reverse())
      if (c.args[0] === '\\affil') {
        const rest = /^\s*\[1\]\s*\{\\textsuperscript\{#1\}\}/.exec(
          text.slice(c.end)
        )
        if (rest) text = cut(text, c.start, c.end + rest[0].length)
      }
    // loaded before the block uses it: after the packages above it
    const all = codeView(text)
    const at = text.indexOf(block)
    if (!loadedPackages(all).has('authblk')) {
      const last = findCommands(
        all.slice(0, Math.min(at, beginDocument(all))),
        'usepackage|RequirePackage'
      ).at(-1)
      text = last
        ? insertLinesAfter(text, last.end - 1, ['\\usepackage{authblk}'])
        : insertLinesBefore(text, Math.min(at, beginDocument(all)), [
            '\\usepackage{authblk}',
          ])
    }
  }
  if (target === 'copernicus' && list.authors.some(a => a.email)) {
    // the corresponding author's email is in \Author now
    for (const c of findCommands(codeView(text), 'correspondence').reverse())
      if (unfilled(c.args[0])) text = cut(text, c.start, c.end)
  }
  return text
}

/**
 * The document's author list, where its block is ([start, end)) and whether
 * that block is locked: rendering the list unchanged gives the same text.
 * `list` is null for a free-form article (see the converter's
 * freeFormAuthors), and the whole result is null for a class without a format.
 * @param {string} text
 */
export function readAuthors(text) {
  const located = locate(text)
  const { format, commands } = located
  if (!format) return null
  const { list, unmatched } =
    format === 'freeform'
      ? { list: null, unmatched: [] }
      : READ[format](text, located.byName)
  const start = commands[0]?.start ?? -1
  const end = commands.at(-1)?.end ?? -1
  return {
    format,
    list,
    unmatched,
    start,
    end,
    block: commands.length ? text.slice(start, end) : '',
    headEnd: located.headEnd,
    locked:
      list != null && commands.length > 0 && write(text, located, list) === text,
  }
}

/**
 * An author with a new name or email. A note that gives the old one gives the
 * new one; a note without the old email is written again.
 * @param {Author} author
 * @param {{name?: string[], email?: string}} change
 * @returns {Author}
 */
export function editAuthor(author, { name = author.name, email = author.email }) {
  let note = author.emailNote
  name.forEach((part, k) => {
    const old = author.name[k]?.trim()
    if (old && part.trim() !== old) note = note.split(old).join(part.trim())
  })
  if (email !== author.email)
    note = author.email && email && note.includes(author.email)
      ? note.split(author.email).join(email)
      : ''
  return { ...author, name, email, emailNote: note }
}

/**
 * Why `list` cannot be written in `format`, or null. Every author needs a name
 * (Copernicus: at least the family name) and an affiliation: the journals ask
 * for one, and authblk would give an author without marks the next \affil.
 * @param {AuthorList} list
 * @param {Format | 'freeform'} format
 */
export function listProblem(list, format) {
  if (!list.authors.length) return 'Add at least one author.'
  const parts = format === 'copernicus' ? 2 : 1
  for (const [k, author] of list.authors.entries()) {
    const who = author.name.join(' ').trim() || `Author ${k + 1}`
    if (author.name.length !== parts || !author.name[parts - 1].trim())
      return `Author ${k + 1} needs a ${parts === 2 ? 'family name' : 'name'}.`
    if (!author.affiliations.length) return `${who} needs an affiliation.`
    if (author.affiliations.some(i => !list.affiliations[i]?.trim()))
      return `An affiliation of ${who} is empty.`
    if (author.email && !new RegExp(`^${EMAIL.source}$`).test(author.email))
      return `The email address of ${who} is not valid.`
  }
  return null
}
