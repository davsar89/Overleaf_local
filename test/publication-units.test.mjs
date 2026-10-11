// The LaTeX-path tests of agu_pu.py (tests/test_agu_pu.py at f2a67de), with the
// same inputs and expected numbers, plus checks for what the port adds.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as pu from '../upstream/services/web/frontend/js/features/journal-tools/utils/publication-units.ts'

const fixtures=path=>{try{return fs.readFileSync(new URL(`fixtures/${path}`,import.meta.url),'utf8')}catch{return null}}
const project=files=>path=>files[path]??null
const DUMMY='agu/dummy_grl.tex'
const count=(source,options={wordsPerCite:2})=>pu.analyzeLatex(source,options)
const withLabels=source=>pu.analyzeLatex(source,{labels:pu.extractBibitemLabels(source)})

test('current template metadata and the PLS are excluded', () => {
  const source=String.raw`
  \begin{document}
  \authors{Excluded Author}
  \authoraddr{Excluded Address}
  \authorrunninghead{Excluded Head}
  \titlerunninghead{Excluded Title}
  \keypoints{Excluded one}{Excluded two}{Excluded three}
  \begin{abstract}
  abstract kept
  \begin{plainlanguagesummary}excluded summary words\end{plainlanguagesummary}
  \end{abstract}
  \section{Introduction}body kept
  \section*{Open Research Statement}excluded repository words
  \acknowledgments acknowledgment kept
  \bibliography{refs}
  \appendix
  \section{Appendix A}appendix kept
  \end{document}
  `
  assert.equal(count(source).words,11)
})

test('Open Research does not swallow the acknowledgments', () => {
  const source=String.raw`
  \begin{document}
  main kept
  \section*{Open Research}excluded words
  \acknowledgments acknowledgment words stay
  \bibliography{x}
  \end{document}
  `
  assert.equal(count(source).words,5)
})

test('comments do not create floats, and a commented \\input is not expanded', () => {
  const result=count(String.raw`
  \begin{document}
  % \begin{figure}
  % \caption{not real}
  % \end{figure}
  visible
  \end{document}
  `)
  assert.deepEqual([result.figures,result.tables],[0,0])
  const files=project({'hidden.tex':'excluded hidden words','main.tex':'% \\input{hidden}\n\\begin{document}kept\\end{document}'})
  assert.equal(count(pu.readTex('main.tex',files)).words,1)
})

test('bibliography labels resolve citation lengths', () => {
  const source=String.raw`
  \begin{document}
  Text \citep{smith}.
  \begin{thebibliography}{}
  \bibitem[Smith et~al.(2020)]{smith} Reference text.
  \end{thebibliography}
  \end{document}
  `
  const result=withLabels(source)
  assert.equal(result.words,5)
  assert.equal(result.wordMin,result.wordMax)
  // natbib's {full}{short}{year} (natbib.pdf s8.3); apacite.bst emits that order too
  assert.equal(pu.labelWordCount(String.raw`\protect\citeauthoryear{Smith, Jones, and Doe}{Smith et~al.}{2020}`),4)
  // real apacite .bbl output hides "et al." inside \BOthers
  assert.equal(pu.labelWordCount(String.raw`\citeauthoryear {%
Smith%
, Jones%
\BCBL {}\ \BBA {} Lee%
}{%
Smith%
\ \protect \BOthers {.}}{%
{\protect \APACyear {2020}}%
}`),4)
  // plainnat/agufull build short(year)full; only the part through the year is printed
  assert.equal(pu.labelWordCount(String.raw`{\textit{Smith et~al.}(2020)\textit{Smith, Jones, and Lee}}`),4)
  assert.equal(pu.labelWordCount(String.raw`{NOAA (National Oceanic and Atmospheric Administration)(2020)}`),7)
})

test('an unresolved citation gives a range and a warning', () => {
  const result=pu.analyzeLatex(String.raw`\begin{document}Text \citep{missing}.\end{document}`)
  assert.deepEqual([result.words,result.wordMin,result.wordMax],[3,3,5])
  assert.ok(result.warnings.length)
})

test('align rows count as separate equations; nested matrix rows do not', () => {
  assert.equal(count(String.raw`
  \begin{document}
  \begin{align}
  a &= b \\
  c &= d
  \end{align}
  \end{document}
  `).words,2)
  assert.equal(count('\\begin{document}\\begin{align}\nA &= \\begin{pmatrix} a \\\\ b \\end{pmatrix} \\\\\nC &= d\n\\end{align}\\end{document}',{wordsPerCite:1}).words,2)
})

test('the Plain Language Summary can be included explicitly', () => {
  const source=String.raw`
  \begin{document}
  main
  \begin{plainlanguagesummary}summary words\end{plainlanguagesummary}
  \end{document}
  `
  assert.deepEqual([count(source).words,count(source,{includePls:true,wordsPerCite:2}).words],[1,3])
})

