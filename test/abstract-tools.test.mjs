import test from 'node:test'
import assert from 'node:assert/strict'
import {
  countAbstractStats,
  extractAbstractLatex,
  latexAbstractToPlainText,
  parseCitationMap,
} from '../upstream/services/web/frontend/js/features/journal-tools/utils/abstract-tools.ts'

test('extracts abstract from main document or included file and excludes PLS', () => {
  const files = {
    'main.tex': String.raw`
\documentclass{article}
\begin{document}
\input{sections/abs}
\end{document}`,
    'sections/abs.tex': String.raw`
% comment ignored
\begin{abstract}
Hello \textbf{world}.
\begin{plainlanguagesummary}Not part of abstract.\end{plainlanguagesummary}
\end{abstract}`,
  }
  const raw = extractAbstractLatex('main.tex', p => files[p] ?? null)
  assert.equal(raw, 'Hello \\textbf{world}.')
})

test('converts scientific LaTeX abstract cleanly in ASCII and Unicode modes', () => {
  const raw = String.raw`
During the July 2023 ALOFT campaign, a NASA ER-2 recorded glows \citep{marisaldi2024tropical}.
When scaled up, feedback becomes self-sustaining ($\gamma=1$) at $E_0\approx121$ kV/m (potential $\approx324$ MV).
Observed rates require multiplications above $4\times10^{3}$ and up to $1.7\times10^{5}$.
The glow current is 0.3--0.7 A, 7--26\% of lightning current.
`
  const bbl = String.raw`\bibitem[{Marisaldi et~al.(2024)}]{marisaldi2024tropical}`
  const citations = parseCitationMap(bbl)

  const ascii = latexAbstractToPlainText(raw, { mode: 'ascii', citations })
  assert.equal(ascii.warnings.length, 0)
  assert.match(ascii.plainText, /\(Marisaldi et al\., 2024\)/)
  assert.match(ascii.plainText, /\(gamma=1\)/)
  assert.match(ascii.plainText, /E0~121 kV\/m/)
  assert.match(ascii.plainText, /4x10\^3/)
  assert.match(ascii.plainText, /0\.3-0\.7 A, 7-26%/)
  assert.ok(!ascii.plainText.includes('\\'))
  assert.ok(!ascii.plainText.includes('$'))

  const uni = latexAbstractToPlainText(raw, { mode: 'unicode', citations })
  assert.match(uni.plainText, /\(γ=1\)/)
  assert.match(uni.plainText, /E₀≈121 kV\/m/)
  assert.match(uni.plainText, /4×10³/)
  assert.match(uni.plainText, /0\.3–0\.7 A, 7–26%/)
})

test('resolves citations from .bib fallback and warns on unknown keys', () => {
  const bib = `
@article{smith2020,
  author = {Smith, Jane and Doe, John},
  year = {2020}
}
@article{lee2022,
  author = {Lee, A. and Park, B. and Kim, C.},
  year = {2022}
}`
  const citations = parseCitationMap('', [bib])
  const res = latexAbstractToPlainText(
    String.raw`As shown by \citet{smith2020} and others \citep{lee2022,missing2025}.`,
    { mode: 'ascii', citations }
  )
  assert.equal(
    res.plainText,
    'As shown by Smith and Doe (2020) and others (Lee et al., 2022; missing2025).'
  )
  assert.deepEqual(res.warnings, ['Unresolved citation: missing2025'])
  assert.equal(res.stats.words, countAbstractStats(res.plainText).words)
})
