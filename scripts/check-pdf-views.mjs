// Real-app check of both PDF views, driven with real input events in Electron:
// - compiled PDF: right-click -> "Go to code location" jumps the editor to the
//   source line (plus Shift, Escape, scroll and double-click behaviour);
// - file view: a PDF's 100% is its printed size, and at high zoom only pages
//   on screen hold a bitmap.
// Start the dev server first (node scripts/start.mjs --dev), then run:
//   npx electron scripts/check-pdf-views.mjs
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {app,BrowserWindow} from 'electron'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const base=process.env.OVERLEAF_CHECK_URL||'http://localhost:8784'
const output=path.join(root,'.dev-profile/verification');fs.mkdirSync(output,{recursive:true})
app.setPath('userData',path.join(output,'electron-check'))
// Keep painting while other windows cover this one; pdf.js only draws painted pages.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))

// A unique word on page 2, so the jump must cross pages and land on one line.
const word='Zanzibarword'
const tex='\\documentclass{article}\n\\begin{document}\nFirst page text.\n\\newpage\nSecond page: the Zanzibarword marks this line.\n\\end{document}\n'
const lineOf=text=>tex.split('\n').findIndex(line=>line.includes(text))+1
const fixture=path.join(root,'upstream/services/web/cypress/fixtures/build/output.pdf') // 3 pages
let pageWidthPt
// Returns the project zip; the page width comes from pdfinfo, not from our code.
function prepareProject(){
  const pdfinfo=spawnSync(path.join(root,'runtime/tex/texmfs/install/miktex/bin/x64/pdfinfo.exe'),[fixture],{windowsHide:true,encoding:'utf8'})
  assert.equal(pdfinfo.status,0,pdfinfo.stderr)
  assert.match(pdfinfo.stdout,/^Pages:\s+3$/m)
  pageWidthPt=Number(pdfinfo.stdout.match(/^Page size:\s+([\d.]+) x/m)[1])
  const dir=fs.mkdtempSync(path.join(output,'pdf-views-'))
  fs.writeFileSync(path.join(dir,'main.tex'),tex);fs.copyFileSync(fixture,path.join(dir,'pages.pdf'))
  // Windows' bsdtar writes zips; a GNU tar earlier on PATH would not.
  const zipped=spawnSync(path.join(process.env.SystemRoot,'System32/tar.exe'),['-a','-cf','project.zip','main.tex','pages.pdf'],{cwd:dir,windowsHide:true,encoding:'utf8'})
  assert.equal(zipped.status,0,zipped.stderr)
  return fs.readFileSync(path.join(dir,'project.zip'))
}

