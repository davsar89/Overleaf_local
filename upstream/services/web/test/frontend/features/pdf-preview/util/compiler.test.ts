import { expect } from 'chai'
import sinon from 'sinon'
import DocumentCompiler from '@/features/pdf-preview/util/compiler'
import * as requests from '@/infrastructure/fetch-json'
import * as metrics from '@/features/pdf-preview/util/metrics'

const deferred = () => {
  let resolve!: (value: any) => void
  const promise = new Promise<any>(r => {
    resolve = r
  })
  return { promise, resolve }
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

describe('DocumentCompiler main-document transitions', function () {
  let compiler: DocumentCompiler
  let root: { rootDocId: string | null; rootResourcePath: string }
  let post: sinon.SinonStub
  let setData: sinon.SinonSpy
  beforeEach(function () {
    root = { rootDocId: 'A', rootResourcePath: 'main.tex' }
    post = sinon.stub(requests, 'postJSON')
    sinon
      .stub(metrics, 'trackPdfDownload')
      .returns({ deliveryLatencies: {}, firstRenderDone: () => {} } as any)
    setData = sinon.spy()
    compiler = new DocumentCompiler({
      compilingRef: { current: false },
      projectId: 'project',
      setChangedAt: sinon.spy(),
      setCompiling: sinon.spy(),
      setData,
      setFirstRenderDone: sinon.spy(),
      setDeliveryLatencies: sinon.spy(),
      setError: sinon.spy(),
      cleanupCompileResult: sinon.spy(),
      // a signal nothing aborts; Node's AbortSignal.any (signalWithTimeout) refuses jsdom's
      signal: AbortSignal.any([]),
      openDocs: { awaitBufferedOps: async () => {} } as any,
      getRootDocInfo: () => root,
    })
  })
  afterEach(function () {
    compiler.debouncedAutoCompile.cancel()
    sinon.restore()
  })

  it('waits for the selected file to be present in the file tree', async function () {
    root = { rootDocId: 'new', rootResourcePath: '' }
    compiler.updateRootDoc(() => root)
    await compiler.compile()
    expect(post).not.to.have.been.called
    root = { ...root, rootResourcePath: 'new.tex' }
    compiler.updateRootDoc(() => root)
    post.resolves({ status: 'success', outputFiles: [] })
    await compiler.compile()
    expect(post.firstCall.args[1].body.rootResourcePath).to.equal('new.tex')
  })

  it('discards the old result and serializes a compile for the newest root', async function () {
    const first = deferred(),
      last = deferred()
    post.onFirstCall().returns(first.promise)
    post.onSecondCall().returns(last.promise)
    const oldRun = compiler.compile()
    await tick()
    for (const id of ['B', 'C']) {
      root = { rootDocId: id, rootResourcePath: `${id}.tex` }
      compiler.updateRootDoc(() => root)
      await compiler.compile()
    }
    expect(post.callCount).to.equal(1)
    first.resolve({ status: 'success', outputFiles: [] })
    await oldRun
    await tick()
    expect(setData).not.to.have.been.called
    expect(post.callCount).to.equal(2)
    expect(post.secondCall.args[1].body.rootDoc_id).to.equal('C')
    last.resolve({ status: 'success', outputFiles: [] })
    await tick()
    expect(setData.lastCall.args[0].rootDocId).to.equal('C')
  })

  it('rejects an old A result after an A to B to A transition', async function () {
    const first = deferred()
    post.onFirstCall().returns(first.promise)
    post.onSecondCall().resolves({ status: 'success', outputFiles: [] })
    const run = compiler.compile()
    await tick()
    const original = root
    root = { rootDocId: 'B', rootResourcePath: 'other.tex' }
    compiler.updateRootDoc(() => root)
    root = original
    compiler.updateRootDoc(() => root)
    await compiler.compile()
    first.resolve({ status: 'success', outputFiles: [], stale: true })
    await run
    await tick()
    expect(setData.callCount).to.equal(1)
    expect(setData.firstCall.args[0].stale).to.equal(undefined)
  })

  it('drops the auto-compile still waiting when a compile runs', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
    })
    post.resolves({ status: 'success', outputFiles: [] })
    compiler.debouncedAutoCompile() // an edit
    await compiler.compile() // Ctrl+Enter before the auto-compile's 2.5 s
    clock.tick(6000) // past its 5 s at most
    await new Promise(resolve => setImmediate(resolve)) // a compile started would have posted
    expect(post).to.have.been.calledOnce
  })
})
