// Word- and sentence-accurate Jump to PDF location. `synctex view` ignores the column and
// returns one box per typeset line of the source line, so a paragraph written on one line
// lights up whole. The source line's words are aligned with the PDF's words inside those boxes
// (longest common subsequence) to find the cursor's word; its sentence then runs to the PDF's
// sentence ends. Checked by test/sync-words.test.mjs.
import type { HighlightData } from './types'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'

// `top`: the baseline, from the page's top, as SyncTeX measures
type Part = {
  page: number
  x: number
  top: number
  width: number
  size: number
}
type PdfWord = {
  key: string
  parts: Part[]
  upper: boolean // starts with a capital
  stop: boolean // . ! or ? follows
  hyphen: boolean // ends its line with a hyphen
}

const LETTER = /[\p{L}\p{M}\p{N}]/u
const FOLD: Record<string, string> = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss' }
// what source and PDF words are compared by: no accents or ligatures, lower case
const keyOf = (word: string) =>
  word
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[øæœß]/g, c => FOLD[c])

// commands whose first argument prints no words: keys, labels, URLs, files, sizes, colours
const SILENT =
  /^(cite\w*|\w*ref|label|href|url|includegraphics|input|include|begin|end|[hv]space|textcolor|color)\*?$/
// letters that commands print (\o is ø, compared as o), and accents (\"o, \v{s}) or \- in a word
const LETTERS = /^(o|O|aa|AA|ae|AE|oe|OE|ss|l|L|i|j)$/
const IN_WORD = /^(['"`^~=.\-]|[uvHckrdbt])$/

/** A source line's words, with where each starts and ends: what LaTeX prints as words */
export function sourceWords(line: string) {
  const words: { key: string; from: number; to: number }[] = []
  let word = ''
  let from = 0
  let to = 0
  const end = () => {
    if (word) words.push({ key: keyOf(word), from, to })
    word = ''
  }
  const skipGroup = (i: number, open: string, close: string) => {
    for (let depth = 0; i < line.length; i++) {
      if (line[i] === open) depth++
      else if (line[i] === close && --depth === 0) return i + 1
    }
    return i
  }
  for (let i = 0; i < line.length; ) {
    const c = line[i]
    if (c === '%') break
    const math = /^(\$\$?|\\[([])/.exec(line.slice(i, i + 2))?.[0]
    if (math) {
      end()
      const close = math.replace('(', ')').replace('[', ']')
      const at = line.indexOf(close, i + math.length)
      i = at < 0 ? line.length : at + close.length
    } else if (c === '\\') {
      const name = /^\\([a-zA-Z@]+\*?|.?)/.exec(line.slice(i))![1]
      const start = i
      i += 1 + name.length
      if (LETTERS.test(name)) {
        if (!word) from = start
        word += name.toLowerCase().replace('aa', 'a')
        to = i
      } else if (!IN_WORD.test(name)) {
        end()
        if (SILENT.test(name)) {
          while (line[i] === ' ') i++
          while (line[i] === '[') i = skipGroup(i, '[', ']')
          if (line[i] === '{') i = skipGroup(i, '{', '}')
        }
      }
    } else if (c === '{' || c === '}') {
      i++ // groups print nothing
    } else if (LETTER.test(c)) {
      if (!word) from = i
      word += c
      i++
      to = i
    } else {
      end()
      i++
    }
  }
  end()
  return words
}

/**
 * A page's words from pdf.js text items. `widthOf` measures text in the item's font; scaled to
 * the item's width, it places each word. `pageTop` is the page's top (its view[3]).
 */
export function pdfWords(
  page: number,
  pageTop: number,
  items: TextItem[],
  widthOf: (text: string, item: TextItem) => number = text => text.length
) {
  const words: PdfWord[] = []
  for (const item of items) {
    const [, skew, , , x, y] = item.transform
    if (skew !== 0 || !item.str.trim()) continue // rotated text, spaces
    const scale = item.width / (widthOf(item.str, item) || 1)
    for (const match of item.str.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
      const after = item.str.slice(match.index + match[0].length)
      words.push({
        key: keyOf(match[0]),
        parts: [
          {
            page,
            x: x + widthOf(item.str.slice(0, match.index), item) * scale,
            top: pageTop - y,
            width: widthOf(match[0], item) * scale,
            size: item.height,
          },
        ],
        upper: /^\p{Lu}/u.test(match[0]),
        stop: /^[)\]'"’”]*[.!?]/.test(after),
        hyphen: /^[-\u00ad]$/.test(after),
      })
    }
  }
  return words
}

// The longest common subsequence of two key lists: for each of `a`, its match in `b` or -1
function align(a: string[], b: string[]) {
  const m = b.length + 1
  const table = new Uint16Array((a.length + 1) * m)
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * m + j] =
        a[i] === b[j]
          ? table[(i + 1) * m + j + 1] + 1
          : Math.max(table[(i + 1) * m + j], table[i * m + j + 1])
  const match = new Array<number>(a.length).fill(-1)
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) match[i++] = j++
    else if (table[(i + 1) * m + j] >= table[i * m + j + 1]) i++
    else j++
  }
  return match
}