let win
const js=code=>win.webContents.executeJavaScript(code)
async function until(what,code,ms=60000){
  const deadline=Date.now()+ms
  while(Date.now()<deadline){const value=await js(code);if(value)return value;await sleep(250)}
  throw new Error('Timed out waiting for '+what)
}
function mouse(x,y,{button='left',clickCount=1,modifiers=[]}={}){
  x=Math.round(x);y=Math.round(y)
  win.webContents.sendInputEvent({type:'mouseMove',x,y,modifiers})
  for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x,y,button,clickCount,modifiers})
}
const key=keyCode=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode})}
// Centre of a letter inside `text`, within elements matching `scope`; scrolls it into view first.
async function textPoint(scope,text){
  const find=`[...document.querySelectorAll(${JSON.stringify(scope)})].flatMap(el=>[...el.childNodes]).find(n=>n.nodeType===3&&n.data.includes(${JSON.stringify(text)}))`
  await until(`"${text}" in ${scope}`,`!!(${find})`,120000)
  await js(`(${find}).parentElement.scrollIntoView({block:'center'})`)
  await sleep(600) // let pdf.js draw the newly visible page
  return js(`(()=>{const n=${find},i=n.data.indexOf(${JSON.stringify(text)}),r=document.createRange();r.setStart(n,i+1);r.setEnd(n,i+2);const b=r.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
}
const menuOpen=()=>js(`!!document.querySelector('.context-menu')`)
// The editor line holding the selection/cursor (the jump selects the word, which hides the active-line marker).
const cursorLine=`(()=>{const s=document.getSelection(),n=s?.focusNode,line=(n?.nodeType===3?n.parentElement:n)?.closest?.('.cm-content .cm-line');return line?{selected:s.toString(),text:line.textContent,number:[...document.querySelectorAll('.cm-content .cm-line')].indexOf(line)+1}:null})()`
const cursorOn=text=>`(${cursorLine}?.text??'').includes(${JSON.stringify(text)})`
const pass=message=>console.log('PASS '+message)

async function checkContextMenu(){
  const pdfText='.pdfjs-viewer-inner .textLayer span'
  let point=await textPoint(pdfText,word)

  mouse(point.x,point.y,{button:'right',modifiers:['shift']})
  await sleep(500);assert.equal(await menuOpen(),false,'Shift+right-click must leave the native menu alone')
  pass('Shift+right-click opens no custom menu')

  mouse(point.x,point.y,{button:'right'})
  await until('context menu',`!!document.querySelector('.context-menu')`,5000)
  key('Escape');await sleep(300);assert.equal(await menuOpen(),false,'Escape must close the menu')
  pass('Escape closes the menu')

  mouse(point.x,point.y,{button:'right'})
  await until('context menu',`!!document.querySelector('.context-menu')`,5000)
  await js(`document.querySelector('.pdfjs-viewer-inner').scrollTop+=40`)
  await sleep(300);assert.equal(await menuOpen(),false,'scrolling must close the menu')
  pass('scrolling the PDF closes the menu')

  point=await textPoint(pdfText,word)
  mouse(point.x,point.y,{button:'right'})
  const item=await until('menu item',`(()=>{const b=[...document.querySelectorAll('.context-menu button')].find(b=>b.textContent.includes('Go to code location'));if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`,5000)
  mouse(item.x,item.y)
  await until(`editor cursor on the "${word}" line`,cursorOn(word),15000)
  assert.equal(await menuOpen(),false,'the menu closes after choosing the item')
  const jumped=await js(cursorLine)
  assert.equal(jumped.number,lineOf(word));assert.equal(jumped.selected,word,'the word under the pointer is selected, as a double-click does')
  pass(`right-click > Go to code location jumped to line ${jumped.number} and selected "${jumped.selected}"`)

  // The double-click path shares the dispatch helper; it must still work.
  point=await textPoint(pdfText,'First')
  mouse(point.x,point.y,{clickCount:1});mouse(point.x,point.y,{clickCount:2})
  await until('editor cursor on the "First" line',cursorOn('First page text'),15000)
  assert.equal((await js(cursorLine)).number,lineOf('First page text'))
  pass(`double-click still jumps to code (line ${lineOf('First page text')})`)
}

async function checkFileView(){
  const name=await textPoint('.file-tree *','pages.pdf')
  mouse(name.x,name.y)
  await until('file view pages',`document.querySelectorAll('.file-view-pdf .pdf-page').length===3`,30000)
  const button=label=>`[...document.querySelectorAll('.file-view button')].find(b=>${label})`
  await js(`${button(`/^\\d+%$/.test(b.textContent.trim())`)}.click()`) // "100%"
  await until('100%',`${button(`b.textContent.trim()==='100%'`)}!==undefined`,5000)
  const width=await js(`document.querySelector('.file-view-pdf .pdf-page').getBoundingClientRect().width`)
  const expected=pageWidthPt*96/72
  assert(Math.abs(width-expected)<=1.5,`100% page width ${width}px, expected printed size ${expected.toFixed(1)}px`)
  pass(`file view 100% = printed size (${width.toFixed(1)}px for a ${pageWidthPt}pt page)`)

  for(let i=0;i<12;i++){
    const done=await js(`(()=>{const b=document.querySelector('.file-view button[aria-label="Zoom in"]');if(!b||b.disabled)return true;b.click();return false})()`)
    if(done)break
    await sleep(50)
  }
  await until('800%',`${button(`b.textContent.trim()==='800%'`)}!==undefined`,5000)
  const drawn=`[...document.querySelectorAll('.file-view-pdf .pdf-page canvas')].map(c=>c.width>0)`
  await until('first page drawn at 800%',`${drawn}[0]`,15000)
  await sleep(500)
  let state=await js(drawn)
  assert(state.filter(Boolean).length<=2,`at 800% only on-screen pages may hold a bitmap: ${state}`)
  pass(`at 800% only ${state.filter(Boolean).length} of 3 pages hold a bitmap`)

  await js(`(()=>{const a=document.querySelector('.file-view-zoom-area');a.scrollTop=a.scrollHeight})()`)
  await until('last page drawn after scrolling',`${drawn}[2]`,15000)
  state=await js(drawn)
  assert.equal(state[0],false,`the first page's bitmap must be released once far off screen: ${state}`)
  pass('scrolling to the end draws the last page and releases the first')
}

app.whenReady().then(async()=>{
  let code=0
  try{
    win=new BrowserWindow({width:1600,height:1000,show:true,webPreferences:{backgroundThrottling:false}})
    win.webContents.on('console-message',event=>{if(event.level==='error')console.error('[page] '+event.message)})
    await win.loadURL(base+'/project');console.log('… opened the project list')
    const b64=prepareProject().toString('base64')
    const created=await js(`(async()=>{
      const bytes=Uint8Array.from(atob(${JSON.stringify(b64)}),c=>c.charCodeAt(0))
      const form=new FormData();form.set('name','PDF views check.zip');form.set('qqfile',new Blob([bytes],{type:'application/zip'}),'PDF views check.zip')
      const csrf=document.querySelector('meta[name="ol-csrfToken"]').content
      return (await fetch('/project/new/upload',{method:'POST',headers:{'x-csrf-token':csrf},body:form})).json()
    })()`)
    assert.equal(created.success,true,JSON.stringify(created))
    console.log('… created project '+created.project_id)
    await win.loadURL(`${base}/project/${created.project_id}`);console.log('… opened the editor')
    // Compile if the editor did not start one on its own.
    const compiled=await js(`new Promise(resolve=>{const t=Date.now();const poll=()=>{if(document.querySelector('.pdfjs-viewer-inner .textLayer'))resolve(true);else if(Date.now()-t>20000)resolve(false);else setTimeout(poll,250)};poll()})`)
    if(!compiled)await js(`[...document.querySelectorAll('button')].find(b=>/^Recompile/.test(b.textContent.trim()))?.click()`)
    await checkContextMenu()
    await checkFileView()
    console.log(`All PDF view checks passed (project ${created.project_id})`)
  }catch(error){
    code=1;console.error('FAIL '+(error.stack||error))
    try{
      console.error('page state: '+await js(`JSON.stringify({viewers:document.querySelectorAll('.pdfjs-viewer-inner').length,pages:document.querySelectorAll('.pdfjs-viewer-inner .page').length,textLayers:document.querySelectorAll('.textLayer').length,iframes:document.querySelectorAll('iframe').length,menus:document.querySelectorAll('.context-menu').length,cursor:${cursorLine},buttons:[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(Boolean).slice(0,40)})`))
      fs.writeFileSync(path.join(output,'pdf-views-failure.png'),(await win.webContents.capturePage()).toPNG())
    }catch(diagnosticError){console.error('(no diagnostics: '+diagnosticError.message+')')}
  }
  app.exit(code)
})
