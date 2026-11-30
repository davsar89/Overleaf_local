// Desktop: a LaTeX project's structure, read from its text. Which file is the main document,
// and the files each one pulls in (\input, \bibliography, \includegraphics …) in reading
// order. Pure: files are { path, content, mtime? } with / paths relative to the project root.
import { posix as Path } from 'node:path'

const TEX_FILE = /\.(tex|rtex|ltx|rnw)$/i
const GRAPHIC_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.eps',
  '.ps',
  '.svg',
  '.gif',
]

// the text without % comments (an escaped \% stays)
const uncommented = text => text.replace(/(^|[^\\])%.*$/gm, '$1')

// one pass, so references come out in reading order
const REFERENCE =
  /\\(?:(input|include|subfile)\s*\{([^}]*)\}|input\s+([^\s{}\\%]+)|(?:sub)?(?:import|inputfrom|includefrom)\*?\s*\{([^}]*)\}\s*\{([^}]*)\}|bibliography\s*\{([^}]*)\}|addbibresource\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}|includegraphics\s*\*?\s*(?:\[[^\]]*\])?\s*\{([^}]*)\})/g

/** The files a text refers to, in order: { kind: 'tex' | 'bib' | 'graphic', name, dir } */
export function references(text) {
  const refs = []
  for (const m of uncommented(text).matchAll(REFERENCE)) {
    const [, , tex, bare, dir, file, bibs, bib, graphic] = m
    if (tex != null || bare != null)
      refs.push({ kind: 'tex', name: tex ?? bare })
    else if (file != null) refs.push({ kind: 'tex', name: file, dir })
    else if (bibs != null) {
      for (const name of bibs.split(',')) refs.push({ kind: 'bib', name })
    } else if (bib != null) refs.push({ kind: 'bib', name: bib })
    else refs.push({ kind: 'graphic', name: graphic })
  }
  return refs
    .map(ref => ({ ...ref, name: ref.name.trim() }))
    .filter(ref => ref.name)
}

const EXTENSIONS = {
  tex: ['', '.tex'],
  bib: ['', '.bib'],
  graphic: ['', ...GRAPHIC_EXTENSIONS],
}

/**
 * The project path a reference names, or null. LaTeX looks relative to the main document's
 * folder; an included file's own folder (and \graphicspath) are tried too, since editors and
 * the import package resolve that way.
 */
export function resolveReference(paths, fromPath, ref, extraDirs = []) {
  const dirs = [
    Path.dirname(fromPath),
    '',
    ...(ref.dir != null
      ? [Path.join(Path.dirname(fromPath), ref.dir), ref.dir]
      : []),
    ...extraDirs,
  ]
  for (const dir of dirs) {
    for (const extension of EXTENSIONS[ref.kind]) {
      const path = Path.normalize(Path.join(dir, ref.name + extension))
      if (paths.has(path)) return path
    }
  }
  return null
}

// a folder of copies no longer in use: old/, v4_old/, archive/, backup/, obsolete/ ...
const ARCHIVE =
  /(?:^|[^a-z])(old|archived?|archives|backups?|bak|obsolete|deprecated|superseded|outdated|attic|trash|unused)(?:[^a-z]|$)/i
/** Whether a file lies in an archive folder: its documents are main only when no other is left. */
export const archived = path =>
  path
    .split('/')
    .slice(0, -1)
    .some(dir => ARCHIVE.test(dir))

const documentClass = text =>
  uncommented(text.slice(0, 30000))
    .match(/^\s*\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/m)?.[1]
    .trim()

/**
 * The paths that may be the main document, likeliest first (none when no .tex file has a
 * \documentclass). Documents in archive folders only when no other is left, declared or not.
 * Files another one includes, subfiles children and files pointing elsewhere with
 * "% !TEX root" are out; standalone figures only when nothing else is left, supplements only
 * when no manuscript is, and only the declared roots when there are some. The rest are scored:
 * looks like a full document (title, abstract, sections, bibliography), includes other files,
 * longer, a name like main/paper, the latest version (paper_v5 over paper_v4), shallow, newest.
 */