const ABBREVIATION =
  /^(fig|figs|eq|eqs|sect|sec|ref|refs|tab|al|cf|vs|dr|prof|mr|ms|mrs|st|no|vol|approx|resp)$/
// a sentence ends after `a` when `b` starts it: not after an abbreviation or an initial
const endsBetween = (a: PdfWord, b: PdfWord) =>
  a.stop &&
  b.upper &&
  !ABBREVIATION.test(a.key) &&
  !(a.key.length === 1 && a.upper)

// One rectangle a typeset line. buildHighlightElement draws v down to v + height, measured from
// 10 pt above the page's top: this covers the line from ascender to descender.
function rectangles(parts: Part[]): HighlightData[] {
  const lines: Part[][] = []
  for (const part of parts) {
    const line = lines.find(
      l => l[0].page === part.page && Math.abs(l[0].top - part.top) < 1
    )
    if (line) line.push(part)
    else lines.push([part])
  }
  return lines.map(line => {
    const h = Math.min(...line.map(p => p.x))
    const size = Math.max(...line.map(p => p.size))
    return {
      page: line[0].page,
      h,
      v: line[0].top + 10 - 0.8 * size,
      width: Math.max(...line.map(p => p.x + p.width)) - h,
      height: 1.05 * size,
    }
  })
}

// Rejoin words broken across a line (or page) by a trailing hyphen.
function joinHyphens(words: PdfWord[]) {
  const out: PdfWord[] = []
  for (const word of words) {
    const last = out[out.length - 1]
    const prev = last?.parts[last.parts.length - 1]
    const next = word.parts[0]
    if (last?.hyphen && (next.page > prev.page || next.top > prev.top + 1))
      out[out.length - 1] = {
        ...word,
        key: last.key + word.key,
        parts: [...last.parts, ...word.parts],
        upper: last.upper,
      }
    else out.push(word)
  }
  return out
}

// Sentence around `anchor`: within 60 words each way, the same type size and no vertical jump
// over 1.5 lines (into display maths or a footnote).
function sentenceBounds(
  text: PdfWord[],
  anchor: number,
  pitch: number,
  size = text[anchor].parts[0].size
) {
  const same = (i: number) =>
    i === anchor || Math.abs(text[i].parts[0].size - size) <= 0.15 * size
  const joined = (i: number, j: number) =>
    same(i) &&
    same(j) &&
    !endsBetween(text[i], text[j]) &&
    text[j].parts[0].top - text[i].parts[text[i].parts.length - 1].top <=
      1.5 * pitch
  let start = anchor
  while (start > 0 && anchor - start < 60 && joined(start - 1, start)) start--
  let end = anchor
  while (end < text.length - 1 && end - anchor < 60 && joined(end, end + 1))
    end++
  return { start, end }
}

