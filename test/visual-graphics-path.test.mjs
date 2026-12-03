import test from 'node:test'
import assert from 'node:assert/strict'
import { previewByPath } from '../upstream/services/web/frontend/js/features/file-tree/util/path.ts'

const tree = {
  _id: 'root',
  name: 'rootFolder',
  docs: [],
  fileRefs: [
    { _id: 'f1', name: 'diagram.SVG', hash: 'h_svg' },
    { _id: 'f2', name: 'scan.tiff', hash: 'h_tiff' },
    { _id: 'f3', name: 'legacy.ps', hash: 'h_ps' },
  ],
  folders: [
    {
      _id: 'dir1',
      name: 'figures',
      docs: [],
      fileRefs: [
        { _id: 'f4', name: 'source_mult_fact.eps', hash: 'h_eps' },
        { _id: 'f5', name: 'posterior.pdf', hash: 'h_pdf' },
        { _id: 'f6', name: 'radar.PNG', hash: 'h_png' },
        { _id: 'f7', name: 'metapost.mps', hash: 'h_mps' },
      ],
      folders: [],
    },
  ],
}

test('resolves explicit and extensionless LaTeX graphic formats case-insensitively', () => {
  assert.deepEqual(previewByPath(tree, 'p1', 'figures/source_mult_fact.eps'), {
    url: '/project/p1/blob/h_eps',
    extension: 'eps',
  })
  assert.deepEqual(previewByPath(tree, 'p1', 'figures/source_mult_fact'), {
    url: '/project/p1/blob/h_eps',
    extension: 'eps',
  })
  assert.deepEqual(previewByPath(tree, 'p1', './figures/radar'), {
    url: '/project/p1/blob/h_png',
    extension: 'PNG',
  })
  assert.deepEqual(previewByPath(tree, 'p1', 'figures/metapost'), {
    url: '/project/p1/blob/h_mps',
    extension: 'mps',
  })
  assert.deepEqual(previewByPath(tree, 'p1', 'scan'), {
    url: '/project/p1/blob/h_tiff',
    extension: 'tiff',
  })
  assert.deepEqual(previewByPath(tree, 'p1', 'legacy'), {
    url: '/project/p1/blob/h_ps',
    extension: 'ps',
  })
  assert.deepEqual(previewByPath(tree, 'p1', 'diagram'), {
    url: '/project/p1/blob/h_svg',
    extension: 'SVG',
  })
})

test('resolves images via graphicspath search directories', () => {
  assert.equal(previewByPath(tree, 'p1', 'source_mult_fact.eps'), null)
  assert.deepEqual(
    previewByPath(tree, 'p1', 'source_mult_fact.eps', ['figures/']),
    {
      url: '/project/p1/blob/h_eps',
      extension: 'eps',
    }
  )
  assert.deepEqual(previewByPath(tree, 'p1', 'posterior', ['./figures/']), {
    url: '/project/p1/blob/h_pdf',
    extension: 'pdf',
  })
})
