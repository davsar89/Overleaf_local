import test from 'node:test'
import assert from 'node:assert/strict'
import {editAuthor,listProblem,readAuthors,renderAuthors} from '../upstream/services/web/app/src/Features/JournalTemplates/AuthorList.mjs'
import {convertDocument,freeFormAuthors} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'

// Shaped like a real arXiv preprint: authblk, marks "1,2", a braced letter and
// a corresponding author's \thanks with \href (names invented).
const preprint=String.raw`\documentclass[11pt,a4paper]{article}
\usepackage{authblk}
\usepackage{hyperref}
\title{Coastal upwelling}
% \author[9]{Old Name}
\author[1]{A. Berg\thanks{Corresponding author: \href{mailto:a.berg@uib.no}{a.berg@uib.no}}}
\author[1,2]{B. Moe}
\author[1]{C. {\O}ye}
\author[3]{D. Lund}
\affil[1]{Department of Physics and Technology, University of Bergen, Norway}
\affil[2]{SMHI, Norrkoping, Sweden}
\affil[3]{NOAA Pacific Marine Laboratory, USA}
\date{}
\begin{document}
\maketitle
\begin{abstract}
Short.
\end{abstract}
\section{Introduction}
Text.
\end{document}
`
// Overleaf's Blank Project, as test/journal-templates.test.mjs uses it.
const blank=String.raw`\documentclass{article}
\usepackage{graphicx} % Required for inserting images

\title{Ocean upwelling}
\author{Ada Lovelace\\University of Bergen\\ada@uib.no \and Bob Ross\\Nansen Center}
\date{October 2026}

\begin{document}

\maketitle

\section{Introduction}
Upwelling brings cold water up, as \cite{smith} showed.

\end{document}
`
const GRL='Geophysical Research Letters'
const block=text=>{const r=readAuthors(text);return text.slice(r.start,r.end)}
const edit=(text,change)=>{const {list}=readAuthors(text);change(list);return renderAuthors(text,list)}

test('an authblk preprint reads as written and renders back unchanged, so it is locked', () => {
  const read=readAuthors(preprint)
  assert.equal(read.format,'authblk')
  assert.equal(read.locked,true)
  assert.deepEqual(read.list.affiliations,['Department of Physics and Technology, University of Bergen, Norway','SMHI, Norrkoping, Sweden','NOAA Pacific Marine Laboratory, USA'])
  assert.deepEqual(read.list.authors.map(a=>[a.name[0],a.affiliations,a.email]),[['A. Berg',[0],'a.berg@uib.no'],['B. Moe',[0,1],''],['C. {\\O}ye',[0],''],['D. Lund',[2],'']])
  // the block starts at the first author command: the commented-out one is not part of it
  assert.ok(read.block.startsWith('\\author[1]{A. Berg'))
  assert.ok(read.block.endsWith('\\affil[3]{NOAA Pacific Marine Laboratory, USA}'))
  assert.equal(renderAuthors(preprint,read.list),preprint)
})

