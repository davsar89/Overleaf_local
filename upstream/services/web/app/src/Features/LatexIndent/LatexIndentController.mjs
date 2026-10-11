// @ts-check

import fs from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'
import settings from '@overleaf/settings'
import { expressify } from '@overleaf/promise-utils'
import { z, parseReq } from '../../infrastructure/Validation.mjs'
import { runTool } from '../../../../../../libraries/desktop-runtime/process.mjs'

const LATEXINDENT_TIMEOUT_MS = 30 * 1000

const formatSchema = z.object({
  body: z.object({
    text: z.string().max(settings.max_doc_length),
    // the editor's indent unit, passed to latexindent as defaultIndent
    indent: z.string().regex(/^( {1,8}|\t)$/),
  }),
})

/**
 * Formats LaTeX with the latexindent shipped in the bundled TeX tree, run by the
 * bundled Perl directly rather than MiKTeX's launcher, so nothing is downloaded.
 * Only defaultIndent is set: no settings files or line-break modes, so the text
 * being formatted cannot change how latexindent behaves.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function format(req, res) {
  const { body } = parseReq(req, formatSchema)
  const dir = await fs.mkdtemp(
    Path.join(settings.path.dumpFolder, 'latexindent-')
  )
  const closed = new AbortController()
  res.once('close', () => closed.abort())
  try {
    await fs.writeFile(Path.join(dir, 'input.tex'), body.text)
    const indent = body.indent === '\t' ? '\\t' : body.indent
    const { code, output } = await runTool(
      'perl',
      [
        process.env.LATEXINDENT_SCRIPT,
        '-s',
        '-g=indent.log',
        '-o=output.tex',
        `-y=defaultIndent:"${indent}"`,
        'input.tex',
      ],
      dir,
      AbortSignal.any([
        closed.signal,
        AbortSignal.timeout(LATEXINDENT_TIMEOUT_MS),
      ])
    )
    if (closed.signal.aborted) return
    const text =
      code === 0
        ? await fs
            .readFile(Path.join(dir, 'output.tex'), 'utf8')
            .catch(() => null)
        : null
    if (text === null) {
      logger.warn({ code, output }, 'latexindent failed')
      return res.status(422).end()
    }
    // Perl on Windows writes CRLF; Overleaf documents use LF
    res.json({ text: text.replace(/\r\n/g, '\n') })
  } finally {
    await fs
      .rm(dir, { recursive: true, force: true, maxRetries: 3 })
      .catch(err => logger.warn({ err, dir }, 'latexindent cleanup failed'))
  }
}

export default { format: expressify(format) }