test('dummy GRL manuscript regression (agu_pu.py: 2,331 words, 2 figures, 1 table, 7.662 PU)', () => {
  const result=pu.analyzeLatexFile(DUMMY,fixtures)
  assert.deepEqual([result.figures,result.tables],[2,1])
  assert.equal(result.words,2331)
  assert.deepEqual(result.warnings,[])
  assert.equal(pu.totalPu(result).toFixed(3),'7.662')
  assert.equal(result.abstractWords,163)
  assert.ok(pu.subLimitWarnings(result,'grl').length)
  assert.deepEqual(pu.subLimitWarnings(result,'jgr'),[])
})

test('verdicts: uncertain ranges, thresholds and the Commentary element limit', () => {
  const uncertain=pu.countResult({words:5000,wordMin:4950,wordMax:5050,figures:2,tables:0})
  assert.match(pu.statusFor(uncertain,'grl').status,/UNCERTAIN/)
  assert.equal(pu.statusFor(uncertain,'grl').verdict,'uncertain')
  const jgr=pu.statusFor(pu.countResult({words:8000,figures:10,tables:0}),'jgr')
  assert.match(jgr.status,/ABOVE 25-PU threshold/)
  assert.doesNotMatch(jgr.status,/FEE/)
  assert.match(pu.statusFor(pu.countResult({words:100,figures:3,tables:0}),'commentary').status,/OVER display-element/)
  const both=pu.statusFor(pu.countResult({words:20000,figures:3,tables:0}),'commentary').status
  assert.match(both,/OVER limit/)
  assert.match(both,/display-element/)
})

test('a percent-encoded URL or \\\\[4pt] row spacing does not truncate the document', () => {
  const source=fixtures(DUMMY)
  assert.equal(withLabels(source.replaceAll('\\section{Data and Methods}','See \\url{https://example.org/get?a=1%26b=2}.\n\\section{Data and Methods}')).words,2332)
  assert.equal(withLabels(source.replaceAll('Eastern boundary upwelling systems','Eastern \\\\[4pt] boundary upwelling systems')).words,2331)
  assert.equal(count(String.raw`\begin{document}alpha beta \\\[ x=1 \] gamma\end{document}`).words,4)
})

test('an unmatched $ warns instead of swallowing the tail', () => {
  const result=count(String.raw`\begin{document}one two $ three four five\end{document}`)
  assert.ok(result.warnings.some(w=>w.includes('$')))
  assert.equal(result.confidence,'medium')
})

test('a percent sign inside verbatim is not a comment', () => {
  assert.equal(count('\\begin{document}\n\\begin{verbatim}\nmodulo = 50 % 7 and these words survive\n\\end{verbatim}\nafter\n\\end{document}').words,8)
})

test('a missing \\input target is reported', () => {
  const result=pu.analyzeLatexFile('main.tex',project({'main.tex':String.raw`\begin{document}kept \input{sections/nowhere}\end{document}`}))
  assert.ok(result.warnings.some(w=>w.includes('not found')))
  assert.equal(result.confidence,'medium')
})

test('\\input targets resolve from the main document folder, as latexmk -cd does', () => {
  const files=project({
    'paper/main.tex':'\\begin{document}\\input{sections/a}\\end{document}',
    'paper/sections/a.tex':'alpha \\input{sections/b}',
    'paper/sections/b.tex':'beta',
    'outside.tex':'gamma',
  })
  const result=pu.analyzeLatexFile('paper/main.tex',files)
  assert.equal(result.words,2)
  assert.deepEqual(result.warnings,[])
  assert.equal(pu.analyzeLatexFile('paper/main.tex',project({'paper/main.tex':'\\begin{document}\\input{../outside}\\input{../../x}\\end{document}','outside.tex':'gamma'})).words,1)
})

test('labels from the compiled output.bbl resolve citations', () => {
  const files=project({'main.tex':String.raw`\begin{document}Text \citep{smith}.\end{document}`})
  const result=pu.analyzeLatexFile('main.tex',files,{bbl:String.raw`\begin{thebibliography}{1}
\bibitem[Smith et~al.(2020)]{smith} Reference text.
\end{thebibliography}`})
  assert.deepEqual([result.words,result.wordMin,result.wordMax],[5,5,5])
})

test('\\supportinginfo ends the counted manuscript; supplementary captions are not elements', () => {
  const si=count('\\begin{document}\nmain text words here\n\\supportinginfo{Title}\n'+'supporting information prose '.repeat(50)+'\n\\begin{figure}\\caption{Figure S1. si}\\end{figure}\n\\begin{table}\\caption{Table S1. si}\\end{table}\n\\end{document}')
  assert.equal(si.words,4)
  assert.deepEqual([si.figures,si.tables],[0,0])
  assert.equal(count('\\begin{document}\n\\begin{figure}\\caption{Figure 1. counted}\\end{figure}\n\\begin{figure}\\caption{Figure S2. supplementary}\\end{figure}\n\\end{document}').figures,1)
})