export function rankRootDocs(files) {
  const paths = new Set(files.map(file => file.path))
  const tex = files.filter(file => TEX_FILE.test(file.path))
  const all = tex.filter(file => documentClass(file.content) != null)
  if (all.length === 0) return []
  const current = all.filter(file => !archived(file.path))
  const withClass = current.length ? current : all

  const children = new Set()
  const rootTargets = new Set()
  const includeCount = new Map()
  for (const file of tex) {
    const magic = file.content.match(/^\s*%\s*!\s*TEX\s+root\s*=\s*(.+?)\s*$/im)
    const target =
      magic &&
      resolveReference(paths, file.path, { kind: 'tex', name: magic[1] })
    if (target && target !== file.path) {
      children.add(file.path)
      rootTargets.add(target)
    }
    let count = 0
    for (const ref of references(file.content)) {
      const path = ref.kind === 'tex' && resolveReference(paths, file.path, ref)
      if (path && path !== file.path) {
        children.add(path)
        count++
      }
    }
    includeCount.set(file.path, count)
  }
  // latexmk's own choice: @default_files = ('main.tex') in .latexmkrc
  const latexmkrc =
    files.find(file => file.path === '.latexmkrc')?.content || ''
  const defaults =
    latexmkrc.match(/@default_files\s*=\s*\(([^)]*)\)/)?.[1] || ''
  for (const [, name] of defaults.matchAll(/['"]([^'"]+)['"]/g)) {
    if (paths.has(name)) rootTargets.add(name)
  }

  let pool = withClass.filter(
    file =>
      !children.has(file.path) && documentClass(file.content) !== 'subfiles'
  )
  const full = pool.filter(file => documentClass(file.content) !== 'standalone')
  pool = full.length ? full : pool.length ? pool : withClass

  // An explicit root may intentionally be a supplement. Otherwise, its length
  // or modification time should not make it outrank the manuscript.
  const declared = withClass.filter(file => rootTargets.has(file.path))
  const manuscripts = pool.filter(file => {
    const title =
      uncommented(file.content).match(/\\title\s*\{([^}]*)\}/)?.[1] || ''
    return !(
      /(?:^|[^a-z])(supplement(?:ary)?|supporting[ _-]+(?:information|material))(?:[^a-z]|$)/i.test(
        Path.basename(file.path)
      ) ||
      /^agutexsi/i.test(documentClass(file.content)) ||
      /^\s*(supplement(?:ary)?\b|supporting\s+(information|material)\b)/i.test(
        title
      )
    )
  })
  pool = declared.length ? declared : manuscripts.length ? manuscripts : pool

  const mtimes = new Set(pool.map(file => file.mtime).filter(Boolean))
  const newest = mtimes.size > 1 ? Math.max(...mtimes) : null
  const depth = file => file.path.split('/').length - 1
  // the latest of several versions in the names: paper_v5 over paper_v4
  const version = file =>
    Number(Path.basename(file.path).match(/(?<![a-z])v(\d+)(?!\d)/i)?.[1])
  const versions = pool.map(version).filter(v => !Number.isNaN(v))
  const latest = new Set(versions).size > 1 ? Math.max(...versions) : null
  const score = file => {
    const text = uncommented(file.content)
    const has = regex => (regex.test(text) ? 1 : 0)
    const name = Path.basename(file.path).toLowerCase()
    return (
      (rootTargets.has(file.path) ? 20 : 0) +
      3 * has(/\\begin\s*\{document\}/) +
      has(/\\title\b/) +
      has(/\\maketitle\b/) +
      has(/\\[Aa]uthor\b/) + // Copernicus: \Author
      has(/\\begin\s*\{abstract\}/) +
      has(/\\(section|chapter)\b/) +
      has(/\\(bibliography|printbibliography|addbibresource)\b/) +
      0.5 * Math.min(includeCount.get(file.path), 10) +
      Math.log2(1 + file.content.length / 1000) +
      // words in the name: paper_v2, response-letter, figure1 (not discovery, notable)
      (/^(main|paper|manuscript|article|thesis|report|ms)(?![a-z])/.test(name)
        ? 2
        : 0) -
      (/(?<![a-z])(test|example|sample|template|formula|equation|figure|tikz|table|plot|response|reply|rebuttal|letter|cover)/.test(
        name
      )
        ? 3
        : 0) -
      depth(file) +
      (latest != null && version(file) === latest ? 2 : 0) +
      (newest != null && file.mtime === newest ? 1 : 0)
    )
  }
  return pool
    .map(file => ({ file, score: score(file) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        depth(a.file) - depth(b.file) ||
        a.file.path.localeCompare(b.file.path)
    )
    .map(({ file }) => file.path)
}

/** The main document's path (rankRootDocs), or null. */
export const pickRootDoc = files => rankRootDocs(files)[0] ?? null

/**
 * Every path in the file tree's Auto order: the main document, then the .tex files it pulls in
 * (recursively, in reading order), its bibliography files, its figures in order of use, then
 * the other .tex files and everything else by name.
 */
export function fileTreeOrder(files, rootPath) {
  const paths = new Set(files.map(file => file.path))
  const contents = new Map(files.map(file => [file.path, file.content || '']))
  const tex = new Set()
  const bibs = new Set()
  const graphics = new Set()
  const graphicsDirs = []
  const visit = path => {
    tex.add(path)
    const text = contents.get(path) || ''
    for (const [, dirs] of uncommented(text).matchAll(
      /\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}/g
    )) {
      for (const [, dir] of dirs.matchAll(/\{([^}]*)\}/g)) {
        graphicsDirs.push(Path.join(Path.dirname(rootPath), dir))
      }
    }
    for (const ref of references(text)) {
      const found = resolveReference(
        paths,
        path,
        ref,
        ref.kind === 'graphic' ? graphicsDirs : []
      )
      if (found && ref.kind === 'tex' && !tex.has(found)) visit(found)
      else if (found && ref.kind === 'bib') bibs.add(found)
      else if (found && ref.kind === 'graphic') graphics.add(found)
    }
  }
  if (paths.has(rootPath)) visit(rootPath)
  const rest = [...paths].sort((a, b) => a.localeCompare(b))
  return [
    ...new Set([
      ...tex,
      ...bibs,
      ...graphics,
      ...rest.filter(path => TEX_FILE.test(path)),
      ...rest,
    ]),
  ]
}
