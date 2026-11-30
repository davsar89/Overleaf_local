import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {convertDocument,detectTemplate,lineNumbers,matchJournal,setLineNumbers,templateFileName,TemplateError} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'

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
  const {text,changes}=convertDocument(agu,{template:'agu',journal:'JGR: Space Physics'})
  assert.deepEqual(changes,['Added the fixes agujournal2019 needs with current LaTeX (tables, and citations with hyperref)','Journal: JGR: Space Physics'])
  const fix=between(text,'% Fixes agujournal2019','\\makeatother')+'\\makeatother\n'
  assert.match(fix,/\\vcenter@text[^]*\\def\\hyper@nopatch@bib\{\}/)
  assert.equal(text.replace(fix,''),agu.replace('\\journalname{Enter journal name here}','\\journalname{JGR: Space Physics}'))
  assert.deepEqual(convertDocument(text,{template:'agu',journal:'JGR: Space Physics'}),{text,changes:[],warnings:[]})
  // an article becomes a preprint: only the layout lines it lacks are added, once
  const preprint=convertDocument(blank,{template:'article'})
  assert.deepEqual(preprint.changes,['Added \\pdfoutput=1 (arXiv compiles with pdfLaTeX)','Added \\usepackage[margin=2.5cm]{geometry}'])
  assert.equal(preprint.text,blank.replace('\\documentclass{article}\n','\\pdfoutput=1\n\\documentclass{article}\n\\usepackage[margin=2.5cm]{geometry}\n'))
  assert.deepEqual(convertDocument(preprint.text,{template:'article'}),{text:preprint.text,changes:[],warnings:[]})
})

