import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {convertDocument,detectTemplate,TemplateError} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'

const fixture=name=>fs.readFileSync(new URL(`fixtures/${name}`,import.meta.url),'utf8')
const GRL='Geophysical Research Letters'
// Overleaf's Blank Project (app/templates/project_files/mainbasic.tex) with a filled-in body.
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
const between=(text,from,to)=>text.slice(text.indexOf(from),text.indexOf(to,text.indexOf(from)))
const titleBlock=text=>['title','authors','affiliation','correspondingauthor'].map(c=>text.match(new RegExp(`^\\\\${c}\\{.*\\}$`,'gm'))).concat([between(text,'\\begin{keypoints}','\\end{keypoints}')])

test('the blank template becomes an AGU manuscript with its required parts', () => {
  const {text,changes}=convertDocument(blank,{template:'agu',journal:GRL})
  assert.equal(detectTemplate(text).template,'agu')
  assert.equal(detectTemplate(text).journal,GRL)
  for(const line of ['\\documentclass[draft]{agujournal2019}','\\usepackage[inline]{trackchanges}','\\linenumbers','\\draftfalse',
    '\\title{Ocean upwelling}','\\authors{Ada Lovelace\\affil{1} and Bob Ross\\affil{2}}',
    '\\affiliation{1}{University of Bergen}','\\affiliation{2}{Nansen Center}','\\correspondingauthor{Ada Lovelace}{ada@uib.no}',
    '\\begin{keypoints}','\\begin{abstract}','\\section*{Plain Language Summary}','\\section*{Open Research Section}',
    '\\section*{Conflict of Interest disclosure}','\\acknowledgments'])
    assert.ok(text.split('\n').includes(line),`missing line: ${line}`)
  assert.doesNotMatch(text.replace(/^%.*$/gm,''),/\\maketitle|\\date\{|\\author\{/)
  assert.match(text,/^% \\date\{October 2026\} % kept for the article version$/m)
  assert.ok(text.includes('\\section{Introduction}\nUpwelling brings cold water up, as \\cite{smith} showed.'))
  // AGU order: title block, abstract, PLS, body, Open Research, conflicts, acknowledgments
  const order=['\\title{','\\begin{keypoints}','\\begin{abstract}','Plain Language Summary','\\section{Introduction}','Open Research','Conflict of Interest','\\acknowledgments'].map(s=>text.indexOf(s))
  assert.deepEqual(order,[...order].sort((a,b)=>a-b))
  assert.ok(changes.some(c=>/placeholders/.test(c)))
})

test('body text without a heading after the abstract is flagged, since it falls under the Plain Language Summary', () => {
  const headless='\\documentclass{article}\n\\begin{document}\nFirst page text.\n\\end{document}\n'
  const flagged=w=>w.some(m=>/no section heading/.test(m))
  assert.ok(flagged(convertDocument(headless,{template:'agu',journal:GRL}).warnings))
  assert.ok(!flagged(convertDocument(blank,{template:'agu',journal:GRL}).warnings))
  assert.ok(!flagged(convertDocument(headless.replace('First','\\newpage\n\\section{Introduction}\nFirst'),{template:'agu',journal:GRL}).warnings))
})

test('changing the AGU journal edits only the journal line, plus the fix block once, and the same journal changes nothing', () => {
  const agu=fixture('agu/agujournaltemplate.tex')
  const {text}=convertDocument(agu,{template:'agu',journal:'JGR: Space Physics'})
  assert.equal(detectTemplate(agu).needsAguFix,true)
  assert.equal(detectTemplate(text).needsAguFix,false)
  const fix=between(text,'% Fixes agujournal2019','\\makeatother')+'\\makeatother\n'
  assert.match(fix,/\\vcenter@text[^]*\\def\\hyper@nopatch@bib\{\}/)
  assert.equal(text.replace(fix,''),agu.replace('\\journalname{Enter journal name here}','\\journalname{JGR: Space Physics}'))
  assert.deepEqual(convertDocument(text,{template:'agu',journal:'JGR: Space Physics'}),{text,changes:[],warnings:[]})
  assert.deepEqual(convertDocument(blank,{template:'article'}),{text:blank,changes:[],warnings:[]})
})

test('article -> AGU -> article keeps the body and the title block', () => {
  const back=convertDocument(convertDocument(blank,{template:'agu',journal:GRL}).text,{template:'article'}).text
  assert.equal(detectTemplate(back).template,'article')
  assert.ok(back.includes('\\section{Introduction}\nUpwelling brings cold water up, as \\cite{smith} showed.\n'))
  assert.ok(back.includes('\\title{Ocean upwelling}'))
  assert.ok(back.includes('\\author{Ada Lovelace\\affil{1}\\thanks{Corresponding author: Ada Lovelace, \\texttt{ada@uib.no}} and Bob Ross\\affil{2}\\\\\n\\textsuperscript{1}University of Bergen\\\\\n\\textsuperscript{2}Nansen Center}'))
  assert.match(back,/^\\documentclass\{article\}$/m)
  assert.match(back,/^\\date\{October 2026\}$/m)
  assert.match(back,/\\maketitle/)
  // the AGU lines wait, commented out, for the next switch; unfilled placeholders go
  assert.doesNotMatch(back.replace(/^%.*$/gm,''),/\\journalname|\\draftfalse|\\linenumbers|\\begin\{keypoints\}|vcenter@text/)
  assert.doesNotMatch(back,/=[^=\n]*=|Plain Language Summary|Open Research/)
  assert.equal(detectTemplate(back).journal,GRL)
})

// Typical article preambles: hyperref, geometry, natbib with an inline bibliography,
// superscript affiliations and one email per author (all compiled by scripts/check-tex.mjs or by hand).
const preprint=String.raw`\documentclass[11pt]{article}
\usepackage[margin=2cm]{geometry}
\usepackage{natbib}
\usepackage{hyperref}
\title{Upwelling}
\author{Ada Lovelace$^{1}$, Bob Ross$^{2}$\\
$^{1}$University of Bergen\\
$^{2}$Nansen Center\\
ada@uib.no\\
bob@nersc.no}
\begin{document}
\maketitle
\section{Introduction}
Cold water rises \citep{kim2020}.
\begin{thebibliography}{}
\bibitem[Kim(2020)]{kim2020} Kim, J. (2020). Upwelling.
\end{thebibliography}
\end{document}
`

test('hyperref, geometry and an inline natbib bibliography keep working both ways', () => {
  const agu=convertDocument(preprint,{template:'agu',journal:GRL}).text
  assert.match(agu,/^\\def\\hyper@nopatch@bib\{\}$/m)
  assert.match(agu,/^% \\usepackage\[margin=2cm\]\{geometry\} % agujournal2019 sets the page layout; kept for the article version$/m)
  // natbib reads the inline "Kim(2020)" labels, so it and its citations stay
  assert.match(agu,/^\\usepackage\{natbib\}$/m)
  assert.ok(agu.includes('Cold water rises \\citep{kim2020}.'))
  assert.ok(agu.includes('\\authors{Ada Lovelace\\affil{1}, Bob Ross\\affil{2}\\thanks{\\texttt{bob@nersc.no}}}'))
  assert.match(agu,/^\\correspondingauthor\{Ada Lovelace\}\{ada@uib\.no\}$/m)
  const back=convertDocument(agu,{template:'article'}).text
  assert.match(back,/^\\documentclass\[11pt\]\{article\}$/m)
  assert.match(back,/^\\usepackage\[margin=2cm\]\{geometry\}$/m)
  assert.doesNotMatch(back,/\\usepackage\{apacite\}/,'natbib handles the citations')
  // without natbib, apacite comes after hyperref, which breaks its \cite when loaded later
  const plain=convertDocument(convertDocument(preprint.replace('\\usepackage{natbib}\n',''),{template:'agu',journal:GRL}).text,{template:'article'}).text
  assert.ok(plain.indexOf('\\usepackage{apacite}')>plain.indexOf('\\usepackage{hyperref}'))
})

test('no word of the text is lost in article -> AGU -> article', () => {
  const words=text=>(text.replace(/\\[A-Za-z@]+/g,' ').match(/[\p{L}\p{N}]+/gu)??[]).reduce((m,w)=>m.set(w,(m.get(w)??0)+1),new Map())
  const lost=(from,to)=>{const have=words(to);return [...words(from)].filter(([w,n])=>(have.get(w)??0)<n).map(([w])=>w)}
  for(const doc of [blank,preprint,fixture('bibliography.tex')]){
    const agu=convertDocument(doc,{template:'agu',journal:GRL}).text
    assert.deepEqual(lost(doc,agu),[])
    assert.deepEqual(lost(doc,convertDocument(agu,{template:'article'}).text),[])
  }
})

test('AGU -> article -> AGU keeps the title block, key points and body of a real manuscript', () => {
  const agu=fixture('agu/dummy_grl.tex')
  const article=convertDocument(agu,{template:'article'}).text
  assert.match(article,/\\section\*\{Key Points\}\n\\begin\{itemize\}/)
  assert.match(article,/\\section\*\{Acknowledgments\}/)
  const again=convertDocument(article,{template:'agu',journal:GRL}).text
  assert.deepEqual(titleBlock(again),titleBlock(agu))
  assert.equal(between(again,'\\section{Introduction}','\\section*{Open Research}'),between(agu,'\\section{Introduction}','\\section*{Open Research}'))
  assert.match(again,/^\\acknowledgments$/m)
})

test('commented-out commands are ignored', () => {
  const source=String.raw`\documentclass{article}
% \usepackage{natbib}
% \title{Wrong title}
\title{Right title}
\begin{document}
\maketitle
Text \citep{k}.
\end{document}
`
  const {text,changes}=convertDocument(source,{template:'agu',journal:GRL})
  assert.ok(text.includes('\\title{Right title}'))
  assert.ok(text.includes('% \\usepackage{natbib}\n'))
  assert.ok(text.includes('Text \\citep{k}.'),'natbib was never loaded, so its commands are left alone')
  assert.ok(!changes.some(c=>/natbib/.test(c)))
})

test('natbib citations and notes become apacite commands', () => {
  const source=String.raw`\documentclass{article}
\usepackage{amsmath,natbib}
\begin{document}
\citep[e.g.][p.~2]{a,b} \citep[p.~3]{c} \citet{d} \citep[see][]{e} \citeyearpar{f} \citealp{g}
\end{document}
`
  const {text,changes}=convertDocument(source,{template:'agu',journal:GRL})
  assert.ok(text.includes('\\cite<e.g.>[p.~2]{a,b} \\cite[p.~3]{c} \\citeA{d} \\cite<see>{e} \\citeyear{f} \\citeNP{g}'))
  assert.ok(text.includes('% \\usepackage{natbib} % agujournal2019 loads apacite for citations\n\\usepackage{amsmath}'))
  assert.ok(changes.includes('Converted 6 citation command(s) to \\cite / \\citeA'))
})

test('a biblatex bibliography becomes a BibTeX one', () => {
  const {text}=convertDocument(fixture('bibliography.tex'),{template:'agu',journal:GRL})
  assert.match(text,/^\\bibliography\{references\}$/m)
  assert.match(text,/^% \\usepackage\[backend=biber\]\{biblatex\}/m)
  assert.match(text,/^% \\addbibresource\{references\.bib\}/m)
  assert.doesNotMatch(text.replace(/^%.*$/gm,''),/\\printbibliography|\\addbibresource|biblatex/)
})

test('authblk authors keep their affiliation numbers', () => {
  const source=String.raw`\documentclass{article}
\usepackage{authblk}
\title{T}
\author[1]{A. One}
\author[1,2]{B. Two}
\affil[1]{First Place}
\affil[2]{Second Place}
\begin{document}
\maketitle
Body.
\end{document}
`
  const {text}=convertDocument(source,{template:'agu',journal:GRL})
  assert.ok(text.includes('\\authors{A. One\\affil{1} and B. Two\\affil{1,2}}\n\n\\affiliation{1}{First Place}\n\\affiliation{2}{Second Place}'))
  assert.match(text,/^% \\usepackage\{authblk\}/m)
})

test('the title block goes before an abstract written ahead of \\maketitle', () => {
  const source='\\documentclass{revtex4-2}\n\\begin{document}\n\\title{T}\n\\begin{abstract}\nA.\n\\end{abstract}\n\\maketitle\nBody.\n\\end{document}\n'
  const {text,warnings}=convertDocument(source,{template:'agu',journal:GRL})
  assert.ok(text.indexOf('\\end{keypoints}')<text.indexOf('\\begin{abstract}'))
  assert.equal(text.match(/\\begin\{abstract\}/g).length,1)
  assert.ok(warnings.some(w=>/revtex4-2/.test(w)))
})

test('an unbalanced brace is left alone instead of swallowing the document', () => {
  const source='\\documentclass{article}\n\\author{Unclosed\n\\begin{document}\nKeep this text.\n\\end{document}\n'
  const {text}=convertDocument(source,{template:'agu',journal:GRL})
  assert.ok(text.includes('\\author{Unclosed'))
  assert.ok(text.includes('Keep this text.'))
})

test('documents that cannot be switched say why', () => {
  assert.throws(()=>convertDocument('Just text',{template:'agu',journal:GRL}),TemplateError)
  assert.throws(()=>convertDocument(blank,{template:'agu'}),TemplateError)
  assert.equal(detectTemplate('no class').template,null)
})