/**
 * The cursor's word and its sentence in the PDF, or null when the source line's words can't be
 * found in its SyncTeX boxes (the caller then shows the boxes). `words` are those of the boxes'
 * pages, in pdf.js order; `column` is the cursor's offset in `line`.
 */
export function refine(
  boxes: HighlightData[],
  words: PdfWord[],
  line: string,
  column: number
) {
  // the text column(s): lineno's margin numbers, headers and other columns stay out
  const left = Math.min(...boxes.map(b => b.h))
  const right = Math.max(...boxes.map(b => b.h + b.width))
  const centre = (p: Part) => p.x + p.width / 2
  const text = joinHyphens(
    words.filter(w => centre(w.parts[0]) >= left && centre(w.parts[0]) <= right)
  )
  // SyncTeX measures v from the MediaBox's top, `top` from the CropBox's, which lies inside it
  // (Copernicus: 8.5 pt lower): the shift is the one whose boxes hold most of the line's words
  const source = sourceWords(line)
  let candidates: number[] = []
  let match: number[] = []
  let matched = -1
  for (let shift = 0; shift <= 20; shift += 2) {
    const inBox = (p: Part) =>
      boxes.some(
        b =>
          b.page === p.page &&
          centre(p) >= b.h &&
          centre(p) <= b.h + b.width &&
          p.top + shift >= b.v - b.height - 2 &&
          p.top + shift <= b.v + 2
      )
    const found = text.flatMap((word, i) => (inBox(word.parts[0]) ? [i] : []))
    const aligned = align(
      source.map(w => w.key),
      found.map(i => text[i].key)
    )
    const count = aligned.filter(j => j >= 0).length
    if (count > matched) [candidates, match, matched] = [found, aligned, count]
  }
  if (!source.length || matched < Math.min(3, source.length)) return null

  // the cursor's word; one not found (in maths, a macro's words) is counted from a found one
  let k = source.findIndex(w => w.to >= column)
  if (k < 0) k = source.length - 1
  let at = match[k]
  if (at < 0) {
    const before = match.slice(0, k).findLastIndex(j => j >= 0)
    const after = match.findIndex((j, i) => i > k && j >= 0)
    at = before >= 0 ? match[before] + k - before : match[after] - after + k
    at = Math.max(0, Math.min(at, candidates.length - 1))
  }
  const anchor = candidates[at]

  const size = text[anchor].parts[0].size
  const gaps = boxes.flatMap(a =>
    boxes
      .filter(b => b.page === a.page && b.v > a.v + size / 2)
      .map(b => b.v - a.v)
  )
  const pitch = gaps.length ? Math.min(...gaps) : 1.2 * size
  const { start, end } = sentenceBounds(text, anchor, pitch)

  return {
    word: rectangles(text[anchor].parts),
    sentence: rectangles(text.slice(start, end + 1).flatMap(w => w.parts)),
  }
}

export type PdfSyncContext = {
  words: string[]
  at: number
  start: number
  end: number
}

export type SourceDoc = {
  lines: number
  line(n: number): { from: number; text: string }
}

