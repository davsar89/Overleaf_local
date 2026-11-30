import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {sourceWords,pdfWords,refine} from '../upstream/services/web/frontend/js/features/pdf-preview/util/sync-words.ts'

// fixtures/sync-words: two paragraphs, each on one source line, compiled with line numbers on by
// the bundled TeX (article + lineno; Copernicus manuscript, whose CropBox is inset 8.5 pt), with
// each line's `synctex view` boxes and the pdf.js text items of their page
const load=name=>{
  const {lines,pages}=JSON.parse(fs.readFileSync(new URL(`fixtures/sync-words/${name}.json`,import.meta.url)))
  return {lines,words:Object.entries(pages).flatMap(([n,p])=>pdfWords(+n,p.top,p.items))}
}
const fixtures={article:load('article'),copernicus:load('copernicus')}
// the PDF words a rectangle covers (rectangles are drawn 10 pt lower, see rectangles())
const covered=(rects,words)=>words.filter(w=>w.parts.some(p=>rects.some(r=>r.page===p.page&&p.x>=r.h-0.5&&p.x<r.h+r.width&&Math.abs(r.v-10+0.8*p.size-p.top)<0.5))).map(w=>w.key)
const at=(name,line,target)=>{
  const {lines,words}=fixtures[name],{text,boxes}=lines[line]
  return {result:refine(boxes,words,text,text.indexOf(target)),words,boxes}
}

test('the cursor word and its sentence, not the paragraph', () => {
  for(const [name,lineCount] of [['article',3],['copernicus',2]]){
    const {result,words}=at(name,0,'MARKERWORD')
    assert.deepEqual(covered(result.word,words),['markerword'],name)
    const sentence=covered(result.sentence,words)
    assert.equal(sentence[0],'satellites',name);assert.equal(sentence.at(-1),'here',name)
    assert.equal(result.sentence.length,lineCount,name)
  }
})

test('a word hyphenated across lines is one word in two parts', () => {
  const {result,words}=at('copernicus',1,'emphasised')
  assert.equal(result.word.length,2)
  assert.deepEqual(covered(result.word,words),['empha','sised']) // pdf.js's two items
})

test('a sentence stops at the displayed equation after it, and at abbreviations it does not', () => {
  const {result,words}=at('article',1,'Kj')
  const sentence=covered(result.sentence,words)
  assert.equal(sentence[0],'measurements');assert.equal(sentence.at(-1),'altitude') // past "al." "Fig." "e.g."
  const last=covered(at('article',1,'emphasised').result.sentence,words)
  assert.equal(last.at(-1),'considerations')
})

test('highlights stay in the text column: no margin line numbers', () => {
  for(const name of ['article','copernicus'])for(const {text,boxes} of fixtures[name].lines){
    const left=Math.min(...boxes.map(b=>b.h)),right=Math.max(...boxes.map(b=>b.h+b.width))
    for(const word of sourceWords(text)){
      const result=refine(boxes,fixtures[name].words,text,word.from)
      for(const r of [...result.word,...result.sentence])assert(r.h>=left-1&&r.h+r.width<=right+1,`${name}: ${word.key}`)
    }
  }
})

test('source words: what LaTeX prints as words', () => {
  const keys=line=>sourceWords(line).map(w=>w.key)
  assert.deepEqual(keys(String.raw`By Kj{\o}len et~al.~\cite[p.~2]{key} and \v{S}ime\-cek, $x^2$ \(y\) see Fig.~\ref{f}. % note`),
    ['by','kjolen','et','al','and','simecek','see','fig'])
  assert.deepEqual(keys(String.raw`\emph{An} \textbf{example} \href{http://x.org}{link}`),['an','example','link'])
  const [first]=sourceWords('  Word')
  assert.deepEqual([first.from,first.to],[2,6])
})

test('a line with no words, or words not in its boxes, gives null (the boxes are shown)', () => {
  const {lines,words}=fixtures.article
  assert.equal(refine(lines[0].boxes,words,String.raw`\begin{figure}[t]`,3),null)
  assert.equal(refine(lines[0].boxes,words,'Entirely different words appear here instead',5),null)
})
