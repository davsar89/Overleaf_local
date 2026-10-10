import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import path from 'node:path'

test('PnP loader resolves native files, packaged imports and missing-module errors',()=>{
  const root=fileURLToPath(new URL('../upstream/',import.meta.url))
  const code=`
    import assert from 'node:assert/strict';
    import {createRequire} from 'node:module';
    const require=createRequire(${JSON.stringify(path.join(root,'services/web/package.json'))});
    const file=await import(${JSON.stringify(pathToFileURL(path.join(root,'libraries/desktop-runtime/lifecycle.mjs')).href)});
    assert.equal(typeof file.command,'function');
    const packageModule=await import(require.resolve('lodash'));
    assert.equal(packageModule.default.sum([1,2,3]),6);
    await assert.rejects(import('./does-not-exist.mjs'),{code:'ERR_MODULE_NOT_FOUND'});
    await assert.rejects(import('overleaf-missing-dependency-check'),{code:'ERR_MODULE_NOT_FOUND'});
  `
  const run=spawnSync(process.execPath,['--require',path.join(root,'.pnp.cjs'),'--import',pathToFileURL(path.join(root,'.pnp.register.mjs')).href,'--input-type=module','-e',code],{cwd:path.join(root,'services/web'),windowsHide:true,encoding:'utf8'})
  assert.equal(run.status,0,run.stderr)
})
