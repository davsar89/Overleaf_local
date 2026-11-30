import test from 'node:test'
import assert from 'node:assert/strict'
import {archived,fileTreeOrder,pickRootDoc,rankRootDocs,references,resolveReference} from '../upstream/services/web/app/src/Features/Project/TexStructure.mjs'

const paper=String.raw`\documentclass{article}
\usepackage{graphicx}
\title{Waves in the upper ocean}
\author{A. Author}
\begin{document}
\maketitle
\begin{abstract}Short.\end{abstract}
\input{sections/intro}
\section{Method}
`+'Text. '.repeat(3000)+String.raw`
\includegraphics[width=\linewidth]{figures/map}
\bibliography{refs}
\end{document}
`
const formula=String.raw`\documentclass{article}
\begin{document}
$E = mc^2$
\end{document}
`
const files=entries=>Object.entries(entries).map(([path,content])=>typeof content==='string'?{path,content}:{path,...content})

test('a small formula file at the top does not beat the paper in a subfolder', () => {
  assert.equal(pickRootDoc(files({'formula.tex':formula,'paper/paper.tex':paper,'paper/sections/intro.tex':'Intro.'})),'paper/paper.tex')
  assert.equal(pickRootDoc(files({'formula.tex':formula.replace('article','standalone'),'main2.tex':paper})),'main2.tex')
})

test('files another file includes are not the main document, even with a \\documentclass', () => {
  assert.equal(pickRootDoc(files({'figure.tex':formula,'deep/paper.tex':paper.replace('\\input{sections/intro}','\\input{../figure}')})),'deep/paper.tex')
  // a commented-out \input includes nothing
  assert.equal(pickRootDoc(files({'a.tex':'\\documentclass{article}\n% \\input{b}\n\\begin{document}x\\end{document}','b.tex':paper})),'b.tex')
  // subfiles children and "% !TEX root" pointers lead to the main file
  assert.equal(pickRootDoc(files({'ch1.tex':'\\documentclass[thesis.tex]{subfiles}\n'+paper.slice(23),'thesis.tex':formula})),'thesis.tex')
  assert.equal(pickRootDoc(files({'chapters/ch1.tex':'% !TEX root = ../thesis.tex\n'+paper,'thesis.tex':formula})),'thesis.tex')
})

test('a response letter next to the paper, latexmk defaults, standalone-only, newest, none', () => {
  assert.equal(pickRootDoc(files({'response.tex':paper.slice(0,600),'manuscript.tex':paper})),'manuscript.tex')
  assert.equal(pickRootDoc(files({'big.tex':paper,'short.tex':formula,'.latexmkrc':"@default_files = ('short.tex');"})),'short.tex')
  assert.equal(pickRootDoc(files({'fig.tex':formula.replace('article','standalone')})),'fig.tex')
  assert.equal(pickRootDoc(files({'a.tex':{content:formula,mtime:1},'b.tex':{content:formula,mtime:2}})),'b.tex')
  assert.equal(pickRootDoc(files({'notes.tex':'Just text.','refs.bib':'@book{x}'})),null)
  // names are read as words: paper_v2 is a main name, discovery holds no "cover"
  assert.equal(pickRootDoc(files({'paper_v2.tex':formula,'a.tex':formula})),'paper_v2.tex')
  assert.equal(pickRootDoc(files({'discovery.tex':formula,'zz.tex':formula})),'discovery.tex')
  assert.equal(pickRootDoc(files({'cover-letter.tex':formula,'zz.tex':formula})),'zz.tex')
})

test('the main document candidates (Open folder asks when there are several): the papers, likeliest first', () => {
  const folder={'paper_gmd.tex':paper,'paper_arxiv.tex':paper.replace('\\input{sections/intro}',''),'sections/intro.tex':formula,'fig.tex':formula.replace('article','standalone')}
  assert.deepEqual(rankRootDocs(files(folder)),['paper_gmd.tex','paper_arxiv.tex']) // not the file included, nor the figure
  assert.deepEqual(rankRootDocs(files({...folder,'.latexmkrc':"@default_files = ('paper_arxiv.tex');"})),['paper_arxiv.tex'])
  assert.deepEqual(rankRootDocs(files({'notes.tex':'Just text.'})),[])
})