test('line numbers: on in every draft a switch makes, and a toggle that corrections respect', () => {
  const active=text=>text.replace(/^%.*$/gm,'').match(/\\(?:no)?linenumbers\b/g)??[]
  // an article: lineno at the end of the preamble, then back off (lineno stays loaded, unused)
  assert.equal(lineNumbers(blank),false)
  const on=setLineNumbers(blank,true)
  assert.equal(on.change,'Turned line numbers on')
  assert.ok(on.text.includes('\\date{October 2026}\n\n\\usepackage{lineno}\n\\linenumbers\n\\begin{document}'))
  assert.deepEqual(setLineNumbers(on.text,true),{text:on.text,change:null})
  const off=setLineNumbers(on.text,false).text
  assert.equal(lineNumbers(off),false)
  assert.deepEqual(active(off),[])
  assert.equal(setLineNumbers(off,true).text,on.text)
  // a correction keeps them off; a switch to the preprint turns them on
  assert.deepEqual(active(convertDocument(off,{template:'article'}).text),[])
  // AGU: the switch adds \linenumbers; off removes it and the class option
  const agu=convertDocument(blank,{template:'agu',journal:GRL}).text
  assert.equal(lineNumbers(agu),true)
  const aguOff=setLineNumbers(agu,false).text
  assert.deepEqual(active(aguOff),[])
  assert.deepEqual(active(convertDocument(aguOff,{template:'agu',journal:GRL}).text),[])
  assert.equal(lineNumbers(convertDocument(aguOff,{template:'article'}).text),true)
  const option=setLineNumbers('\\documentclass[draft,linenumbers]{agujournal2019}\n\\begin{document}\n\\end{document}\n',false).text
  assert.match(option,/^\\documentclass\[draft\]\{agujournal2019\}$/m)
  // Copernicus numbers lines in its manuscript class; off is \nolinenumbers starting the body
  const gmd=convertDocument(blank,{template:'gmd'}).text
  assert.equal(lineNumbers(gmd),true)
  const gmdOff=setLineNumbers(gmd,false).text
  assert.ok(gmdOff.includes('\\begin{document}\n\\nolinenumbers\n'))
  assert.equal(lineNumbers(gmdOff),false)
  assert.equal(setLineNumbers(gmdOff,true).text,gmd)
  assert.equal(lineNumbers(convertDocument(gmdOff,{template:'gmd'}).text),false)
  const article=convertDocument(gmdOff,{template:'article'}).text
  assert.equal(lineNumbers(article),true)
  assert.deepEqual(active(article),['\\linenumbers'])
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
  assert.doesNotMatch(back.replace(/^%.*$/gm,''),/\\journalname|\\draftfalse|\\begin\{keypoints\}|vcenter@text/)
  assert.doesNotMatch(back,/=[^=\n]*=|Plain Language Summary|Open Research/)
  assert.equal(detectTemplate(back).journal,GRL)
  // the preprint numbers its lines too: one \linenumbers, with lineno, at the end of the preamble
  assert.equal(back.replace(/^%.*$/gm,'').match(/\\linenumbers/g).length,1)
  assert.match(back,/\\usepackage\{lineno\}[^]*\n\\linenumbers\n\\begin\{document\}/)
  // and another round trip leaves them as they are
  const again=convertDocument(convertDocument(back,{template:'agu',journal:GRL}).text,{template:'article'}).text
  const numbering=text=>text.split('\n').filter(line=>/lineno|linenumbers/.test(line))
  assert.deepEqual(numbering(again),numbering(back))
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

// Words of `from` missing from `to`; control-sequence and environment names are markup, comments count.
const words=text=>(text.replace(/\\(?:begin|end)\s*\{[^}]*\}/g,' ').replace(/\\[A-Za-z@]+/g,' ').match(/[\p{L}\p{N}]+/gu)??[]).reduce((m,w)=>m.set(w,(m.get(w)??0)+1),new Map())
const lost=(from,to)=>{const have=words(to);return [...words(from)].filter(([w,n])=>(have.get(w)??0)<n).map(([w])=>w)}

test('no word of the text is lost in article -> AGU -> article', () => {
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

test("a $' title, an empty \\date, natbib with geometry on one line and an AGU preamble title survive", () => {
  const source=String.raw`\documentclass{article}
\usepackage{amsmath,natbib,geometry}
\title{The $k$'s law}
\date{}
\begin{document}
\maketitle
\citet{k} said.
\bibliography{refs}
\end{document}
`
  const agu=convertDocument(source,{template:'agu',journal:GRL}).text
  assert.ok(agu.includes("\\title{The $k$'s law}\n"))
  assert.equal(agu.match(/\\end\{document\}/g).length,1)
  const {text}=convertDocument(agu,{template:'article'})
  assert.match(text,/^\\date\{\}$/m)
  assert.match(text,/^\\usepackage\{geometry\}$/m)
  assert.doesNotMatch(text.replace(/^%.*$/gm,''),/natbib/)
  const preambleTitle='\\documentclass[draft]{agujournal2019}\n\\title{T}\n\\begin{document}\nBody.\n\\end{document}\n'
  const article=convertDocument(preambleTitle,{template:'article'}).text
  assert.ok(article.indexOf('\\maketitle')>article.indexOf('\\begin{document}'))
})

test('documents that cannot be switched say why', () => {
  assert.throws(()=>convertDocument('Just text',{template:'agu',journal:GRL}),TemplateError)
  assert.throws(()=>convertDocument(blank,{template:'agu'}),TemplateError)
  assert.equal(detectTemplate('no class').template,null)
})

test('journal names are matched however they are written', () => {
  for(const [written,journal] of [['GRL',GRL],['Geophys. Res. Lett.',GRL],['geophysical research letters',GRL],['{\\it Geophysical Research Letters}',GRL],
    ['Journal of Geophysical Research: Space Physics','JGR: Space Physics'],['JGR-Oceans','JGR: Oceans'],['JGR: Atmospheres','JGR: Atmospheres'],
    ['G-Cubed','Geochemistry, Geophysics, Geosystems'],['G3','Geochemistry, Geophysics, Geosystems'],['JAMES','Journal of Advances in Modeling Earth Systems (JAMES)'],
    ['Journal of Geophysical Research: Machine Learning and Computation','JGR: Machine Learning and Computation'],
    ['Paleoceanography','Paleoceanography and Paleoclimatology'],['Earth’s Future',"Earth's Future"],['Geohealth','GeoHealth'],
    ['Enter journal name here',null],['Journal of Geophysical Research',null],['Nature',null]])
    assert.equal(matchJournal(written),journal,written)
})

test('an AGU paper gets a Plain Language Summary placeholder where its journal asks for one', () => {
  const paper=String.raw`\documentclass[draft]{agujournal2019}
\journalname{JGR: Atmospheres}
\begin{document}
\title{Waves}
\authors{Ada Lovelace\affil{1}}
\affiliation{1}{University of Bergen}
\correspondingauthor{Ada Lovelace}{ada@uib.no}
\begin{keypoints}
\item A result.
\end{keypoints}
\begin{abstract}
Abstract.
\end{abstract}
\section{Intro}
Text.
\end{document}
`
  // AGU's checklist and text requirements, beyond the template's older list
  for(const journal of ['JGR: Atmospheres','JGR: Machine Learning and Computation','Space Weather'])
    assert.match(convertDocument(paper,{template:'agu',journal}).text,/\\section\*\{Plain Language Summary\}/,journal)
  assert.doesNotMatch(convertDocument(paper,{template:'agu',journal:'Tectonics'}).text,/Plain Language Summary/)
})

test('a switch writes next to the document, named for the template', () => {
  for(const [path,template,expected] of [['main.tex','agu','main_agu.tex'],['main_agu.tex','agu','main_agu.tex'],['main_agu.tex','article','main_arxiv.tex'],
    ['main_AGU.tex','article','main_arxiv.tex'],['main_arxiv.tex','agu','main_agu.tex'],['main_article.tex','article','main_arxiv.tex'],['paper/My Paper.v2.TEX','agu','paper/My Paper.v2_agu.TEX'],['main_article.ltx','agu','main_agu.ltx'],['dir.v1/main','agu','dir.v1/main_agu']])
    assert.equal(templateFileName(path,template),expected,path)
})

// AGU documents as people write them: older AGU classes, journal abbreviations, article habits inside
// the AGU class. Each must come out in agujournal2019 for the journal, need nothing on a second pass,
// and keep every word (but the journal name it replaces and the headings AGU prints itself).
const variants={
  'older agujournal class, "GRL", an article title block, natbib, agufull08':[String.raw`\documentclass[draft,linenumbers]{agujournal}
\usepackage[round]{natbib}
\journalname{GRL}
\begin{document}
\title{Coastal upwelling}
\author{Ada Lovelace\\University of Bergen\\ada@uib.no}
\maketitle
\begin{abstract}
We measure upwelling.
\end{abstract}
\section{Introduction}
Cold water rises \citep{kim2020}, as \citet{lee2019} showed.
\section*{Data Availability Statement}
Data are at Zenodo.
\section*{Acknowledgements}
We thank the crew.
\bibliographystyle{agufull08}
\bibliography{refs}
\end{document}
`,GRL,({text})=>{
    for(const line of ['\\documentclass[draft,linenumbers]{agujournal2019}','\\journalname{Geophysical Research Letters}','\\authors{Ada Lovelace\\affil{1}}',
      '\\affiliation{1}{University of Bergen}','\\correspondingauthor{Ada Lovelace}{ada@uib.no}','\\section*{Open Research Section}','\\acknowledgments',
      '\\section*{Plain Language Summary}','% \\bibliographystyle{agufull08} % agujournal2019 sets the bibliography style'])
      assert.ok(text.split('\n').includes(line),`missing line: ${line}`)
    assert.ok(text.includes('Cold water rises \\cite{kim2020}, as \\citeA{lee2019} showed.'))
    // line numbers come from the class option
    assert.doesNotMatch(text.replace(/^%.*$/gm,''),/\\maketitle|\\linenumbers|natbib|\\author\{/)
  }],
  'agujournal2019 with \\maketitle, two \\journalname lines, apacite with natbibapa, missing title pieces':[String.raw`\documentclass[draft]{agujournal2019}
\usepackage[natbibapa]{apacite}
\journalname{Water Resources Research}
\journalname{JGR: Oceans}
\draftfalse
\begin{document}
\title{Groundwater}
\authors{A. One\affil{1}}
\affiliation{1}{Somewhere}
\maketitle
\section{Introduction}
Water flows \citep{x}.
\section*{Open Research}
Code at GitHub.
\section*{Conflict of Interest}
None.
\acknowledgments
Thanks.
\bibliography{refs}
\end{document}
`,'JGR: Oceans',({text})=>{
    for(const line of ['\\journalname{JGR: Oceans}','% \\journalname{JGR: Oceans} % a second \\journalname','% \\usepackage[natbibapa]{apacite} % agujournal2019 loads apacite itself',
      '\\correspondingauthor{=name=}{=email address=}','% \\maketitle % agujournal2019 has no \\maketitle; its title commands typeset themselves'])
      assert.ok(text.split('\n').includes(line),`missing line: ${line}`)
    // a correction leaves line numbers as they are (Change template's toggle owns them)
    assert.doesNotMatch(text,/\\linenumbers/)
    assert.ok(text.includes('Water flows \\cite{x}.'))
    // in AGU's order; JGR: Oceans asks for a Plain Language Summary
    const order=['\\affiliation{1}','\\correspondingauthor','\\begin{keypoints}','\\begin{abstract}','Plain Language Summary','\\section{Introduction}'].map(s=>text.indexOf(s))
    assert.deepEqual(order,[...order].sort((a,b)=>a-b))
    assert.ok(!order.includes(-1))
  }],
  'AGUTeX':[String.raw`\documentclass[draft,jgrga]{agutex}
\authorrunninghead{ONE ET AL.}
\titlerunninghead{OCEAN MIXING}
\authoraddr{A. One, Somewhere.}
\begin{document}
\title{Ocean mixing}
\authors{A. One\altaffilmark{1} and B. Two\altaffilmark{2}}
\altaffiltext{1}{First Place.}
\altaffiltext{2}{Second Place.}
\begin{abstract}
Mixing matters.
\end{abstract}
\begin{article}
\section{Introduction}
Text \cite{k}.
\begin{acknowledgments}
We thank B.
\end{acknowledgments}
\bibliographystyle{agu08}
\bibliography{refs}
\end{article}
\end{document}
`,'JGR: Oceans',({text,warnings})=>{
    for(const line of ['\\documentclass[draft]{agujournal2019}','\\authors{A. One\\affil{1} and B. Two\\affil{2}}','\\affiliation{1}{First Place.}',
      '\\affiliation{2}{Second Place.}','% \\begin{article} % AGUTeX only, not in agujournal2019','% \\end{article} % AGUTeX only, not in agujournal2019','\\acknowledgments'])
      assert.ok(text.split('\n').includes(line),`missing line: ${line}`)
    assert.doesNotMatch(text.replace(/^%.*$/gm,''),/altaffil|authoraddr|runninghead|bibliographystyle/)
    assert.ok(warnings.some(w=>/AGUTeX/.test(w)))
  }],
  'an article that already has an AGU title block':[String.raw`\documentclass{article}
\providecommand{\authors}[1]{#1}
\title{Sea ice}
\begin{document}
\authors{C. Three}
\maketitle
Ice melts.
\end{document}
`,GRL,({text})=>{
    assert.equal(text.match(/^\\authors\{/gm).length,1)
    assert.ok(text.indexOf('\\title{Sea ice}')>text.indexOf('\\begin{document}'))
    assert.ok(text.indexOf('\\title{Sea ice}')<text.indexOf('\\authors{C. Three}'))
    assert.match(text,/^% \\documentclass\{article\} % kept for the article version$/m)
  }],
  'a byte order mark, CRLF lines and no final newline':['\uFEFF'+blank.replace(/\n/g,'\r\n').trimEnd(),GRL,({text})=>{
    assert.ok(!text.includes('\r'))
    assert.ok(text.includes('\\section{Introduction}\nUpwelling brings cold water up, as \\cite{smith} showed.'))
  }],
  'a commented-out class and journal, four key points, "Competing interests"':[String.raw`% \documentclass{article}
\documentclass{agujournal2019}
% \journalname{GRL}
\begin{document}
\title{T}
\authors{A. Author}
\affiliation{1}{Place}
\correspondingauthor{A. Author}{a@b.org}
\begin{keypoints}
\item One.
\item Two.
\item Three.
\item Four.
\end{keypoints}
\begin{abstract}
Abstract.
\end{abstract}
\section{Intro}
Text.
\section*{Open Research}
Data.
\section*{Competing interests}
None.
\acknowledgments
Thanks.
\end{document}
`,'Tectonics',({text,changes,warnings})=>{
    assert.ok(text.includes('% \\journalname{GRL}\n'))
    assert.match(text,/^\\journalname\{Tectonics\}$/m)
    // Tectonics asks for no Plain Language Summary, and the rest is there
    assert.doesNotMatch(text,/Plain Language Summary|=enter|Conflict of Interest/)
    assert.deepEqual(changes,['Added the fixes agujournal2019 needs with current LaTeX (tables, and citations with hyperref)','Journal: Tectonics'])
    assert.ok(warnings.some(w=>/up to three key points/.test(w)))
  }],
  '\\RequirePackage{natbib}':[String.raw`\documentclass{article}
\RequirePackage[numbers]{natbib}
\begin{document}
\section{Intro}
Text \citep{a}.
\end{document}
`,GRL,({text})=>{
    assert.match(text,/^% \\RequirePackage\[numbers\]\{natbib\} % agujournal2019 loads apacite for citations$/m)
    assert.ok(text.includes('Text \\cite{a}.'))
  }],
}

test('AGU variants come out in agujournal2019, need nothing on a second pass and lose no word', () => {
  for(const [name,[source,journal,check]] of Object.entries(variants)){
    const result=convertDocument(source,{template:'agu',journal})
    const {template,documentClass,journal:detected}=detectTemplate(result.text)
    assert.deepEqual([template,documentClass,detected],['agu','agujournal2019',journal],name)
    const again=convertDocument(result.text,{template:'agu',journal})
    assert.equal(again.text,result.text,`${name}: a second pass changes it`)
    assert.deepEqual(again.changes,[],name)
    const kept=source.replace(/\\journalname\{[^}]*\}/g,'').replace(/\\section\*?\{Acknowledge?ments?\}/g,'')
    assert.deepEqual(lost(kept,result.text),[],name)
    check(result)
  }
  assert.deepEqual(detectTemplate(variants['older agujournal class, "GRL", an article title block, natbib, agufull08'][0]),
    {template:'agu',documentClass:'agujournal',journal:GRL,journalText:'GRL'})
})

test('a .bib name with a space gets a warning, and a multi-line short title stays commented out', () => {
  const source=String.raw`\documentclass{article}
\usepackage{biblatex}
\addbibresource{My Refs.bib}
\title[Short
title]{A long title}
\author{Ada Lovelace}
\begin{document}
\maketitle
Text.
\printbibliography
\end{document}
`
  const {text,warnings}=convertDocument(source,{template:'agu',journal:GRL})
  assert.ok(warnings.includes('BibTeX can\'t read "My Refs.bib": rename it without spaces.'),JSON.stringify(warnings))
  assert.match(text,/^% short title: Short title$/m)
  assert.doesNotMatch(text,/^title\]/m)
})
