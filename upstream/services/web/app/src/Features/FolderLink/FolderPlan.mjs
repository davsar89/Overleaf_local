// @ts-check
/**
 * Desktop: what a reconcile of a project with its folder does (FolderLinkManager), as pure
 * functions with no imports, so the root `node --test` suite loads them directly.
 *
 * Each path has an entry on three sides: `base` (as both sides last agreed), `disk` and
 * `project`. An entry is { type: 'doc' | 'file' | 'dir', hash } (a doc's hash is of its text, a
 * file's is its git blob id, a folder's is ''). A side that differs from the base changed it.
 * When both changed, the disk wins: a save from another program is the later one (for a doc,
 * FolderLinkManager keeps the editor's edits that don't overlap it). A first link has an empty
 * base: what only one side holds goes to the other, and nothing is deleted.
 */

/**
 * Files LaTeX reads that the editor doesn't open as text: images, fonts and the data tables
 * pgfplots and figure exports bring in. Besides these the project holds its text files; data,
 * archives and build files stay in the folder only.
 */
export const LATEX_FILES = new Set(
  [
    'pdf png jpg jpeg gif bmp tif tiff eps ps svg mps', // images
    'otf ttf ttc pfb pfm afm tfm vf enc map fd', // fonts
    'csv dat tsv pgf pdf_tex', // tables, matplotlib and Inkscape exports
  ]
    .join(' ')
    .split(' ')
)

/**
 * @typedef {{ type: 'doc' | 'file' | 'dir', hash: string }} Entry
 * @typedef {Record<string, Entry>} Side
 * @typedef {{ to: 'project' | 'disk', op: 'put' | 'delete' | 'move', path: string,
 *   type: Entry['type'], from?: string }} Action
 */

/** @param {Entry | undefined} a @param {Entry | undefined} b */
export const same = (a, b) => a?.type === b?.type && a?.hash === b?.hash

/** @param {...Side} sides */
const pathsOf = (...sides) => new Set(sides.flatMap(side => Object.keys(side)))

/**
 * The actions that make both sides equal, in the order to apply them: new folders (outer
 * first), renames, files, deleted files, deleted folders (inner first).
 * @param {Side} base
 * @param {Side} disk
 * @param {Side} project
 * @returns {Action[]}
 */
export function plan(base, disk, project) {
  /** @type {Action[]} */
  const actions = []
  for (const path of pathsOf(base, disk, project)) {
    const [b, d, p] = [base[path], disk[path], project[path]]
    if (same(d, p)) continue
    // only the disk changed, or both did (the disk wins): the project follows the disk
    const to = !same(p, b) && same(d, b) ? 'disk' : 'project'
    const source = to === 'project' ? d : p
    actions.push(
      source
        ? { to, op: 'put', path, type: source.type }
        : { to, op: 'delete', path, type: /** @type {Entry} */ (d ?? p).type }
    )
  }
  return order(pairRenames(actions, base, disk, project))
}

/**
 * A file deleted at one path and new at another with the content the deleted one had, on the
 * same side, is a rename: the project keeps the entity (its history and open tab), the disk
 * renames the file. Only onto a free path.
 * @param {Action[]} actions
 * @param {Side} base
 * @param {Side} disk
 * @param {Side} project
 */
function pairRenames(actions, base, disk, project) {
  const paired = new Set()
  /** @type {Action[]} */
  const moves = []
  for (const put of actions) {
    const [from, into] =
      put.to === 'project' ? [disk, project] : [project, disk]
    if (put.op !== 'put' || put.type === 'dir' || into[put.path]) continue
    const gone = actions.find(
      del =>
        del.op === 'delete' &&
        del.to === put.to &&
        del.type !== 'dir' &&
        !paired.has(del) &&
        same(base[del.path], from[put.path])
    )
    if (!gone) continue
    paired.add(gone).add(put)
    moves.push({ ...put, op: 'move', from: gone.path })
  }
  return [...moves, ...actions.filter(action => !paired.has(action))]
}

/** @param {Action} action */
const rank = action =>
  action.op === 'move'
    ? 1
    : action.op === 'put'
      ? action.type === 'dir'
        ? 0
        : 2
      : action.type === 'dir'
        ? 4
        : 3

/** @param {Action[]} actions */
function order(actions) {
  const depth = (/** @type {Action} */ action) => action.path.split('/').length
  return actions.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 4 ? depth(b) - depth(a) : depth(a) - depth(b))
  )
}

/**
 * The base after a reconcile: the entry both sides held alike when listed, else the old base;
 * then for each applied action the entry both sides now descend from (null: deleted on both).
 * A rename keeps its old base entry at the new path, so edits made meanwhile on the other side
 * still count as edits.
 * @param {Side} base
 * @param {Side} disk
 * @param {Side} project
 * @param {Array<Action & { entry: Entry | null }>} done
 * @returns {Side}
 */
export function settle(base, disk, project, done) {
  /** @type {Side} */
  const next = {}
  for (const path of pathsOf(base, disk, project)) {
    const kept = same(disk[path], project[path]) ? disk[path] : base[path]
    if (kept) next[path] = kept
  }
  for (const { path, from, entry } of done) {
    if (from) delete next[from]
    if (entry) next[path] = entry
    else delete next[path]
  }
  return next
}