test('excluded sections: nesting, heading variants, ordinary sections, subsection level', () => {
  const body=title=>`\\begin{document}\nbody one two\n\\section*{${title}}\nexcluded alpha beta\n\\subsection*{Data Availability}\nexcluded gamma delta\n\\subsection*{Software}\nexcluded epsilon zeta\n\\section{Results}\ncounted eta theta\n\\end{document}`
  // body(3) + "Results"(1) + counted(3)
  assert.equal(count(body('Open Research')).words,7)
  for(const title of ['Open Research','Open Research Section','Open Research:','Data Availability Statement','Code and Data Availability','Data and Software Availability'])
    assert.equal(count(`\\begin{document}keep \\section*{${title}}one two three four five\\end{document}`).words,1,title)
  assert.equal(count(String.raw`\begin{document}keep \section*{Author Contributions}one two three\end{document}`).words,6)
  assert.equal(count(String.raw`\begin{document}keep \subsection*{Open Research}one two three\end{document}`).words,1)
})

test('doubling any excluded region does not change the count', () => {
  const render=factor=>{
    const filler=Array(5*factor).fill('filler').join(' ')
    return `\\begin{document}\n\\begin{keypoints}\\item ${filler}\\end{keypoints}\n\\begin{abstract}abstract words\\end{abstract}\n\\section*{Plain Language Summary}${filler}\n\\section{Introduction}real body words\n\\begin{table}\\caption{Cap}\\begin{tabular}{ll}${filler}\\end{tabular}\\end{table}\n\\section*{Open Research}${filler}\n\\begin{thebibliography}{}\\bibitem{a}${filler}\\end{thebibliography}\n\\end{document}`
  }
  assert.equal(count(render(1)).words,count(render(20)).words)
})

test('count results keep the total inside their range', () => {
  for(const [words,wordMin,wordMax] of [[100,150,160],[100,150,null],[100,50,80]]){
    const r=pu.countResult({words,wordMin,wordMax,figures:0,tables:0})
    assert.ok(r.wordMin<=r.words&&r.words<=r.wordMax)
    assert.ok(pu.minPu(r)<=pu.totalPu(r)&&pu.totalPu(r)<=pu.maxPu(r))
  }
})

test('paper types, key-point limits and unrecoverable sub-limits', () => {
  assert.deepEqual(['review','comment','reply','techreport'].map(j=>pu.JOURNALS[j].limit),[30,5,5,13])
  const messages=pu.subLimitWarnings(pu.countResult({words:10,figures:0,tables:0,keyPoints:['a','b','c','d','x'.repeat(200)]}),'grl')
  assert.ok(messages.some(m=>m.includes('key points')))
  assert.ok(messages.some(m=>m.includes('characters')))
  assert.deepEqual(pu.subLimitWarnings(pu.countResult({words:10,figures:0,tables:0}),'grl'),[])
})

test('words-per-cite reporting', () => {
  assert.ok(!pu.analyzeLatexFile(DUMMY,fixtures,{wordsPerCite:2}).details.join('\n').includes('0 resolved from bibliography labels'))
  assert.ok(pu.analyzeLatexFile(DUMMY,fixtures,{wordsPerCite:0}).warnings.some(w=>w.includes('citation')))
})

test('LaTeX hygiene: tables, footnotes, macro bodies, spacing, captions, documents, notes', () => {
  assert.equal(count(String.raw`\begin{document}keep \begin{tabular}{lcr}x & y & z \\ p & q & r \\ \end{tabular}\end{document}`).words,1)
  assert.equal(count(String.raw`\begin{document}main text here\footnote{not counted}\end{document}`).words,3)
  for(const definition of [String.raw`\newcommand{\ncar}[1]{National Center for Atmospheric Research}`,String.raw`\def\ncar{National Center for Atmospheric Research}`])
    assert.equal(count(String.raw`\begin{document}keep `+definition+String.raw`\end{document}`).words,1,definition)
  assert.equal(count(String.raw`\begin{document}\vspace*{12pt} real words here\end{document}`).words,3)
  const caption=count(String.raw`\begin{document}\begin{figure}\caption*{Unnumbered caption words here.}\end{figure}\end{document}`)
  assert.deepEqual([caption.words,caption.figures],[4,1])
  assert.equal(count('\\begin{document}first one\\end{document}\nLEAKED WORDS HERE\n\\begin{document}second\\end{document}').words,2)
  assert.equal(pu.processCitations(String.raw`text \citep[see][and \citealp{z}]{a,b}`,1)[1],3)
})

test('the journal picks the default target', () => {
  assert.equal(pu.targetForJournal(pu.journalNameOf('% \\journalname{Reviews of Geophysics}\n\\journalname{Geophysical Research Letters}')),'grl')
  assert.equal(pu.targetForJournal('Reviews of Geophysics'),'review')
  assert.equal(pu.targetForJournal('JGR: Atmospheres'),'jgr')
  assert.equal(pu.targetForJournal(null),'jgr')
})
