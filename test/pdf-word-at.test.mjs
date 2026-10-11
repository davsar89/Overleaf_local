import test from 'node:test'
import assert from 'node:assert/strict'
import {wordAt} from '../upstream/services/web/frontend/js/features/pdf-preview/util/word-at.ts'

test('the word around the caret, wherever the caret sits in it', () => {
  const text='Your Paper title'
  assert.equal(wordAt(text,0),'Your') // start
  assert.equal(wordAt(text,2),'Your') // middle
  assert.equal(wordAt(text,4),'Your') // end, before the space
  assert.equal(wordAt(text,7),'Paper')
  assert.equal(wordAt(text,text.length),'title')
})

test('punctuation and spaces bound a word; no word gives undefined', () => {
  assert.equal(wordAt('(see Fig. 3),',6),'Fig')
  assert.equal(wordAt('E = mc2.',6),'mc2')
  assert.equal(wordAt('a  b',2),undefined) // between two spaces
  assert.equal(wordAt('',0),undefined)
  assert.equal(wordAt('...',1),undefined)
})

test('accented letters, combining marks and hyphenated words stay whole', () => {
  assert.equal(wordAt('Gauß café',2),'Gauß')
  assert.equal(wordAt('Gauß café',7),'café')
  assert.equal(wordAt('café au lait',2),'café') // e + combining acute
  assert.equal(wordAt('a well-known result',5),'well-known')
})
