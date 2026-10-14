import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {PassThrough} from 'node:stream'
import {fileURLToPath} from 'node:url'

test('a cancelled static response does not crash the web service', async()=>{
  const require=createRequire(new URL('../upstream/services/web/package.json',import.meta.url))
  createRequire(import.meta.url)('../upstream/.pnp.cjs').setup()
  const send=createRequire(require.resolve('express/package.json'))('send')
  const response=new PassThrough()
  response.destroy()
  const sender=send({headers:{}},fileURLToPath(import.meta.url))
  sender.res=response
  let fileStream
  sender.on('stream',stream=>{fileStream=stream})
  assert.doesNotThrow(()=>sender.stream(fileURLToPath(import.meta.url),{}))
  assert.equal(fileStream.destroyed,true)
  await new Promise(resolve=>fileStream.on('close',resolve))
})
