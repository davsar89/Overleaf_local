import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {resolveResourcePath} from '../upstream/libraries/desktop-runtime/paths.mjs'
for (const [platform,p,root] of [['windows',path.win32,'C:\\work space\\é'],['linux',path.posix,'/tmp/work space/é']]) {
  test(platform+' accepts project files and rejects escapes',()=>{
    assert.equal(resolveResourcePath(root,'chapter/main.tex',p),p.join(root,'chapter/main.tex'))
    for(const value of ['..','../outside.tex','../é-other/main.tex',root]) assert.throws(()=>resolveResourcePath(root,value,p))
    if(platform==='windows') for(const value of ['D:\\file.tex','..\\escape.tex','main.tex:secret']) assert.throws(()=>resolveResourcePath(root,value,p))
  })
}
