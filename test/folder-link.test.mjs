import test from 'node:test'
import assert from 'node:assert/strict'
import {
  plan,
  settle,
} from '../upstream/services/web/app/src/Features/FolderLink/FolderPlan.mjs'

// What a reconcile does with each path, from the base (as both sides last agreed), the disk and
// the project. The rule under test: a change on one side goes to the other; when both changed,
// the disk wins; renames keep the entity; a first link deletes nothing.
const doc = hash => ({ type: 'doc', hash })
const file = hash => ({ type: 'file', hash })
const dir = { type: 'dir', hash: '' }
const steps = actions =>
  actions.map(a => `${a.to} ${a.op} ${a.from ? `${a.from}->` : ''}${a.path}`)

test('a change on one side goes to the other; equal sides need nothing', () => {
  const base = { 'main.tex': doc('a'), 'fig.png': file('p') }
  assert.deepEqual(steps(plan(base, base, base)), [])
  assert.deepEqual(
    steps(plan(base, { ...base, 'main.tex': doc('b') }, base)),
    ['project put main.tex']
  )
  assert.deepEqual(
    steps(plan(base, base, { ...base, 'fig.png': file('q') })),
    ['disk put fig.png']
  )
  // the same edit on both sides
  const both = { ...base, 'main.tex': doc('b') }
  assert.deepEqual(steps(plan(base, both, both)), [])
})

test('when both sides changed, the disk wins', () => {
  const base = { 'main.tex': doc('a') }
  // both edited: the project takes the disk's (FolderLinkManager merges the editor's other edits)
  assert.deepEqual(
    steps(plan(base, { 'main.tex': doc('disk') }, { 'main.tex': doc('app') })),
    ['project put main.tex']
  )
  // deleted on disk, edited in the editor: deleted
  assert.deepEqual(steps(plan(base, {}, { 'main.tex': doc('app') })), [
    'project delete main.tex',
  ])
  // deleted in the editor, edited on disk: back in the project
  assert.deepEqual(steps(plan(base, { 'main.tex': doc('disk') }, {})), [
    'project put main.tex',
  ])
  // deleted in the editor, unchanged on disk: deleted on disk
  assert.deepEqual(steps(plan(base, base, {})), ['disk delete main.tex'])
})

test('a first link (no base) brings each side what only the other has, deleting nothing', () => {
  const disk = { 'main.tex': doc('a'), 'ref.bib': doc('r') }
  const project = { 'main.tex': doc('b'), 'notes.md': doc('n') }
  assert.deepEqual(steps(plan({}, disk, project)), [
    'project put main.tex', // on both, different: the disk's
    'project put ref.bib',
    'disk put notes.md',
  ])
})

test('a rename keeps the entity, and an edit made meanwhile on the other side survives', () => {
  const base = { 'old.tex': doc('a'), 'figs/x.png': file('p') }
  // renamed on disk (into a new folder) while the editor edited the file
  const disk = { new: dir, 'new/name.tex': doc('a'), 'figs/x.png': file('p') }
  const project = { 'old.tex': doc('edited'), 'figs/x.png': file('p') }
  const actions = plan(base, disk, project)
  assert.deepEqual(steps(actions), [
    'project put new', // the folder first
    'project move old.tex->new/name.tex',
  ])
  // after the move the project holds the edited text at the new path; the new base is the
  // renamed file's old content, so the next run sends the edit to the disk
  const done = actions.map(action => ({
    ...action,
    entry: action.from ? base[action.from] : dir,
  }))
  const next = settle(base, disk, project, done)
  assert.deepEqual(next['new/name.tex'], doc('a'))
  assert.equal(next['old.tex'], undefined)
  const after = { ...project, 'new/name.tex': doc('edited'), new: dir }
  delete after['old.tex']
  assert.deepEqual(steps(plan(next, disk, after)), [
    'disk put new/name.tex',
  ])
  // renamed in the editor: renamed on disk
  assert.deepEqual(
    steps(plan(base, base, { 'renamed.tex': doc('a'), 'figs/x.png': file('p') })),
    ['disk move old.tex->renamed.tex']
  )
})

test('a rename is only paired onto a free path, and never for folders', () => {
  const base = { 'a.tex': doc('x'), 'b.tex': doc('y') }
  // a.tex's content written over b.tex on disk, a.tex deleted: b.tex is an edit, not a rename
  assert.deepEqual(steps(plan(base, { 'b.tex': doc('x') }, base)), [
    'project put b.tex',
    'project delete a.tex',
  ])
})

test('folders are created outer first and deleted inner first, after the files', () => {
  const base = { a: dir, 'a/b': dir, 'a/b/c.tex': doc('c') }
  const project = { x: dir, 'x/y': dir, 'x/y/z.tex': doc('z'), ...base }
  assert.deepEqual(steps(plan(base, base, project)), [
    'disk put x',
    'disk put x/y',
    'disk put x/y/z.tex',
  ])
  assert.deepEqual(steps(plan(base, {}, base)), [
    'project delete a/b/c.tex',
    'project delete a/b',
    'project delete a',
  ])
})

test('settle: agreed entries become the base; a skipped action keeps the old one', () => {
  const base = { 'a.tex': doc('1'), 'b.tex': doc('1'), 'c.tex': doc('1') }
  const disk = { 'a.tex': doc('2'), 'b.tex': doc('2'), 'c.tex': doc('1') }
  const project = { 'a.tex': doc('2'), 'b.tex': doc('1') }
  const done = [
    { to: 'disk', op: 'delete', path: 'c.tex', type: 'doc', entry: null },
  ]
  // a.tex: both hold 2; b.tex: its put was skipped (a save landed meanwhile), still 1
  assert.deepEqual(settle(base, disk, project, done), {
    'a.tex': doc('2'),
    'b.tex': doc('1'),
  })
})
