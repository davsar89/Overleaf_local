import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  sourceWords,
  pdfWords,
  refine,
  pdfClickContext,
  locateInSource,
} from '../upstream/services/web/frontend/js/features/pdf-preview/util/sync-words.ts'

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

// Minimal SourceDoc matching CodeMirror's Text.lines / Text.line(n)
const docOf=text=>{
  const arr=text.split('\n'),starts=[];let off=0
  for(const l of arr){starts.push(off);off+=l.length+1}
  return {lines:arr.length,line:n=>({from:starts[n-1],text:arr[n-1]})}
}
// Click centre of the n-th (0-indexed) occurrence of `key` in a fixture's PDF words
const clickOn=(name,key,nth=0)=>{
  const w=fixtures[name].words.filter(w=>w.key===key)[nth]
  assert(w,`no PDF word "${key}" #${nth} in ${name}`)
  const p=w.parts[0]
  return pdfClickContext(fixtures[name].words,p.x+p.width/2,p.top-0.3*p.size)
}

test('PDF -> Code lands on the exact occurrence of a repeated word and its sentence', () => {
  for(const name of ['article','copernicus']){
    const text=fixtures[name].lines[0].text
    const doc=docOf(`\\begin{document}\n${text}\n\\end{document}`)
    // "layer" appears twice on line 2 (sentences 1 and 2); click the second one
    const ctx=clickOn(name,'layer',1)
    assert(ctx,name)
    const loc=locateInSource(doc,2,ctx)
    assert(loc,name)
    const second=doc.line(2).from+text.lastIndexOf('layer')
    assert.deepEqual(loc.word,[second,second+5],name)
    const sentence=text.slice(loc.sentence[0]-doc.line(2).from,loc.sentence[1]-doc.line(2).from)
    assert.equal(sentence,'This upwelling brings nutrients from depth into the sunlit layer where plankton grow quickly.',name)
  }
})

test('PDF -> Code handles line-end hyphens, accents, macros, citations and inline maths', () => {
  const text=fixtures.copernicus.lines[1].text
  const doc=docOf(text)
  // Soft hyphenated across PDF lines ("empha-" / "sised") inside \emph{emphasised}
  for(const part of ['empha','sised']){
    const loc=locateInSource(doc,1,clickOn('copernicus',part))
    assert.equal(text.slice(...loc.word),'emphasised',part)
    assert(text.slice(...loc.sentence).startsWith('The second sentence mentions'),part)
    assert(text.slice(...loc.sentence).endsWith('considerations.'),part)
  }
  // Accented macro word Kj{\o}len
  const kj=locateInSource(doc,1,clickOn('copernicus','kjolen'))
  assert.equal(text.slice(...kj.word),String.raw`Kj{\o}len`)
  // Repeated word "words" (1st after \emph{emphasised}, 2nd after \textbf{bold}; #0 is in para 1)
  const words1=locateInSource(doc,1,clickOn('copernicus','words',1))
  const first=text.indexOf('words')
  assert.deepEqual(words1.word,[first,first+5])
  const words2=locateInSource(doc,1,clickOn('copernicus','words',2))
  const second=text.lastIndexOf('words')
  assert.deepEqual(words2.word,[second,second+5])
  // Inline maths ($\gamma = 3.2$): clicking \gamma brackets the math expression
  const math=locateInSource(doc,1,clickOn('copernicus','γ'))
  assert.equal(text.slice(...math.word),String.raw`$\gamma = 3.2$`)
})

test('PDF -> Code bridges long citations, hard-hyphen breaks, wrapped lines and off-by-one lines', () => {
  const para=String.raw`is high enough \citep{McCarthy1992,Eack1996,Wada2019,Sarria2023}. The transition from RREA-only multiplication to feedback-enhanced multiplication is continuous.`
  const doc=docOf(`Intro line.\n\n${para}\n`)
  // Simulate PDF text with 12 citation words and hard-hyphenated "feedback-\nenhanced"
  const ctx={
    words:['is','high','enough','mccarthy','and','parks','1992','eack','et','al','1996','sarria','2023','the','transition','from','rrea','only','multiplication','to','feedbackenhanced','multiplication','is','continuous'],
    at:21, // 2nd "multiplication"
    start:13,
    end:23,
  }
  // Even when SyncTeX is off by one line (line 2 instead of line 3), recovery lands on line 3
  const loc=locateInSource(doc,2,ctx)
  assert(loc)
  const base=doc.line(3).from
  assert.equal(para.slice(loc.word[0]-base,loc.word[1]-base),'multiplication')
  assert.equal(loc.word[0]-base,para.lastIndexOf('multiplication'))
  // Clicking the hard-hyphenated break brackets "feedback-enhanced"
  const hy=locateInSource(doc,3,{...ctx,at:20})
  assert.equal(para.slice(hy.word[0]-base,hy.word[1]-base),'feedback-enhanced')
  // Hard-wrapped paragraph across multiple source lines
  const wrapped='Satellites now measure\nthe cold patches directly,\nand the word appears here.'
  const wDoc=docOf(wrapped)
  const wLoc=locateInSource(wDoc,2,{
    words:['satellites','now','measure','the','cold','patches','directly','and','the','word','appears','here'],
    at:8,start:0,end:11,
  })
  assert.equal(wrapped.slice(...wLoc.word),'the')
  assert.equal(wLoc.word[0],wrapped.lastIndexOf('the'))
  assert.equal(wrapped.slice(...wLoc.sentence),wrapped)
  // Unmatched source returns null (caller falls back to SyncTeX line)
  assert.equal(locateInSource(docOf(String.raw`\begin{equation}x=1\end{equation}`),1,ctx),null)
})

test('pdfClickContext stays in the clicked column of a two-column page', () => {
  const item=(str,x,y,width=200)=>({str,transform:[10,0,0,10,x,y],width,height:10,hasEOL:true})
  const words=pdfWords(1,800,[
    item('Left column first sentence.',50,700),
    item('Right column unrelated prose.',310,700),
    item('Left column second sentence.',50,685),
    item('Right column more words.',310,685),
  ])
  const ctx=pdfClickContext(words,60,800-700-3)
  assert(ctx)
  assert(!ctx.words.includes('right')&&!ctx.words.includes('unrelated'),JSON.stringify(ctx))
  assert.equal(ctx.words[ctx.at],'left')
})