test('affiliations are numbered by first use, and one nobody uses goes', () => {
  // B. Moe was the only author at SMHI: it goes, and NOAA becomes 2
  const removed=edit(preprint,list=>list.authors.splice(1,1))
  assert.equal(block(removed),String.raw`\author[1]{A. Berg\thanks{Corresponding author: \href{mailto:a.berg@uib.no}{a.berg@uib.no}}}
\author[1]{C. {\O}ye}
\author[2]{D. Lund}
\affil[1]{Department of Physics and Technology, University of Bergen, Norway}
\affil[2]{NOAA Pacific Marine Laboratory, USA}`)
  assert.equal(readAuthors(removed).locked,true)
  // D. Lund first: NOAA is 1, Bergen 2, SMHI 3; marks are sorted
  const moved=edit(preprint,list=>list.authors.unshift(list.authors.pop()))
  assert.match(block(moved),/^\\author\[1\]\{D\. Lund\}\n\\author\[2\]\{A\. Berg.*\n\\author\[2,3\]\{B\. Moe\}\n\\author\[2\]\{C\. \{\\O\}ye\}\n\\affil\[1\]\{NOAA.*\n\\affil\[2\]\{Department.*\n\\affil\[3\]\{SMHI/)
  // a new author at a new affiliation
  const added=edit(preprint,list=>{list.affiliations.push('Nansen Center, Bergen');list.authors.push({name:['E. Vik'],notes:'',affiliations:[3,0],email:'',emailNote:''})})
  assert.ok(block(added).includes('\\author[1,4]{E. Vik}\n\\affil[1]{Department'))
  assert.ok(block(added).endsWith('\\affil[4]{Nansen Center, Bergen}'))
})

test('a new email keeps the note\'s form; a new corresponding author gets a \\thanks', () => {
  const {list}=readAuthors(preprint)
  list.authors[0]=editAuthor(list.authors[0],{email:'berg@uib.no'})
  list.authors[0]=editAuthor(list.authors[0],{name:['Anna Berg']})
  list.authors[3]=editAuthor(list.authors[3],{email:'d.lund@nasa.gov'})
  const text=renderAuthors(preprint,list)
  assert.ok(text.includes('\\author[1]{Anna Berg\\thanks{Corresponding author: \\href{mailto:berg@uib.no}{berg@uib.no}}}'))
  assert.ok(text.includes('\\author[3]{D. Lund\\thanks{Corresponding author: \\texttt{d.lund@nasa.gov}}}'))
  assert.equal(readAuthors(text).locked,true)
})

test('the AGU block the switch writes is locked, and \\correspondingauthor follows a rename', () => {
  const agu=convertDocument(blank,{template:'agu',journal:GRL}).text
  const read=readAuthors(agu)
  assert.equal(read.format,'agu')
  assert.equal(read.locked,true)
  assert.equal(read.block,String.raw`\authors{Ada Lovelace\affil{1} and Bob Ross\affil{2}}

\affiliation{1}{University of Bergen}
\affiliation{2}{Nansen Center}

\correspondingauthor{Ada Lovelace}{ada@uib.no}`)
  const {list}=read
  list.authors[0]=editAuthor(list.authors[0],{name:['Ada King']})
  list.authors.push({name:['Carl Sagan'],notes:'',affiliations:[1,0],email:'carl@nansen.no',emailNote:''})
  const text=renderAuthors(agu,list)
  assert.equal(block(text),String.raw`\authors{Ada King\affil{1}, Bob Ross\affil{2}, and Carl Sagan\affil{1,2}}

\affiliation{1}{University of Bergen}
\affiliation{2}{Nansen Center}

\correspondingauthor{Ada King}{ada@uib.no}
\correspondingauthor{Carl Sagan}{carl@nansen.no}`)
  assert.equal(readAuthors(text).locked,true)
})

test('the AGU -> article block (superscripts) is locked and keeps its form', () => {
  const back=convertDocument(convertDocument(blank,{template:'agu',journal:GRL}).text,{template:'article'}).text
  const read=readAuthors(back)
  assert.equal(read.format,'superscript')
  assert.equal(read.locked,true)
  const text=edit(back,list=>list.authors.reverse())
  assert.equal(block(text),'\\author{Bob Ross\\affil{1} and Ada Lovelace\\affil{2}\\thanks{Corresponding author: Ada Lovelace, \\texttt{ada@uib.no}}\\\\\n\\textsuperscript{1}Nansen Center\\\\\n\\textsuperscript{2}University of Bergen}')
})

test('Copernicus \\deceased and \\equalcontrib follow the authors they count', () => {
  const gmd=String.raw`\documentclass[gmd,manuscript]{copernicus}
\begin{document}
\title{Model}
\Author[1,2][ada@uib.no]{Ada}{Lovelace}
\Author[2]{Bob}{Ross}
\Author[1](van)(Jr.){Carl}{Berg}
\affil[1]{University of Bergen}
\affil[2]{Nansen Center}
\deceased[1 May 2020]{3}
\equalcontrib{1,2}
\runningtitle{Model}
\maketitle
\begin{abstract}
Short.
\end{abstract}
\end{document}
`
  const read=readAuthors(gmd)
  assert.equal(read.format,'copernicus')
  assert.equal(read.locked,true)
  assert.deepEqual(read.list.authors.map(a=>[a.name,a.notes,a.email,a.deceased,a.equal]),[[['Ada','Lovelace'],'','ada@uib.no',undefined,0],[['Bob','Ross'],'','',undefined,0],[['Carl','Berg'],'(van)(Jr.)','','1 May 2020',undefined]])
  // without Bob the equal-contribution pair is gone; Carl is now author 2
  assert.equal(block(edit(gmd,list=>list.authors.splice(1,1))),String.raw`\Author[1,2][ada@uib.no]{Ada}{Lovelace}
\Author[1](van)(Jr.){Carl}{Berg}
\affil[1]{University of Bergen}
\affil[2]{Nansen Center}
\deceased[1 May 2020]{2}`)
  assert.ok(block(edit(gmd,list=>list.authors.unshift(list.authors.pop()))).endsWith('\\deceased[1 May 2020]{1}\n\\equalcontrib{2,3}'))
})

test('a free-form article is read by the converter and written as authblk, loaded first', () => {
  const read=readAuthors(blank)
  assert.equal(read.format,'freeform')
  assert.equal(read.list,null)
  assert.equal(read.locked,false)
  const {list,unmatched}=freeFormAuthors(blank)
  assert.deepEqual(unmatched,[])
  const text=renderAuthors(blank,list)
  assert.ok(text.startsWith(String.raw`\documentclass{article}
\usepackage{graphicx} % Required for inserting images
\usepackage{authblk}

\title{Ocean upwelling}
\author[1]{Ada Lovelace\thanks{Corresponding author: \texttt{ada@uib.no}}}
\author[2]{Bob Ross}
\affil[1]{University of Bergen}
\affil[2]{Nansen Center}
\date{October 2026}
`))
  assert.equal(readAuthors(text).locked,true)
})

test('only a block in the standard form is locked', () => {
  // numbered out of first-use order, a mark that is not a number, a comment in between
  for(const odd of [preprint.replace('\\author[1]{A. Berg','\\author[2]{A. Berg').replace('\\author[1,2]{B. Moe}','\\author[1]{B. Moe}'),
    preprint.replace('\\affil[3]{NOAA','\\affil[*]{NOAA').replace('\\author[3]{D. Lund}','\\author[*]{D. Lund}'),
    preprint.replace('\\author[3]{D. Lund}','\\author[3]{D. Lund} % Goddard?')])
    assert.equal(readAuthors(odd).locked,false)
  // Saving writes the standard form, which is locked
  const odd=preprint.replace('\\author[1,2]{B. Moe}','\\author[1,2]{B. Moe}\n% moved from Oslo')
  const saved=renderAuthors(odd,readAuthors(odd).list)
  assert.equal(readAuthors(saved).locked,true)
  assert.ok(saved.includes('\\affil[3]{NOAA Pacific Marine Laboratory, USA}\n% moved from Oslo\n\\date{}'))
})

test('authors are looked for before the abstract only, and only in known classes', () => {
  assert.equal(readAuthors('\\documentclass{revtex4-2}\n\\author{A}\n\\begin{document}\n\\end{document}\n'),null)
  // a commented-out abstract does not end the search; \author in the body after it does not count
  const text=preprint.replace('\\title{','% \\begin{abstract}\n\\title{').replace('Text.','\\author[1]{Z. Late}')
  assert.equal(readAuthors(text).list.authors.length,4)
  assert.equal(readAuthors(text).locked,true)
  // without a block, one goes after \title
  const none=preprint.replace(/^\\(?:author|affil)\[.*\n/gm,'')
  assert.equal(readAuthors(none).block,'')
  const written=renderAuthors(none,{authors:[{name:['A. Berg'],notes:'',affiliations:[0],email:'',emailNote:''}],affiliations:['Bergen']})
  assert.ok(written.includes('\\title{Coastal upwelling}\n\n\\author[1]{A. Berg}\n\\affil[1]{Bergen}\n% \\author[9]{Old Name}\n\\date{}'))
})

test('a list is written only when every author has a name and an affiliation', () => {
  const {list}=readAuthors(preprint)
  assert.equal(listProblem(list,'authblk'),null)
  const author=(change)=>({...list,authors:[{...list.authors[0],...change}]})
  // authblk would give an author without marks the next \affil
  assert.equal(listProblem(author({affiliations:[]}),'authblk'),'A. Berg needs an affiliation.')
  assert.equal(listProblem(author({name:[' ']}),'authblk'),'Author 1 needs a name.')
  assert.equal(listProblem(author({email:'a.berg@'}),'authblk'),'The email address of A. Berg is not valid.')
  assert.equal(listProblem({...list,affiliations:['',...list.affiliations.slice(1)]},'authblk'),'An affiliation of A. Berg is empty.')
  assert.equal(listProblem(author({name:['Ada','']}),'copernicus'),'Author 1 needs a family name.')
  assert.equal(listProblem({...list,authors:[]},'agu'),'Add at least one author.')
})
