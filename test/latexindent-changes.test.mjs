import test from 'node:test'
import assert from 'node:assert/strict'
import {dedent,indentLines,formatChanges} from '../upstream/services/web/frontend/js/features/source-editor/utils/latexindent-changes.ts'

// Applies changes the way CodeMirror does: all positions refer to the original text.
const apply=(doc,changes)=>[...changes].reverse().reduce((text,c)=>text.slice(0,c.from)+c.insert+text.slice(c.to),doc)

test('re-indented lines become small changes that touch only whitespace', () => {
  const before='\\begin{itemize}\n\\item one\n  \\item two\n\\end{itemize}\n'
  const after='\\begin{itemize}\n    \\item one\n    \\item two\n\\end{itemize}\n'
  const changes=formatChanges(0,before,after)
  assert.deepEqual(changes,[{from:16,to:16,insert:'    '},{from:28,to:28,insert:'  '}])
  assert.equal(apply(before,changes),after)
  for(const c of changes)assert.match(c.insert,/^\s*$/)
})

test('changes are placed at the offset of a formatted selection', () => {
  const doc='keep\n\\item a\n\\item b\nkeep'
  const before='\\item a\n\\item b',after='  \\item a\n  \\item b'
  const changes=formatChanges(5,before,after)
  assert.equal(apply(doc,changes),'keep\n  \\item a\n  \\item b\nkeep')
})

test('identical text gives no change; a changed line count gives one span', () => {
  assert.deepEqual(formatChanges(0,'a\nb','a\nb'),[])
  const before='a\n\n\n\nb\n',after='a\n\nb\n'
  const changes=formatChanges(0,before,after)
  assert.equal(changes.length,1)
  assert.equal(apply(before,changes),after)
  assert.equal(apply('x',formatChanges(0,'x','x\n')),'x\n') // only a final newline added
})

test('dedent and indentLines round-trip and leave blank lines alone', () => {
  const text='    \\item a\n\n      \\item b\n    \\item c'
  const {text:flat,indent}=dedent(text)
  assert.equal(indent,'    ')
  assert.equal(flat,'\\item a\n\n  \\item b\n\\item c')
  assert.equal(indentLines(flat,indent),text)
  assert.equal(dedent('\tx\n\t\ty').indent,'\t')
  assert.equal(dedent('  x\n\ty').indent,'') // mixed tabs and spaces share nothing
  assert.deepEqual(dedent(''),{text:'',indent:''})
})
