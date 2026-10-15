import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {convertDocument, detectTemplate, inlineBibliography, templateFileName, TEMPLATES} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'

const nativeAgu = fs.readFileSync(new URL('fixtures/copernicus/native-agu.tex', import.meta.url), 'utf8')
const nativeGmd = fs.readFileSync(new URL('fixtures/copernicus/native-gmd.tex', import.meta.url), 'utf8')
const active = text => text.replace(/^%.*$/gm, '')
const switchTo = (text, template) => convertDocument(text, { template, journal: 'Geophysical Research Letters' })

for (const journal of ['gmd', 'acp']) {
  test(`${journal}: native AGU cycles preserve filled sections and their placement`, () => {
    let text = nativeAgu
    const lengths = []
    for (let cycle = 0; cycle < 4; cycle++) {
      text = switchTo(text, journal).text
      const code = active(text)
      for (const token of nativeAgu.match(/[A-Z]+TOKEN/g)) assert.ok(code.includes(token), token)
      assert.ok(code.indexOf('\\end{abstract}') < code.indexOf('\\section{Introduction}'))
      assert.ok(code.indexOf('\\section{Results}') < code.indexOf('\\section{Key Points}'))
      assert.ok(code.indexOf('\\section{Plain Language Summary}') < code.indexOf('\\section{Conclusions}'))
      assert.match(code, /\\begin\{acknowledgements\}/)
      assert.equal(switchTo(text, journal).text, text)
      lengths.push((text.match(/^%/gm) ?? []).length)
      text = switchTo(text, 'agu').text
      const back = active(text)
      assert.ok(back.indexOf('\\begin{keypoints}') < back.indexOf('\\begin{abstract}'))
      assert.ok(back.indexOf('\\section*{Plain Language Summary}') < back.indexOf('\\section{Introduction}'))
      assert.match(back, /\\section\*\{Open Research Section\}/)
    }
    assert.equal(lengths[3], lengths[2], 'unchanged cycles do not accumulate preserved comments')
  })
  test(`${journal}: native author prefix/suffix, affiliations and email survive AGU`, () => {
    const author = '\\Author[1,2][ada@example.org](Dr.)(Jr.){Ada}{de Lovelace}'
    const input = nativeGmd.replace('[gmd,manuscript]', `[${journal},manuscript]`).replace('\\Author[1,2][ada@example.org]{Ada}{de Lovelace}', author)
    const agu = switchTo(input, 'agu')
    assert.doesNotMatch(active(agu.text), /\\Author\[/)
    assert.ok(active(agu.text).includes('Dr. Ada de Lovelace Jr.'))
    const back = switchTo(agu.text, journal).text
    assert.ok(back.includes(author))
    assert.equal(switchTo(back, journal).text, back)
  })
}

test('unmatched correspondence stays visible without assigning an author and returns to AGU', () => {
  const input = nativeAgu.replace('\\correspondingauthor{Ada Lovelace}', '\\correspondingauthor{A. Lovelace}')
  const result = switchTo(input, 'gmd')
  assert.match(active(result.text), /\\thanks\{Correspondence requiring author matching: A\. Lovelace/)
  assert.doesNotMatch(active(result.text), /\\Author\[[^\]]*\]\[ada@example.org\]/)
  assert.ok(switchTo(result.text, 'gmd').warnings.some(w => w.includes('did not exactly match')))
  assert.equal(switchTo(result.text, 'gmd').text, result.text)
  const back = switchTo(result.text, 'agu').text
  assert.match(active(back), /\\correspondingauthor\{A\. Lovelace\}\{ada@example.org\}/)
  assert.doesNotMatch(active(back), /Correspondence requiring author matching/)
})

test('legacy correspondence without Author email remains visible and preserves the short title', () => {
  const input = nativeGmd.replace('[ada@example.org]', '').replace('\\title{Transport Model v1.0: TITLETOKEN}', '\\title[Short model]{Transport Model v1.0: TITLETOKEN}').replace('\\maketitle', '\\correspondence{A. Lovelace (ada@example.org)}\n\\maketitle')
  const result = switchTo(input, 'gmd')
  assert.match(active(result.text), /\\thanks\{Correspondence requiring author matching: A\. Lovelace \(ada@example.org\)\}/)
  assert.equal(switchTo(result.text, 'gmd').text, result.text)
  assert.ok(result.warnings.some(w => w.includes('did not exactly match')))
})

test('availability child subsections move together and early statements move after conclusions', () => {
  const statement = '\\codedataavailability{ARCHIVETOKEN gives code and data access.}'
  const base = nativeGmd.replace(statement, '')
  const early = switchTo(base.replace('\\introduction', statement + '\n\\introduction'), 'gmd').text
  assert.ok(early.indexOf('CONCLUSIONTOKEN') < early.indexOf(statement))
  assert.ok(early.indexOf(statement) < early.indexOf('\\appendix'))
  const nested = switchTo(base.replace('\\noappendix', '\\section*{Code and data availability}\nARCHIVETOKEN\n\\subsection*{Model code}\nSUBCODETOKEN DOI and licence.\n\\noappendix'), 'gmd').text
  assert.ok(nested.indexOf('SUBCODETOKEN') < nested.indexOf('\\appendix'))
  assert.ok(nested.includes('\\subsection*{Model code}'))
  assert.ok(!switchTo(nested, 'gmd').warnings.some(w => w.includes('Unnumbered main-text')))
  assert.equal(switchTo(nested, 'gmd').text, nested)
})

test('late declarations move before acknowledgements and unresolved constructs keep warnings', () => {
  const declaration = '\\authorcontribution{CONTRIBUTIONTOKEN identifies the work of both authors.}'
  const input = nativeGmd.replace(declaration, '').replace('\\end{acknowledgements}', '\\end{acknowledgements}\n' + declaration)
  const result = switchTo(input, 'gmd').text
  assert.ok(result.indexOf(declaration) < result.indexOf('\\begin{acknowledgements}'))
  const warningInput = result.replace('\\section{Results}', '\\section*{Results}').replace('\\begin{document}', '\\def\\model{Model}\n\\usepackage{xcolor}\n\\begin{document}').replace('\\conclusions', '\\input{sections/citations}\n\\conclusions')
  for (let text = warningInput, n = 0; n < 2; n++) {
    const checked = switchTo(text, 'gmd')
    for (const snippet of ['Unnumbered', 'custom commands', 'Included files', 'xcolor']) assert.ok(checked.warnings.some(w => w.includes(snippet)), snippet)
    text = checked.text
  }
  const unsupported = switchTo(nativeGmd.replace('METHODSTOKEN', '\\chem{CO_2} \\unit{m} \\begin{reaction}a=b\\end{reaction} METHODSTOKEN'), 'agu')
  assert.ok(unsupported.warnings.some(w => w.includes('compilation may fail') && w.includes('\\chem') && w.includes('reaction')))
  assert.ok(switchTo(unsupported.text, 'agu').warnings.some(w => w.includes('compilation may fail')))
})

test('deleted active bibliography style still restores the saved style', () => {
  const input = String.raw`\documentclass{article}
\usepackage{natbib}
\begin{document}
Text.
\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}`
  const converted = switchTo(input, 'gmd').text.replace(/^\\bibliographystyle\{copernicus\}.*\n/m, '')
  assert.match(active(switchTo(converted, 'article').text), /\\bibliographystyle\{plainnat\}/)
})

test('appendix environments stay outside statements and after availability', () => {
  for (const env of ['appendices', 'subappendices']) {
    const input = String.raw`\documentclass{article}
\usepackage{appendix}
\begin{document}
\section{Conclusions} Done.
\section*{Code and data availability} Archived.
\begin{ENV}
\section{Extra} Text.
\end{ENV}
\section*{Acknowledgements} Thanks.
\end{document}`.replaceAll('ENV', env)
    const result = switchTo(input, 'gmd').text
    assert.match(result, /\\codedataavailability\{Archived\.\s*\}/)
    assert.ok(result.indexOf('\\codedataavailability') < result.indexOf(`\\begin{${env}}`))
    assert.ok(result.indexOf(`\\begin{${env}}`) < result.indexOf(`\\end{${env}}`))
    assert.equal(switchTo(result, 'gmd').text, result)
    const ackBefore = switchTo(input.replace('\\section*{Acknowledgements} Thanks.\n', '').replace(`\\begin{${env}}`, `\\section*{Acknowledgements} Thanks.\n\\begin{${env}}`), 'gmd').text
    assert.match(ackBefore, /\\begin\{acknowledgements\}\s*Thanks\.\s*\\end\{acknowledgements\}/)
  }
})

test('unrelated AGU commands do not receive Copernicus conversion warnings', () => {
  const input = nativeAgu.replace('\\usepackage{lineno}', '\\usepackage{lineno,siunitx,hhline}').replace('METHODSTOKEN', '\\unit{\\metre} METHODSTOKEN')
  assert.ok(!switchTo(input, 'agu').warnings.some(w => w.includes('Copernicus-only')))
  assert.ok(!switchTo(String.raw`\documentclass{article}\begin{document}\unit{m}\end{document}`, 'article').warnings.some(w => w.includes('Copernicus-only')))
})

test('a local subappendix in Methods does not pull availability into the main text', () => {
  const input = nativeGmd.replace('METHODSTOKEN defines the model.', 'METHODSTOKEN defines the model.\n\\begin{subappendices}\n\\section{Local derivation} Details.\n\\end{subappendices}')
  const result = switchTo(input, 'gmd').text
  assert.ok(result.indexOf('CONCLUSIONTOKEN') < result.indexOf('\\codedataavailability'))
  assert.equal(result, input)
})

test('both AGU draft modes are retained without leaking commands to another class', () => {
  const input = nativeAgu.replace('\\draftfalse', '\\drafttrue')
  for (const template of ['article', 'gmd', 'acp']) {
    const result = switchTo(input, template).text
    assert.doesNotMatch(active(result), /\\draft(?:true|false)/)
    const back = active(switchTo(result, 'agu').text)
    assert.match(back, /\\drafttrue/)
    assert.doesNotMatch(back, /\\draftfalse/)
  }
})

test('availability precedes the final subappendix when an earlier local one exists', () => {
  const input = nativeGmd.replace('METHODSTOKEN defines the model.', 'METHODSTOKEN defines the model.\n\\begin{subappendices}\n\\section{Local derivation} Details.\n\\end{subappendices}').replace('\\appendix\n', '\\begin{subappendices}\n').replace('\\noappendix', '\\end{subappendices}')
  const result = switchTo(input, 'gmd').text
  assert.ok(result.indexOf('CONCLUSIONTOKEN') < result.indexOf('\\codedataavailability'))
  assert.ok(result.indexOf('\\codedataavailability') < result.lastIndexOf('\\begin{subappendices}'))
  assert.equal(result, input)
})

test('non-exact natbib citation variants give a conversion warning', () => {
  for (const cite of ['\\citealt', '\\citet*', '\\Citet']) {
    const input = nativeGmd.replace('\\citet{einstein1905}', cite + '{einstein1905}')
    assert.ok(switchTo(input, 'agu').warnings.some(w => w.includes('cannot preserve every natbib')))
  }
})

const source = String.raw`\documentclass{article}
\usepackage{authblk,geometry,graphicx,natbib}
\title{Ocean Model v1.2: transport}
\author[1]{Ada Lovelace}
\author[1,2]{René García}
\affil[1]{University of Bergen}
\affil[2]{Institute of {Atmospheric} Science}
\date{October 2026}
\begin{document}
\maketitle
\begin{abstract}We evaluate transport.\end{abstract}
\section{Introduction}
Transport follows \citep[e.g.][p.~2]{einstein1905} and \citet{einstein1905}.
\input{sections/methods}
\section{Conclusions}
The model conserves mass.
\section*{Data availability}
Data are archived at the cited DOI.
\section*{Code availability}
Code version 1.2 is archived under an MIT licence.
\appendix
\section{Extra details}
Appendix text.
\section*{Author contributions}
Ada developed the model; René evaluated it.
\section*{Conflict of Interest}
The authors report their declarations here.
\section*{Acknowledgements}
We thank the crew.
\bibliographystyle{plainnat}
\bibliography{references,extra}
\end{document}
`
const body = ['Transport follows', '\\input{sections/methods}', 'The model conserves mass.', 'Data are archived at the cited DOI.', 'Code version 1.2 is archived under an MIT licence.', 'Appendix text.', 'Ada developed the model; René evaluated it.', 'The authors report their declarations here.', 'We thank the crew.']
for (const template of ['gmd','acp']) {
  test(`${template}: article conversion, content preservation and idempotence`, () => {
    const result = convertDocument(source,{template})
    assert.equal(detectTemplate(result.text).template,template)
    assert.ok(result.text.includes(`\\documentclass[${template},manuscript]{copernicus}`))
    assert.match(result.text,/\\Author\[1\]\{Ada\}\{Lovelace\}/)
    assert.match(result.text,/\\Author\[1,2\]\{René\}\{García\}/)
    assert.match(result.text,/\\affil\[2\]\{Institute of \{Atmospheric\} Science\}/)
    assert.ok(result.text.includes('\\bibliographystyle{copernicus}'))
    assert.ok(result.text.includes('\\bibliography{references,extra}'))
    assert.ok(result.warnings.some(w=>w.includes('given-name')))
    for (const s of body) assert.ok(result.text.includes(s),s)
    if (template === 'gmd') assert.ok(result.text.indexOf('\\codedataavailability') < result.text.indexOf('\\appendix'))
    assert.deepEqual(convertDocument(result.text,{template}).changes,[])
    assert.equal(convertDocument(result.text,{template}).text,result.text)
    const article = convertDocument(result.text,{template:'article'}).text
    for (const s of body) assert.ok(article.includes(s),s)
    assert.match(article,/\\usepackage\{authblk,geometry,natbib\}/)
    assert.match(article,/\\date\{October 2026\}/)
    assert.doesNotMatch(article.replace(/^%.*$/gm,''),/\\Author\[/)
    const again = convertDocument(article,{template}).text
    for (const s of body) assert.ok(again.includes(s),s)
  })
  test(`${template}: AGU conversion handles apacite notes and keeps populated sections`,()=>{
    const agu=convertDocument(source,{template:'agu',journal:'Geophysical Research Letters'}).text
      .replace('=enter key point 1 here=','A measured result.').replace('=Enter your Plain Language Summary here or delete this section=','Plain explanation.')
    const result=convertDocument(agu,{template})
    assert.match(result.text,/\\citep\[e.g.\]\[p\.~2\]\{einstein1905\}/)
    assert.match(result.text,/\\citet\{einstein1905\}/)
    assert.ok(result.text.includes('A measured result.'))
    assert.ok(result.text.includes('Plain explanation.'))
    const back=convertDocument(result.text,{template:'agu',journal:'Geophysical Research Letters'}).text
    assert.equal(detectTemplate(back).template,'agu')
    assert.ok(back.includes('A measured result.'))
    for(const s of body) assert.ok(back.includes(s),s)
  })
}
test('GMD and ACP are the same class with distinct journal detection and filenames',()=>{
  const gmd=convertDocument(source,{template:'gmd'}).text
  const acp=convertDocument(gmd,{template:'acp'}).text
  assert.equal(detectTemplate(acp).template,'acp')
  assert.equal(acp,gmd.replace('[gmd,manuscript]','[acp,manuscript]'))
  assert.equal(detectTemplate('\\documentclass[hess,manuscript]{copernicus}').template,null)
  assert.deepEqual(TEMPLATES.gmd.files,TEMPLATES.acp.files)
  for(const [p,t,expected] of [['folder/main_AGU.tex','gmd','folder/main_gmd.tex'],['main_gmd.tex','acp','main_acp.tex'],['main_acp.ltx','article','main_article.ltx'],['main_acp','agu','main_agu']]) assert.equal(templateFileName(p,t),expected)
})
test('native Copernicus authors, notes and metadata survive normalization and journal changes',()=>{
  const native=String.raw`\documentclass[gmd]{copernicus}
\begin{document}
\title{A {nested} title}
\Author[1,2][ada@example.org]{Ada}{de Lovelace}
\correspondence{Ada de Lovelace (ada@example.org)}
\affil[1]{First institute}
\affil[2]{Second institute}
\equalcontrib{1,2}
\runningtitle{Short title}
\runningauthor{A. de Lovelace}
\firstpage{1}
\maketitle
\begin{abstract}Abstract text.\end{abstract}
\introduction
Text.
\conclusions
Conclusions text.
\codedataavailability{Archived versions.}
\authorcontribution{Contributions.}
\competinginterests{Declarations.}
\begin{acknowledgements}Thanks.\end{acknowledgements}
\end{document}`
  const gmd=convertDocument(native,{template:'gmd'}).text
  assert.equal(gmd,native.replace('[gmd]','[gmd,manuscript]'))
  const article=convertDocument(gmd,{template:'article'}).text
  for(const s of ['Ada de Lovelace','ada@example.org','Short title','Contributions.','Declarations.','Archived versions.','Thanks.']) assert.ok(article.includes(s),s)
  const again=convertDocument(article,{template:'gmd'}).text
  assert.ok(again.includes('\\equalcontrib{1,2}'))
  assert.ok(again.includes('\\runningtitle{Short title}'))
  assert.match(again,/\\Author\[1,2\]\[ada@example.org\]/)
  assert.match(again,/\\Author\[1,2\]\[ada@example.org\]\{Ada\}\{de Lovelace\}/)
  assert.match(again,/^\\correspondence\{Ada de Lovelace \(ada@example.org\)\}$/m)
  assert.doesNotMatch(article,/\\par Correspondence:/)
  const twice=convertDocument(convertDocument(again,{template:'article'}).text,{template:'gmd'}).text
  assert.equal((twice.match(/^\\correspondence\{/gm)||[]).length,1)
  assert.equal((twice.match(/^% \\Author\[1,2\]/gm)||[]).length,1)
})
test('comments and verbatim examples are not rewritten',()=>{
  const example=String.raw`% \citeA{ignored}
\begin{verbatim}
\Author[1]{Example}{Author}
\section*{Data availability}
\citeA{literal}
\end{verbatim}`
  const text=source.replace('\\section{Introduction}',example+'\n\\section{Introduction}')
  assert.ok(convertDocument(text,{template:'gmd'}).text.includes(example))
})
test('biblatex, missing metadata, malformed input and CRLF',()=>{
  const bib=String.raw`\documentclass{article}
\usepackage{biblatex}
\addbibresource{references.bib}
\addbibresource{extra.bib}
\begin{document}
Body \textcite[see][p.~4]{einstein1905}.
\printbibliography
\end{document}`
  const result=convertDocument(bib.replace(/\n/g,'\r\n'),{template:'gmd'})
  assert.ok(result.text.includes('\\bibliography{references,extra}'))
  assert.ok(result.text.includes('\\citet[see][p.~4]{einstein1905}'))
  assert.ok(result.text.includes('\\codedataavailability{=Describe'))
  assert.ok(!result.text.includes('\r'))
  assert.equal(convertDocument(result.text,{template:'gmd'}).text,result.text)
  assert.throws(()=>convertDocument('Body',{template:'gmd'}),/documentclass/)
  assert.throws(()=>convertDocument('\\documentclass{article}',{template:'acp'}),/begin/)
  const broken='\\documentclass{article}\n\\author{Unclosed\n\\begin{document}\nKeep me.\n\\end{document}'
  assert.ok(convertDocument(broken,{template:'acp'}).text.includes('Keep me.'))
})
test('official package is present, and manual bibliographies remain intact',()=>{
  for(const name of TEMPLATES.gmd.files) assert.ok(fs.statSync(new URL('../upstream/services/web/app/templates/journal-templates/copernicus/'+name,import.meta.url)).size>0)
  const bib='\\begin{thebibliography}{1}\n\\bibitem[Einstein(1905)]{einstein1905} Reference.\n\\end{thebibliography}'
  const result=convertDocument(source.replace('\\bibliographystyle{plainnat}\n\\bibliography{references,extra}',bib),{template:'acp'})
  assert.ok(result.text.includes(bib))
})
test('article -> GMD -> article -> AGU -> GMD keeps a valid title, abstract, names and citation syntax',()=>{
  let text=fs.readFileSync(new URL('fixtures/copernicus/article.tex',import.meta.url),'utf8')
  for(const template of ['gmd','article','agu','gmd']) text=convertDocument(text,{template,journal:'Geophysical Research Letters'}).text
  const active=text.replace(/^%.*$/gm,'')
  assert.equal((active.match(/\\begin\{abstract\}/g)||[]).length,1)
  assert.equal((active.match(/\\end\{abstract\}/g)||[]).length,1)
  assert.ok(active.indexOf('\\title{')<active.indexOf('\\maketitle'))
  assert.match(active,/\\Author\[1\]\[ada@example.org\]\{Ada\}\{Lovelace\}/)
  assert.match(active,/\\Author\[1,2\]\{René\}\{García\}/)
  assert.match(active,/\\affil\[1\]\{University of Bergen, Bergen, Norway\}/)
  assert.match(active,/\\citep\[e.g.\]\[p\.~2\]\{einstein1905\}/)
  assert.doesNotMatch(active,/\\citeA|\\cite</)
})
test('short titles and an abstract before maketitle use Copernicus ordering',()=>{
  const source=String.raw`\documentclass{article}
\title[Short {title}]{Long {title}}
\author{Ada Lovelace}
\begin{document}
\begin{abstract}My abstract.\end{abstract}
\maketitle
\section{Introduction}Body.
\end{document}`
  const result=convertDocument(source,{template:'gmd'}).text
  assert.ok(result.indexOf('\\maketitle')<result.indexOf('\\begin{abstract}'))
  assert.match(result,/^\\runningtitle\{Short \{title\}\}$/m)
  assert.match(result,/^\\title\{Long \{title\}\}$/m)
  assert.equal(convertDocument(result,{template:'gmd'}).text,result)
})
for(const template of ['gmd','acp'])test(`${template}: a preamble bibliography style never pulls statements out of the document`,()=>{
  const input=source.replace('\\usepackage{authblk,geometry,graphicx,natbib}','\\usepackage{authblk,graphicx}\n\\RequirePackage[margin=2cm]{geometry}\n\\usepackage[numbers]{natbib}\n\\bibliographystyle{abbrvnat}').replace('\\bibliographystyle{plainnat}\n','')
  const converted=convertDocument(input,{template}).text
  const preamble=converted.slice(0,converted.indexOf('\\begin{document}')).replace(/^%.*$/gm,'')
  assert.doesNotMatch(preamble,/\\(?:codedataavailability|dataavailability|codeavailability|authorcontribution|competinginterests)\{/)
  const back=convertDocument(converted,{template:'article'}).text
  assert.match(back,/^\\usepackage\[margin=2cm\]\{geometry\}$/m)
  assert.match(back,/^\\usepackage\[numbers\]\{natbib\}$/m)
  assert.match(back,/^\\bibliographystyle\{abbrvnat\}$/m)
  assert.equal(convertDocument(converted,{template}).text,converted)
})
test('statement boundaries preserve includes and bibliography commands outside argument groups',()=>{
  const input=String.raw`\documentclass{article}
\begin{document}
\section{Introduction}Body.
\section*{Data and code availability statement}
Archived versions.
\input{appendix}
\section*{Competing interests}
Declarations.
\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}`
  const text=convertDocument(input,{template:'gmd'}).text
  assert.match(text,/\\section\*\{Data and code availability statement\}\s*Archived versions\.\s*\\input\{appendix\}/)
  assert.match(text.replace(/^%.*$/gm,''),/\\competinginterests\{Declarations\.\s*\}/)
  assert.equal((text.match(/\\codedataavailability\{/g)||[]).length,0)
  const separate=input.replace('\\section*{Data and code availability statement}\nArchived versions.','\\section*{Code availability}\nArchived code.\n\\section*{Data availability}\nArchived data.')
  const combined=convertDocument(separate,{template:'gmd'}).text
  assert.ok(combined.indexOf('\\codedataavailability')<combined.indexOf('\\input{appendix}'))
  assert.ok(combined.includes('Archived code.') && combined.includes('Archived data.'))
  assert.match(combined,/\\section\*\{Data availability\}\s*Archived data\.\s*\\input\{appendix\}/)
  assert.ok(convertDocument(input.replace('Archived versions.\n',''),{template:'gmd'}).warnings.some(w=>w.includes('included file')))
})
test('Copernicus conflicts are kept for article and explicitly warned about',()=>{
  const input=source.replace('\\begin{document}','\\usepackage[colorlinks=true]{hyperref}\n\\usepackage{subcaption}\n\\begin{document}')
  const result=convertDocument(input,{template:'gmd'})
  assert.doesNotMatch(result.text.replace(/^%.*$/gm,''),/\\usepackage(?:\[[^\]]*\])?\{(?:hyperref|subcaption)\}/)
  assert.ok(result.warnings.some(w=>w.includes('subcaption')))
  const back=convertDocument(result.text,{template:'article'}).text
  assert.match(back,/^\\usepackage\[colorlinks=true\]\{hyperref\}$/m)
  assert.match(back,/^\\usepackage\{subcaption\}$/m)
})
test('nested correspondence notes do not split one author into multiple authors',()=>{
  const input=source.replace('\\author[1]{Ada Lovelace}','\\author[1]{Ada Lovelace\\thanks{Corresponding author, \\texttt{ada@x.org}}}')
  const text=convertDocument(input,{template:'gmd'}).text
  assert.equal((text.match(/^\\Author\[/gm)||[]).length,2)
  assert.match(text,/\\Author\[1\]\[ada@x.org\]\{Ada\}\{Lovelace\}/)
})
test('nested citation notes and biblatex year-only citations retain their meaning',()=>{
  const input='\\documentclass{article}\n\\usepackage{apacite}\n\\begin{document}\n\\cite<see \\citeA{a}>{b}\n\\end{document}'
  const text=convertDocument(input,{template:'gmd'}).text
  assert.ok(text.includes('\\citep[see \\citet{a}][]{b}\n'))
  const biblatex=input.replace('apacite','biblatex').replace('\\cite<see \\citeA{a}>{b}','\\parencite*{a} \\autocite*{b}')
  assert.ok(convertDocument(biblatex,{template:'acp'}).text.includes('\\citeyearpar{a} \\citeyearpar{b}'))
})
test('native safe class options and appendix metadata survive round trips',()=>{
  let text=convertDocument(source,{template:'gmd'}).text.replace('[gmd,manuscript]','[gmd, manuscript,nohyperref]')
  text=text.replace('\\noappendix','\\appendixfigures\n\\appendixtables\n\\noappendix')
  text=text.replace('\\end{document}','\\financialsupport{Grant support.}\n\\reviewstatement{Reviewed.}\n\\sistatement{Special issue.}\n\\specialsection{Ethics}{Ethics text.}\n\\end{document}')
  assert.equal(convertDocument(text,{template:'gmd'}).text,text)
  const explicitHyperref=text.replace('\\begin{document}','\\usepackage[colorlinks=true]{hyperref}\n\\begin{document}')
  assert.ok(convertDocument(explicitHyperref,{template:'gmd'}).text.includes('\n\\usepackage[colorlinks=true]{hyperref}\n'))
  const article=convertDocument(text,{template:'article'}).text
  assert.doesNotMatch(article.replace(/^%.*$/gm,''),/\\financialsupport|\\reviewstatement|\\sistatement|\\specialsection/)
  const back=convertDocument(article,{template:'gmd'}).text
  for(const macro of ['appendixfigures','appendixtables','noappendix'])assert.equal((back.match(new RegExp('^\\\\'+macro+'$','gm'))||[]).length,1)
  assert.match(back,/nohyperref/)
  for(const content of ['Grant support.','Reviewed.','Special issue.','Ethics text.'])assert.ok(back.includes(content))
})
test('numeric bibliography styles return with numeric natbib mode',()=>{
  for(const template of ['gmd','acp'])for(const style of ['plain','abbrv','unsrt']){
    const input=`\\documentclass{article}\n\\begin{document}\nText \\cite{einstein1905}.\n\\bibliographystyle{${style}}\n\\bibliography{refs}\n\\end{document}`
    const converted=convertDocument(input,{template}).text
    const back=convertDocument(converted,{template:'article'}).text
    assert.match(back,/^\\usepackage\[numbers\]\{natbib\}$/m)
    assert.ok(back.includes(`\n\\bibliographystyle{${style}}\n`))
    assert.ok(back.includes('Text \\citep{einstein1905}.'))
  }
})

const AGU_NONE='The authors declare there are no conflicts of interest for this manuscript.', COP_NONE='The authors declare that they have no conflict of interest.'
// An AGU paper with a longer Conclusions heading and an appendix before Open Research
const aguPaper=nativeAgu.replace('\\section{Conclusions}','\\section{Conclusions, further discussion and future work}')
  .replace(/\\section\*\{Open Research Section\}[^]*?\\acknowledgments/,'\\appendix\n\\section{Derivation}\nAPPENDIXTOKEN derives it.\n\n\\section*{Open Research}\nARCHIVETOKEN gives code and data access.\n\n\\section*{Acknowledgments}')
for (const journal of ['gmd','acp']) test(`${journal}: switching an AGU paper back and forth keeps each journal's order and stops changing`, () => {
  const agu=[aguPaper], other=[]
  for (let i=0;i<3;i++){other.push(switchTo(agu.at(-1),journal).text);agu.push(switchTo(other.at(-1),'agu').text)}
  assert.equal(other[2],other[1]); assert.equal(agu[3],agu[2])
  const cop=active(other[0]), back=active(agu[1])
  assert.ok(cop.indexOf('\\section{Plain Language Summary}')<cop.indexOf('\\section{Conclusions, further'))
  assert.ok(cop.indexOf('\\section{Conclusions, further')<cop.indexOf('\\codedataavailability') && cop.indexOf('\\codedataavailability')<cop.indexOf('\\appendix'))
  assert.ok(cop.includes(`\\competinginterests{=Declare all competing interests, or: ${COP_NONE}=}`))
  // the template's trackchanges would clash with older agujournal2019 classes, which load it
  assert.doesNotMatch(back,/trackchanges|\\usepackage\{soul\}|=Declare all competing/)
  const order=['\\appendix','\\section*{Open Research Section}','\\section*{Conflict of Interest disclosure}','\\acknowledgments'].map(s=>back.indexOf(s))
  assert.ok(!order.includes(-1)); assert.deepEqual(order,[...order].sort((a,b)=>a-b))
})
test('native GMD switching stops changing after one round; no-conflict sentences swap', () => {
  const gmd=[nativeGmd], agu=[]
  for (let i=0;i<3;i++){agu.push(switchTo(gmd.at(-1),'agu').text);gmd.push(switchTo(agu.at(-1),'gmd').text)}
  assert.equal(agu[2],agu[1]); assert.equal(gmd[3],gmd[2])
  const g=switchTo(nativeAgu.replace('CONFLICTTOKEN gives the actual declaration.',AGU_NONE),'gmd').text
  assert.ok(g.includes('\\competinginterests{'+COP_NONE))
  assert.ok(switchTo(g,'agu').text.includes('\\section*{Conflict of Interest disclosure}\n'+AGU_NONE))
  // version 0.1.7's untouched placeholder goes on the way back too
  const old=switchTo(nativeGmd.replace(/\\competinginterests\{[^}]*\}/,'\\competinginterests{=Declare all competing interests, or explicitly state that there are none=}'),'agu').text
  assert.doesNotMatch(old,/=Declare all competing/)
})
test('submission rules without a safe automatic fix give warnings', () => {
  const agu=switchTo(nativeAgu.replace('ABSTRACTTOKEN','ABSTRACTTOKEN \\citeA{einstein1905}').replace('METHODSTOKEN defines the model.','METHODSTOKEN defines the model.\\footnote{Loose.}\n\\begin{table}\\begin{tabular}{l}a\\footnote{Allowed.}\\end{tabular}\\end{table}'),'agu').warnings
  assert.ok(agu.some(w=>w.includes('abstract contains citations'))); assert.ok(agu.some(w=>w.includes('move 1 footnote')))
  const gmd=switchTo(nativeGmd.replace('{Ada}{de Lovelace}','{A.}{de Lovelace}').replace('METHODSTOKEN','{\\rm METHODSTOKEN}'),'gmd').warnings
  assert.ok(gmd.some(w=>w.includes('initials only: A. de Lovelace'))); assert.ok(gmd.some(w=>w.includes('custom commands')&&w.includes('\\rm')))
  assert.ok(!switchTo(nativeGmd,'gmd').warnings.some(w=>/initials|custom commands|abstract contains/.test(w)))
  const inc=switchTo(nativeGmd.replace('METHODSTOKEN defines the model.','\\input{methods}'),'agu').warnings.filter(w=>/Included files|single \.tex/.test(w))
  assert.equal(inc.length,1); assert.match(inc[0],/single \.tex/)
})
test('a submission copy has the compiled bibliography written in', () => {
  const bbl='\\begin{thebibliography}{}\n\\bibitem{einstein1905} A. Einstein (1905).\n\\end{thebibliography}\n'
  const text=inlineBibliography(nativeAgu.replace('\\bibliography{references}','\\bibliographystyle{apacite}\n\\bibliography{references.bib}'),bbl)
  assert.match(text,/^% \\bibliography\{references\.bib\} % replaced by the compiled bibliography for submission\n\\begin\{thebibliography\}\{\}\n\\bibitem/m)
  assert.match(text,/^% \\bibliographystyle\{apacite\} % replaced by the compiled bibliography for submission$/m)
  assert.doesNotMatch(active(text),/\\bibliography(?:style)?\{/)
  assert.ok(active(text).indexOf('\\acknowledgments')<active(text).indexOf('\\begin{thebibliography}'))
  assert.throws(()=>inlineBibliography(nativeAgu,''),/compile the document first/)
  assert.throws(()=>inlineBibliography(nativeAgu.replace('\\bibliography{references}',''),bbl),/no \\bibliography/)
  assert.throws(()=>inlineBibliography(nativeAgu.replace('\\bibliography{references}','\\bibliography{one}\n\\bibliography{two}'),bbl),/requires one/)
})

test('journal wording changes only a complete conflict declaration', () => {
  for (const [source, target, from, to] of [[nativeAgu, 'gmd', AGU_NONE, COP_NONE], [nativeGmd, 'agu', COP_NONE, AGU_NONE]]) {
    const protectedText = `% ${from}\n\\begin{verbatim}\n${from}\n\\end{verbatim}\nQuoted wording: ${from}\n`
    const input = source.replace('CONFLICTTOKEN gives the actual declaration.', from)
      .replace('METHODSTOKEN defines the model.', protectedText)
    const result = switchTo(input, target).text
    assert.ok(result.includes(protectedText), target)
    assert.ok(result.includes(target === 'gmd' ? `\\competinginterests{${to}` : `\\section*{Conflict of Interest disclosure}\n${to}`))
  }
})

test('body headings mentioning interests or availability remain body sections', () => {
  const source=String.raw`\documentclass{article}
\begin{document}
\section{Introduction} Text.
\section{Competing interests in land use}
Farmers and cities compete for water.
\section{Model availability}
The model is available during the experiment.
\section{Conclusions} Done.
\bibliography{references}
\end{document}`
  for(const target of ['gmd','acp','agu']){
    const result=switchTo(source,target).text
    assert.ok(result.includes('\\section{Competing interests in land use}\nFarmers and cities compete for water.'))
    assert.ok(result.includes('\\section{Model availability}'))
    assert.ok(result.indexOf('\\section{Conclusions}')<result.indexOf(target==='agu'?'\\section*{Conflict of Interest':'\\competinginterests{'))
    if(target==='agu')assert.match(result,/\\section\*\{Open Research Section\}/)
  }
})
