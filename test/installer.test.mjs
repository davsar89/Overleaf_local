import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

test('installer rejects silent same-version overwrite, allows new/different versions', {skip:process.platform!=='win32'}, t => {
  const root=fileURLToPath(new URL('..',import.meta.url))
  const cache=path.join(process.env.LOCALAPPDATA,'electron-builder/Cache/nsis-3.0.4.1')
  const nsis=fs.existsSync(cache)&&fs.readdirSync(cache).map(p=>path.join(cache,p)).find(p=>fs.existsSync(path.join(p,'makensis.exe')))
  if(!nsis){t.skip('Run electron-builder once to download the NSIS compiler');return}
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-installer-check-'))
  const key=`Software\\LocalOverleafDesktop-InstallerTest-${randomUUID()}`
  const regKey=`HKCU\\${key}`, exe=path.join(dir,'check.exe')
  const run=(file,args)=>spawnSync(file,args,{windowsHide:true,encoding:'utf8'})
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')))
  fs.writeFileSync(path.join(dir,'check.nsi'),`
Name "Installer confirmation check"
OutFile "${exe}"
RequestExecutionLevel user
!include MUI2.nsh
!define PRODUCT_NAME "Local Overleaf Desktop"
!define VERSION "${pkg.version}"
!include "${path.join(root,'config/installer.nsh')}"
!define UNINSTALL_REGISTRY_KEY "${key}"
!define INSTALL_REGISTRY_KEY "${key}"
!define APP_EXECUTABLE_FILENAME "app.exe"
!insertmacro customPageAfterChangeDir
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE English
Function .onInit
  SetRegView 64
  SetShellVarContext current
  !insertmacro customInit
FunctionEnd
Section
  SetErrorLevel 0
SectionEnd
`)
  try {
    const build=run(path.join(nsis,'makensis.exe'),['/WX','/V2',path.join(dir,'check.nsi')])
    assert.equal(build.status,0,build.stdout+build.stderr)
    assert.equal(run(exe,['/S']).status,0,'fresh install')
    fs.writeFileSync(path.join(dir,'app.exe'),'test marker')
    assert.equal(run('reg.exe',['add',regKey,'/v','InstallLocation','/d',dir,'/f','/reg:64']).status,0)
    assert.equal(run('reg.exe',['add',regKey,'/v','DisplayVersion','/d','different-version','/f','/reg:64']).status,0)
    assert.equal(run(exe,['/S']).status,0,'different version')
    assert.equal(run('reg.exe',['add',regKey,'/v','DisplayVersion','/d',pkg.version,'/f','/reg:64']).status,0)
    assert.equal(run(exe,['/S']).status,2,'same version must abort')
    fs.unlinkSync(path.join(dir,'app.exe'))
    assert.equal(run(exe,['/S']).status,0,'stale uninstall registration must not block repair')
  } finally {
    run('reg.exe',['delete',regKey,'/f','/reg:64'])
    assert.equal(fs.realpathSync(dir),dir)
    fs.rmSync(dir,{recursive:true,force:true})
  }
})
