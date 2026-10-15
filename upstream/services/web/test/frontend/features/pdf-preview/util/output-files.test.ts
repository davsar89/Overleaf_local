import { expect } from 'chai'
import sinon from 'sinon'
import { handleLogFiles } from '@/features/pdf-preview/util/output-files'

const file = (path: string) =>
  ({ path, url: `/${path}`, build: 'build' }) as any
const data = (status = 'failure') =>
  ({ status, options: {}, outputFiles: [] }) as any

describe('compile diagnostic fallback', function () {
  afterEach(() => sinon.restore())
  it('shows compiler output when TeX never produced a log', async function () {
    const fetch = sinon.stub(globalThis, 'fetch')
    fetch
      .onFirstCall()
      .resolves(new Response('latexmk failed before TeX started'))
    fetch.onSecondCall().resolves(new Response('main file not found'))
    const result = await handleLogFiles(
      new Map([
        ['output.stdout', file('output.stdout')],
        ['output.stderr', file('output.stderr')],
      ]),
      data(),
      new AbortController().signal
    )
    expect(result.logEntries.errors).to.have.length(1)
    expect(result.log)
      .to.include('main file not found')
      .and.include('latexmk failed')
  })
  it('reports an unreadable log even when a PDF was produced', async function () {
    sinon.stub(globalThis, 'fetch').resolves(new Response('', { status: 404 }))
    const result = await handleLogFiles(
      new Map([['output.log', file('output.log')]]),
      data('success'),
      new AbortController().signal
    )
    expect(result.logEntries.errors).to.have.length(1)
    expect(result.log).to.include('Could not read output.log')
  })
  it('does not turn an aborted stale log request into current diagnostics', async function () {
    const controller = new AbortController()
    sinon.stub(globalThis, 'fetch').callsFake(async () => {
      controller.abort()
      throw new Error('aborted')
    })
    let error: unknown
    try {
      await handleLogFiles(
        new Map([['output.log', file('output.log')]]),
        data(),
        controller.signal
      )
    } catch (e) {
      error = e
    }
    expect(error).to.be.instanceOf(Error)
  })
})