/** PDF -> Code context around a click point (x, top): clicked word, sentence and nearby prose. */
export function pdfClickContext(
  words: PdfWord[],
  x: number,
  top: number
): PdfSyncContext | null {
  let clicked: PdfWord | undefined
  let best = Infinity
  for (const w of words) {
    const p = w.parts[0]
    const d =
      Math.max(0, p.x - x, x - (p.x + p.width)) +
      4 *
        Math.max(0, p.top - 0.95 * p.size - top, top - (p.top + 0.35 * p.size))
    if (d < best) [best, clicked] = [d, w]
  }
  if (!clicked || best > 60) return null

  const p0 = clicked.parts[0]
  // Median size on the clicked line keeps body prose even when clicking inline-math subscripts
  // and drops smaller lineno margin numbers (e.g. 8.52pt vs 9.96pt).
  const sizes = words
    .filter(w => Math.abs(w.parts[0].top - p0.top) <= Math.max(p0.size, 6))
    .map(w => w.parts[0].size)
    .sort((a, b) => a - b)
  const size = sizes[Math.floor(sizes.length / 2)] ?? p0.size
  const sameSize = words.filter(
    w => w === clicked || Math.abs(w.parts[0].size - size) <= 0.12 * size
  )
  // Split nearby lines at column gutters (> 1.8 * size) and keep the column holding `clicked`
  const lines: PdfWord[][] = []
  for (const w of sameSize) {
    if (Math.abs(w.parts[0].top - p0.top) > 6 * size) continue
    const line = lines.find(
      l => Math.abs(l[0].parts[0].top - w.parts[0].top) < 1
    )
    if (line) line.push(w)
    else lines.push([w])
  }
  const segs = lines.flatMap(line => {
    line.sort((a, b) => a.parts[0].x - b.parts[0].x)
    const out: { l: number; r: number; hit: boolean }[] = []
    for (const w of line) {
      const p = w.parts[0]
      const last = out[out.length - 1]
      if (last && p.x - last.r <= 1.8 * size) {
        last.r = Math.max(last.r, p.x + p.width)
        last.hit ||= w === clicked
      } else out.push({ l: p.x, r: p.x + p.width, hit: w === clicked })
    }
    return out
  })
  const hit = segs.find(s => s.hit) ?? { l: p0.x, r: p0.x + p0.width }
  let [colL, colR] = [hit.l, hit.r]
  for (const s of segs)
    if (s.r >= colL && s.l <= colR)
      [colL, colR] = [Math.min(colL, s.l), Math.max(colR, s.r)]

  const text = joinHyphens(
    sameSize.filter(w => {
      const cx = w.parts[0].x + w.parts[0].width / 2
      return cx >= colL - 1 && cx <= colR + 1
    })
  )
  const anchor = text.findIndex(w => w.parts.includes(p0))
  if (anchor < 0) return null

  const tops = [
    ...new Set(text.map(w => Math.round(w.parts[0].top * 2) / 2)),
  ].sort((a, b) => a - b)
  const gaps = tops
    .slice(1)
    .map((t, i) => t - tops[i])
    .filter(g => g > 0.5 * size)
  const { start, end } = sentenceBounds(
    text,
    anchor,
    gaps.length ? Math.min(...gaps) : 1.2 * size,
    size
  )
  const from = Math.max(0, Math.min(start, anchor - 15))
  const to = Math.min(text.length - 1, Math.max(end, anchor + 15))
  return {
    words: text.slice(from, to + 1).map(w => w.key),
    at: anchor - from,
    start: start - from,
    end: end - from,
  }
}

type SourceWord = { key: string; from: number; to: number; line: number }

// Smith-Waterman local alignment: skipping a PDF key is cheap (-0.5) so multi-word citations or
// inline maths in the PDF don't break prose alignment.
function localAlign(pdf: string[], src: SourceWord[], targetLine: number) {
  const [n, m, cols] = [pdf.length, src.length, src.length + 1]
  const score = new Float32Array((n + 1) * cols)
  const trace = new Uint8Array((n + 1) * cols)
  let [best, bi, bj] = [0, 0, 0]
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const d =
        score[(i - 1) * cols + j - 1] +
        (pdf[i - 1] === src[j - 1].key
          ? 4 + (src[j - 1].line === targetLine ? 0.25 : 0)
          : -3)
      const up = score[(i - 1) * cols + j] - 0.5
      const left = score[i * cols + j - 1] - 2
      const v = Math.max(0, d, up, left)
      const idx = i * cols + j
      score[idx] = v
      trace[idx] = v === 0 ? 0 : v === d ? 1 : v === up ? 2 : 3
      if (v > best) [best, bi, bj] = [v, i, j]
    }
  const map = new Array<number>(n).fill(-1)
  for (let i = bi, j = bj; i > 0 && j > 0; ) {
    const t = trace[i * cols + j]
    if (t === 0) break
    if (t === 1) {
      if (pdf[i - 1] === src[j - 1].key) map[i - 1] = j - 1
      i--
      j--
    } else if (t === 2) i--
    else j--
  }
  return { map, score: best }
}

