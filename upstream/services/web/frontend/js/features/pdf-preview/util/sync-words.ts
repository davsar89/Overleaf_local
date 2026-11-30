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
  const end = (at: number) => {
    if (word) words.push({ key: keyOf(word), from, to: at })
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
      end(i)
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
      } else if (!IN_WORD.test(name)) {
        end(start)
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
    } else {
      end(i)
      i++
    }
  }
  end(line.length)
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
        hyphen: item.hasEOL && /^[-\u00ad]$/.test(after),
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
  const text: PdfWord[] = []
  for (const word of words) {
    if (centre(word.parts[0]) < left || centre(word.parts[0]) > right) continue
    const last = text[text.length - 1]
    if (last?.hyphen)
      text[text.length - 1] = {
        ...word,
        key: last.key + word.key,
        parts: [...last.parts, ...word.parts],
        upper: last.upper,
      }
    else text.push(word)
  }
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

  // its sentence, within 60 words each way, the same type size and no drop of more than 1.5
  // lines (to display maths or a footnote); a line's pitch is the least gap between the boxes
  const size = text[anchor].parts[0].size
  const gaps = boxes.flatMap(a =>
    boxes
      .filter(b => b.page === a.page && b.v > a.v + size / 2)
      .map(b => b.v - a.v)
  )
  const pitch = gaps.length ? Math.min(...gaps) : 1.2 * size
  const same = (w: PdfWord) => Math.abs(w.parts[0].size - size) <= 0.15 * size
  const joined = (a: PdfWord, b: PdfWord) =>
    same(a) &&
    same(b) &&
    !endsBetween(a, b) &&
    b.parts[0].top - a.parts[a.parts.length - 1].top <= 1.5 * pitch
  let start = anchor
  while (
    start > 0 &&
    anchor - start < 60 &&
    joined(text[start - 1], text[start])
  )
    start--
  let end = anchor
  while (
    end < text.length - 1 &&
    end - anchor < 60 &&
    joined(text[end], text[end + 1])
  )
    end++

  return {
    word: rectangles(text[anchor].parts),
    sentence: rectangles(text.slice(start, end + 1).flatMap(w => w.parts)),
  }
}
