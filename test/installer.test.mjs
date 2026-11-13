import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

test('installer handles versions, refuses running apps and ZIP plugin rejects corrupt data', {skip:process.platform!=='win32'}, t => {
  const root=fileURLToPath(new URL('..',import.meta.url))
  const cache=path.join(process.env.LOCALAPPDATA,'electron-builder/Cache/nsis-3.0.4.1')
  const nsis=fs.existsSync(cache)&&fs.readdirSync(cache).map(p=>path.join(cache,p)).find(p=>fs.existsSync(path.join(p,'makensis.exe')))
  if(!nsis){t.skip('Run electron-builder once to download the NSIS compiler');return}
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-installer-check-'))
  const key=`Software\\LocalOverleafDesktop-InstallerTest-${randomUUID()}`
  const regKey=`HKCU\\${key}`, exe=path.join(dir,'check.exe')
  const run=(file,args)=>spawnSync(file,args,{windowsHide:true,encoding:'utf8'})
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')))
  const appDir=path.join(dir,'app')
  fs.mkdirSync(appDir)
  fs.writeFileSync(path.join(dir,'check.nsi'),`
Name "Installer confirmation check"
OutFile "${exe}"
InstallDir "${appDir}"
RequestExecutionLevel user
!include MUI2.nsh
!define PRODUCT_NAME "Local Overleaf Desktop"
!define VERSION "${pkg.version}"
!include "${path.join(root,'config/installer.nsh')}"
!define UNINSTALL_REGISTRY_KEY "${key}"
!define INSTALL_REGISTRY_KEY "${key}"
!define APP_EXECUTABLE_FILENAME "app.exe"
!addincludedir "${path.join(root,'node_modules/app-builder-lib/templates/nsis/include')}"
!include allowOnlyOneInstallerInstance.nsh
!insertmacro customPageAfterChangeDir
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE English
Function .onInit
  SetRegView 64
  SetShellVarContext current
  !insertmacro customInit
FunctionEnd
Section
  !insertmacro CHECK_APP_RUNNING
  SetErrorLevel 0
SectionEnd
`)
  try {
    const build=run(path.join(nsis,'makensis.exe'),['/WX','/V2',path.join(dir,'check.nsi')])
    assert.equal(build.status,0,build.stdout+build.stderr)
    assert.equal(run(exe,['/S']).status,0,'fresh install')
    fs.writeFileSync(path.join(dir,'app.exe'),'test marker')
    assert.equal(run('reg.exe',['add',regKey,'/v','InstallLocation','/d',dir,'/f','/reg:64']).status,0)
    for(const previous of ['0.1.9','0.2.4']){
      assert.equal(run('reg.exe',['add',regKey,'/v','DisplayVersion','/d',previous,'/f','/reg:64']).status,0)
      assert.equal(run(exe,['/S']).status,0,`upgrade from ${previous}`)
    }
    assert.equal(run('reg.exe',['add',regKey,'/v','DisplayVersion','/d',pkg.version,'/f','/reg:64']).status,0)
    assert.equal(run(exe,['/S']).status,2,'same version must abort')
    assert.equal(fs.readFileSync(path.join(dir,'app.exe'),'utf8'),'test marker','refusal must preserve installed files')
    fs.unlinkSync(path.join(dir,'app.exe'))
    assert.equal(run(exe,['/S']).status,0,'stale uninstall registration must not block repair')
    const ping=path.join(appDir,'app.exe')
    fs.copyFileSync(path.join(process.env.SystemRoot,'System32/ping.exe'),ping)
    const child=spawn(ping,['-t','127.0.0.1'],{windowsHide:true,stdio:'ignore'})
    try {
      assert.equal(run(exe,['/S']).status,3,'running app must refuse setup without killing it')
      assert.doesNotThrow(()=>process.kill(child.pid,0),'running app was killed by setup')
    } finally {
      child.kill()
    }
    // Exercise the builder's ZIP plugin without its interactive error dialog.
    const resources=path.join(process.env.LOCALAPPDATA,'electron-builder/Cache/nsis-resources-3.4.1')
    const plugins=fs.readdirSync(resources).map(p=>path.join(resources,p,'plugins/x86-unicode')).find(p=>fs.existsSync(path.join(p,'nsisunz.dll')))
    assert(plugins,'NSIS ZIP plugin')
    fs.writeFileSync(path.join(dir,'broken.zip'),'not a ZIP archive')
    fs.writeFileSync(path.join(dir,'zip.nsi'),`
Unicode true
Name "ZIP failure check"
OutFile "${path.join(dir,'zip.exe')}"
RequestExecutionLevel user
!include MUI2.nsh
!define PRODUCT_NAME "Local Overleaf Desktop"
!define VERSION "${pkg.version}"
!define UNINSTALL_REGISTRY_KEY "${key}"
!define INSTALL_REGISTRY_KEY "${key}"
!define APP_EXECUTABLE_FILENAME "app.exe"
!include "${path.join(root,'config/installer.nsh')}"
!addplugindir /x86-unicode "${plugins}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE English
Function .onInit
  !insertmacro customInit
FunctionEnd
Section
  InitPluginsDir
  StrCpy $INSTDIR "${appDir}"
  File /oname=$PLUGINSDIR\\app-64.zip "${path.join(dir,'broken.zip')}"
  nsisunz::Unzip "$PLUGINSDIR\\app-64.zip" "$INSTDIR"
  Pop $0
  StrCmp $0 "success" +3
  SetErrorLevel 1
  Quit
  SetErrorLevel 0
SectionEnd
`)
    const zipBuild=run(path.join(nsis,'makensis.exe'),['/WX','/V2',path.join(dir,'zip.nsi')])
    assert.equal(zipBuild.status,0,zipBuild.stdout+zipBuild.stderr)
    const corrupt=run(path.join(dir,'zip.exe'),['/S'])
    assert.equal(corrupt.status,1,'ZIP plugin must reject corrupt data')
  } finally {
    run('reg.exe',['delete',regKey,'/f','/reg:64'])
    assert.equal(fs.realpathSync(dir),dir)
    fs.rmSync(dir,{recursive:true,force:true})
  }
})