const STRUCTURAL =
  /^\\(begin|end|section|subsection|subsubsection|chapter|paragraph|caption)\b/

/** Aligns a PDF click's word/sentence context onto LaTeX source around `targetLine`. */
export function locateInSource(
  doc: SourceDoc,
  targetLine: number,
  ctx: PdfSyncContext
): { word: [number, number]; sentence: [number, number] } | null {
  if (!ctx.words.length || targetLine < 1 || targetLine > doc.lines) return null
  const isProse = (n: number) => {
    const t = doc.line(n).text.trim()
    return t.length > 0 && !STRUCTURAL.test(t)
  }
  const evalAt = (centre: number, radius: number, minHits: number) => {
    let [lo, hi] = [centre, centre]
    if (isProse(centre)) {
      while (lo > Math.max(1, centre - radius) && isProse(lo - 1)) lo--
      while (hi < Math.min(doc.lines, centre + radius) && isProse(hi + 1)) hi++
    }
    const src: SourceWord[] = []
    for (let n = lo; n <= hi; n++) {
      const { from, text } = doc.line(n)
      for (const w of sourceWords(text))
        src.push({ key: w.key, from: from + w.from, to: from + w.to, line: n })
    }
    if (!src.length) return null
    const { map, score } = localAlign(ctx.words, src, centre)
    return map.filter(j => j >= 0).length >= Math.min(minHits, ctx.words.length)
      ? { src, map, score }
      : null
  }

  const match =
    evalAt(targetLine, 3, 2) ??
    [targetLine - 1, targetLine + 1]
      .filter(n => n >= 1 && n <= doc.lines)
      .map(n => evalAt(n, 1, 3))
      .filter((r): r is NonNullable<typeof r> => r != null)
      .sort((a, b) => b.score - a.score)[0]
  if (!match) return null

  const { src, map } = match
  let word: [number, number]
  if (map[ctx.at] >= 0) {
    word = [src[map[ctx.at]].from, src[map[ctx.at]].to]
  } else {
    const l = map.slice(0, ctx.at).findLastIndex(j => j >= 0)
    const rRel = map.slice(ctx.at + 1).findIndex(j => j >= 0)
    const r = rRel >= 0 ? ctx.at + 1 + rRel : -1
    if (l >= 0 && r >= 0 && src[map[l]].to < src[map[r]].from) {
      // Unmatched token (inline maths, citation, hard hyphen across lines): bracket the gap
      const [a, b] = [src[map[l]].to, src[map[r]].from]
      const first = doc.line(src[map[l]].line)
      const lines = []
      for (let n = src[map[l]].line; n <= src[map[r]].line; n++)
        lines.push(doc.line(n).text)
      const gap = lines.join('\n').slice(a - first.from, b - first.from)
      const [lead, trail] = [
        gap.length - gap.trimStart().length,
        gap.length - gap.trimEnd().length,
      ]
      word =
        a + lead < b - trail
          ? [a + lead, b - trail]
          : [src[map[l]].from, src[map[l]].to]
    } else if (l >= 0 || r >= 0) {
      const w = src[map[l >= 0 ? l : r]]
      word = [w.from, w.to]
    } else return null
  }

  const sent = map.slice(ctx.start, ctx.end + 1).filter(j => j >= 0)
  const sFrom = sent.length ? src[sent[0]].from : word[0]
  let sTo = sent.length ? src[sent[sent.length - 1]].to : word[1]
  const endLine = doc.line(
    sent.length ? src[sent[sent.length - 1]].line : targetLine
  )
  const stop = /^([}\])]*[.!?])/.exec(
    endLine.text.slice(sTo - endLine.from, sTo - endLine.from + 3)
  )
  if (stop) sTo += stop[1].length
  return { word, sentence: [Math.min(sFrom, word[0]), Math.max(sTo, word[1])] }
}