test('references come out in reading order and resolve like LaTeX', () => {
  const refs=references(paper)
  assert.deepEqual(refs.map(r=>[r.kind,r.name]),[['tex','sections/intro'],['graphic','figures/map'],['bib','refs']])
  const paths=new Set(['paper/sections/intro.tex','paper/figures/map.pdf','paper/refs.bib','shared/defs.tex'])
  assert.deepEqual(refs.map(r=>resolveReference(paths,'paper/paper.tex',r)),['paper/sections/intro.tex','paper/figures/map.pdf','paper/refs.bib'])
  assert.equal(resolveReference(paths,'paper/paper.tex',references('\\subimport{../shared/}{defs}')[0]),'shared/defs.tex')
  assert.deepEqual(references('\\bibliography{a, b}\\addbibresource[label=x]{c.bib}').map(r=>r.name),['a','b','c.bib'])
})

test('Auto order: main document, its .tex in reading order, bibliography, figures by use, then the rest', () => {
  const main=String.raw`\documentclass{article}\graphicspath{{img/}}
\begin{document}\input{sec/b}\includegraphics{second}\input{sec/a}\bibliography{refs}\end{document}`
  const order=fileTreeOrder(files({'main.tex':main,'sec/a.tex':'\\includegraphics{first.png}','sec/b.tex':'B','img/first.png':'','img/second.pdf':'','refs.bib':'','zz.tex':'','notes.txt':''}),'main.tex')
  assert.deepEqual(order,['main.tex','sec/b.tex','sec/a.tex','refs.bib','img/second.pdf','img/first.png','zz.tex','notes.txt'])
})


test('supplementary documents do not outrank manuscripts, even when longer and newer', () => {
  const cases = [
    ['study_supplementary.tex', paper.repeat(4)],
    ['study_supporting-information.tex', paper.repeat(4)],
    ['extra.tex', paper.replace('Waves in the upper ocean', 'Supplementary material for the article').repeat(4)],
    ['extra.tex', paper.replace('{article}', '{agutexSI2019}').repeat(4)],
  ]
  for (const [path, content] of cases) {
    const candidates = files({'study_full.tex': {content: paper, mtime: 1}, [path]: {content, mtime: 2}})
    assert.equal(pickRootDoc(candidates), 'study_full.tex')
    assert.equal(pickRootDoc(candidates.reverse()), 'study_full.tex')
    assert.equal(pickRootDoc(candidates.filter(f => f.path === path)), path)
    assert.equal(pickRootDoc([...candidates, {path: '.latexmkrc', content: `@default_files = ('${path}');`}]), path)
  }
})


test('an explicit standalone root also takes precedence over a manuscript', () => {
  assert.equal(pickRootDoc(files({'paper.tex': paper, 'diagram.tex': formula.replace('{article}', '{standalone}'), '.latexmkrc': "@default_files = ('diagram.tex');"})), 'diagram.tex')
})

test('a document in an archive folder only when no other is left; the latest version; Copernicus \\Author', () => {
  const acp=paper.replace('\\documentclass{article}','\\documentclass[acp]{copernicus}').replace('\\author{A. Author}','\\Author[1]{A.}{Author}')
  // the user's paper: an archived copy (longer), the arXiv copy (longer) and the journal's v5
  assert.deepEqual(rankRootDocs(files({'old/paper_v4_arxiv.tex':paper+'Text. '.repeat(3000),'arxiv/paper_v4_arxiv.tex':paper+'Text. '.repeat(500),'journal_versions/paper_v5_acp.tex':acp})),
    ['journal_versions/paper_v5_acp.tex','arxiv/paper_v4_arxiv.tex'])
  // \Author counts as \author: the slightly longer Copernicus paper wins
  assert.equal(pickRootDoc(files({'a/one.tex':paper,'b/two.tex':acp+'Text. '.repeat(100)})),'b/two.tex')
  // declared or alone
  assert.equal(pickRootDoc(files({'old/main.tex':paper,'notes.tex':formula,'.latexmkrc':"@default_files = ('old/main.tex');"})),'notes.tex')
  assert.equal(pickRootDoc(files({'backup_2023/main.tex':paper})),'backup_2023/main.tex')
  for(const [path,expected] of [['old/a.tex',true],['paper/v4_old/a.tex',true],['Archive/a.tex',true],['/old/a.tex',true],
    ['bold/a.tex',false],['folder/a.tex',false],['old.tex',false],['journal_versions/a.tex',false]])assert.equal(archived(path),expected,path)
})
