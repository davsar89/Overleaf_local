// Real-app check of the editor UI, driven with real input events in Electron:
// - compiled PDF: right-click -> "Go to code location" jumps the editor to the
//   source line (plus Shift, Escape, scroll and double-click behaviour);
// - latexindent: right-click, Format menu and Shift+Alt+F format the file or
//   the selected lines with the bundled latexindent, and one Ctrl+Z undoes it;
// - file view: a PDF's 100% is its printed size, and at high zoom only pages
//   on screen hold a bitmap;
// - Tools menu: Change template writes main_agu.tex, which becomes the main
//   document (marked in the file tree) and is what Recompile compiles even with
//   main.tex open; right-click > Set as main document moves the mark back;
//   Publication units estimates PU; the window title names no online editor;
// - New project > Existing folder opens a folder as a project of its LaTeX files (not .git, build files);
//   Open folder opens a project's folder; a folder no project uses asks, with the project named like
//   it preselected, which then takes it; a folder of two papers asks for the main document (the
//   check answers the system's folder chooser);
// - the file tree starts in Auto order (main document first) and its sort menu switches to Name;
// - a project opens on its main document (selected and revealed in the file tree) from Existing folder,
//   the project list and Open folder, and the editor follows a new one the folder sync picks;
// - Set up Git with a remote of its own history: Merge both histories, then Keep my version;
// - Git: New project > Git repository clones and opens; Tools > Sync with Git shows the edit and
//   Enter pushes it, as it does a move staged with git mv; Git settings tests the remote; a collaborator's commits make Sync with Git ask
//   on opening and before the next edit; File > Back to your projects leaves the editor;
//   Existing folder on a Git folder opens it with Git sync on (screenshots of each: verification/ui-*.png);
// - Clear cached files empties the compile folder and compiles again;
// - Go to code location in PDF marks the cursor's word and its sentence, not the paragraph;
// - Insert figure > Upload from computer saves 50% growth.png as 50_ growth.png;
// - Tools > Authors and affiliations: typing in the main document's author block opens it and changes
//   nothing (the title stays editable); Save renumbers the affiliations; Format still works; the
//   block of a new main document (a switch to AGU, Set as main document) is guarded at once;
//   Format > Line numbers in PDF and the right-click item write and remove \linenumbers.
// Start the dev server first (node scripts/start.mjs --dev), then run:
//   npx electron scripts/check-editor-ui.mjs
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {app,BrowserWindow,clipboard,ipcMain} from 'electron'
import {convertDocument} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'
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
// The list is badly indented on purpose, for latexindent; its enumerate keeps a 4-space base.
const tex='\\documentclass{article}\n\\def\\validationlabel{Test}\n\\begin{document}\nFirst page text.\n\\newpage\nSecond page: the Zanzibarword marks this line.\n\\begin{itemize}\n\\item Outer one\n    \\begin{enumerate}\n    \\item Nested two\n    \\end{enumerate}\n\\end{itemize}\n\\end{document}\n'
// Recorded from latexindent 4.0.2 with the editor's 4-space indent (item bodies align under the item text).
const texFormatted=tex.replace('\\item Outer one\n    \\begin{enumerate}\n    \\item Nested two\n    \\end{enumerate}','    \\item Outer one\n          \\begin{enumerate}\n              \\item Nested two\n          \\end{enumerate}')
// Formatting only the enumerate lines indents its item and keeps the block's 4-space base.
const texSelectionFormatted=tex.replace('    \\item Nested two','        \\item Nested two')
const lineOf=text=>tex.split('\n').findIndex(line=>line.includes(text))+1
const fixture=path.join(root,'upstream/services/web/cypress/fixtures/build/output.pdf') // 3 pages
let pageWidthPt
// A zip of `files` in `dir`: Windows' bsdtar writes zips (a GNU tar earlier on PATH would not); Linux: Python's.
function zip(dir,files){
  const [command,...args]=process.platform==='win32'?[path.join(process.env.SystemRoot,'System32/tar.exe'),'-a','-cf']:['python3','-m','zipfile','-c']
  const zipped=spawnSync(command,[...args,'project.zip',...files],{cwd:dir,windowsHide:true,encoding:'utf8'})
  assert.equal(zipped.status,0,zipped.stderr)
  return fs.readFileSync(path.join(dir,'project.zip'))
}
// Returns the project zip; the page width comes from pdfinfo (MiKTeX's on Windows), not from our code.
function prepareProject(){
  const pdfinfo=spawnSync(process.platform==='win32'?path.join(root,'runtime/tex/texmfs/install/miktex/bin/x64/pdfinfo.exe'):'pdfinfo',[fixture],{windowsHide:true,encoding:'utf8'})
  assert.equal(pdfinfo.status,0,pdfinfo.stderr)
  assert.match(pdfinfo.stdout,/^Pages:\s+3$/m)
  pageWidthPt=Number(pdfinfo.stdout.match(/^Page size:\s+([\d.]+) x/m)[1])
  const dir=fs.mkdtempSync(path.join(output,'editor-ui-'))
  fs.writeFileSync(path.join(dir,'main.tex'),tex);fs.copyFileSync(fixture,path.join(dir,'pages.pdf'))
  return dir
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
const key=(keyCode,modifiers=[])=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers})}
// Enter as typed: its char event is what submits a form
const enter=()=>{for(const type of ['keyDown','char','keyUp'])win.webContents.sendInputEvent({type,keyCode:type==='char'?'\r':'Enter'})}
// git outside the app (the check's own repositories)
const git=(cwd,...args)=>{const r=spawnSync('git',['-c','user.name=UI check','-c','user.email=ui@example.org','-c','init.defaultBranch=main',...args],{cwd,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim()}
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
const editorText=`[...document.querySelectorAll('.cm-content .cm-line')].map(l=>l.textContent).join('\\n')`
// Clicks (real mouse) the first element matching `selector` whose text includes `text`; returns its text.
async function clickText(selector,text,ms=5000){
  const el=`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.includes(${JSON.stringify(text)}))`
  await until(`"${text}" in ${selector}`,`!!(${el})`,ms)
  await js(`(${el}).scrollIntoView({block:'nearest'})`)
  const where=`(()=>{const e=${el};if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,text:e.textContent}})()`
  let hit=await until(`"${text}" in ${selector}`,where,ms)
  // Menus can move after they appear (the editor's is placed a frame later): click once it is still.
  for(let previous;previous?.x!==hit.x||previous?.y!==hit.y;){previous=hit;await sleep(150);hit=await until(`"${text}" in ${selector}`,where,ms)}
  mouse(hit.x,hit.y)
  return hit.text
}
const pass=message=>console.log('PASS '+message)
// Uploads `files` of `dir` as a new project (from the project list or the editor); returns its id.
async function upload(name,dir,files){
  const created=await js(`(async()=>{
    const bytes=Uint8Array.from(atob(${JSON.stringify(zip(dir,files).toString('base64'))}),c=>c.charCodeAt(0))
    const form=new FormData();form.set('name',${JSON.stringify(name+'.zip')});form.set('qqfile',new Blob([bytes],{type:'application/zip'}),${JSON.stringify(name+'.zip')})
    return (await fetch('/project/new/upload',{method:'POST',headers:{'x-csrf-token':document.querySelector('meta[name="ol-csrfToken"]').content},body:form})).json()
  })()`)
  assert.equal(created.success,true,JSON.stringify(created))
  return created.project_id
}
// Clicks (real mouse) the element the expression `el` gives.
async function clickAt(el,what){
  await until(what,`!!(${el})`,5000)
  await js(`(${el}).scrollIntoView({block:'nearest'})`)
  const r=await js(`(()=>{const r=(${el}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  mouse(r.x,r.y)
}
// Saves verification/ui-<name>.png: the element matching `selector` (the whole window without one),
// once its fade-in is over. For looking at the dialogs and menus, in light and dark themes.
async function shot(name,selector){
  await sleep(400)
  const rect=selector&&await js(`(()=>{const b=document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();return b&&{x:Math.max(0,Math.floor(b.left)-8),y:Math.max(0,Math.floor(b.top)-8),width:Math.ceil(b.width)+16,height:Math.ceil(b.height)+16}})()`)
  fs.writeFileSync(path.join(output,`ui-${name}.png`),(await win.webContents.capturePage(rect||undefined)).toPNG())
}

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
  const isDisabled=`(b=>b.disabled||b.getAttribute('aria-disabled')==='true'||b.classList.contains('disabled'))`
  const copyWhenEmpty=await until('disabled Copy item',`(()=>{const b=[...document.querySelectorAll('.context-menu button')].find(b=>b.textContent.includes('Copy'));return b?{disabled:${isDisabled}(b),text:b.textContent}:null})()`,5000)
  assert.equal(copyWhenEmpty.disabled,true,'Copy is disabled when no PDF text is selected')
  assert.match(copyWhenEmpty.text,/Ctrl|⌘/,`Copy shows its shortcut: ${copyWhenEmpty.text}`)
  const item=await until('menu item',`(()=>{const b=[...document.querySelectorAll('.context-menu button')].find(b=>b.textContent.includes('Go to code location'));if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`,5000)
  mouse(item.x,item.y)
  await until(`editor cursor on the "${word}" line`,cursorOn(word),15000)
  assert.equal(await menuOpen(),false,'the menu closes after choosing the item')
  const jumped=await js(cursorLine)
  assert.equal(jumped.number,lineOf(word));assert.equal(jumped.selected,word,'the word under the pointer is selected, as a double-click does')
  pass(`right-click > Go to code location jumped to line ${jumped.number} and selected "${jumped.selected}"`)

  // With text selected in the editor (not the PDF), PDF right-click Copy stays disabled.
  point=await textPoint(pdfText,word)
  mouse(point.x,point.y,{button:'right'})
  const copyWithEditorSelection=await until('Copy with editor selection',`(()=>{const b=[...document.querySelectorAll('.context-menu button')].find(b=>b.textContent.includes('Copy'));return b?{disabled:${isDisabled}(b)}:null})()`,5000)
  assert.equal(copyWithEditorSelection.disabled,true,'Copy ignores a selection outside the PDF')
  key('Escape');await sleep(300)

  // Drag-select text in the PDF, right-click it, and choose Copy.
  const spanBox=await js(`(()=>{const n=[...document.querySelectorAll(${JSON.stringify(pdfText)})].flatMap(el=>[...el.childNodes]).find(n=>n.nodeType===3&&n.data.includes(${JSON.stringify(word)}));const i=n.data.indexOf(${JSON.stringify(word)}),r=document.createRange();r.setStart(n,i);r.setEnd(n,i+${word.length});const b=r.getBoundingClientRect();return {x1:b.left-1,x2:b.right+1,y:b.top+b.height/2}})()`)
  win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(spanBox.x1),y:Math.round(spanBox.y)})
  win.webContents.sendInputEvent({type:'mouseDown',x:Math.round(spanBox.x1),y:Math.round(spanBox.y),button:'left',clickCount:1})
  win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(spanBox.x2),y:Math.round(spanBox.y),modifiers:['leftButtonDown']})
  win.webContents.sendInputEvent({type:'mouseUp',x:Math.round(spanBox.x2),y:Math.round(spanBox.y),button:'left',clickCount:1})
  const selectedInPdf=await until('PDF text selection',`window.getSelection()?.toString().includes(${JSON.stringify(word)})&&window.getSelection().toString()`,5000)
  clipboard.writeText('before-pdf-copy')
  mouse((spanBox.x1+spanBox.x2)/2,spanBox.y,{button:'right'})
  const copyBtn=await until('enabled Copy item',`(()=>{const b=[...document.querySelectorAll('.context-menu button')].find(b=>b.textContent.includes('Copy'));if(!b||${isDisabled}(b))return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`,5000)
  await shot('pdf-context-menu','.context-menu .dropdown-menu')
  mouse(copyBtn.x,copyBtn.y)
  await until('menu closed after Copy',`!document.querySelector('.context-menu')`,5000)
  const copiedAt=Date.now()
  let copied=await clipboard.readText()
  while(copied!==selectedInPdf&&Date.now()-copiedAt<5000){await sleep(100);copied=await clipboard.readText()}
  assert.equal(copied,selectedInPdf,'right-click > Copy puts the selected PDF text on the clipboard')
  pass(`right-click > Copy copied "${selectedInPdf}" from the PDF`)

  // The double-click path shares the dispatch helper; it must still work.
  point=await textPoint(pdfText,'First')
  mouse(point.x,point.y,{clickCount:1});mouse(point.x,point.y,{clickCount:2})
  await until('editor cursor on the "First" line',cursorOn('First page text'),15000)
  assert.equal((await js(cursorLine)).number,lineOf('First page text'))
  pass(`double-click still jumps to code (line ${lineOf('First page text')})`)
}

async function checkLatexindent(){
  const editorWords='.cm-content .cm-line, .cm-content .cm-line *',menuItems='.editor-context-menu-container button'
  const expectText=async(what,want)=>{
    try{await until(what,`${editorText}===${JSON.stringify(want)}`,15000)}
    catch(error){throw new Error(`${error.message}; editor text: ${JSON.stringify(await js(editorText))}`)}
  }
  await expectText('the uploaded main.tex in the editor',tex)
  // Toasts hide themselves; remember every one shown, for the failure diagnostics.
  await js(`window.seenToasts=[];new MutationObserver(()=>document.querySelectorAll('.global-toasts .toast').forEach(t=>seenToasts.includes(t.textContent)||seenToasts.push(t.textContent))).observe(document.body,{subtree:true,childList:true})`)

  let point=await textPoint(editorWords,'Outer')
  mouse(point.x,point.y,{button:'right'})
  const label=await clickText(menuItems,'Format document (latexindent)')
  assert.match(label,/Alt/,`the menu item shows its shortcut: ${label}`)
  await expectText('the file formatted from the right-click menu',texFormatted)
  pass(`right-click > "${label}" formatted the file`)
  key('z',['control'])
  await expectText('one Ctrl+Z to restore the file',tex)
  pass('one Ctrl+Z undoes the whole format')

  await clickText('.ide-redesign-toolbar-menu-bar button','Format')
  await clickText('.dropdown-menu.show .dropdown-item','Format document (latexindent)')
  await expectText('the file formatted from the Format menu',texFormatted)
  key('z',['control']);await expectText('undo after the Format menu',tex)
  pass('Format menu > Format document (latexindent) formats the file')

  // Select the enumerate block's three lines with the keyboard, from its \item line.
  point=await textPoint(editorWords,'Nested')
  mouse(point.x,point.y)
  key('Up');key('Home');key('Down',['shift']);key('Down',['shift']);key('End',['shift'])
  await sleep(300)
  mouse(point.x,point.y,{button:'right'}) // inside the selection, so it stays selected
  await until('"Format selection" in the menu',`[...document.querySelectorAll(${JSON.stringify(menuItems)})].some(b=>b.textContent.includes('Format selection (latexindent)'))`,5000)
  key('Escape');await sleep(300)
  key('F',['shift','alt'])
  await expectText('only the selected lines formatted by Shift+Alt+F',texSelectionFormatted)
  pass('Shift+Alt+F formats only the selected lines and keeps their base indentation')
  key('z',['control']);await expectText('undo after the selection format',tex)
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

// Clear cached files empties the compile folder (a marker file goes) and compiles again.
async function checkClearCache(projectId){
  const compiles=path.join(root,'.dev-profile/data/compiles')
  const dir=path.join(compiles,fs.readdirSync(compiles).find(name=>name.startsWith(projectId+'-')))
  const marker=path.join(dir,'clear-cache-marker'),since=Date.now();fs.writeFileSync(marker,'')
  await js(`document.querySelector('[aria-label="View logs"]').click()`)
  await clickText('.logs-pane-actions button','Clear cached files')
  const fresh=()=>!fs.existsSync(marker)&&fs.statSync(path.join(dir,'output.pdf'),{throwIfNoEntry:false})?.mtimeMs>since
  for(const start=Date.now();!fresh();await sleep(250))if(Date.now()-start>60000)throw new Error('Clear cached files: the marker stayed or no new output.pdf')
  await until('the PDF back',`!!document.querySelector('.pdfjs-viewer-inner .textLayer')`,30000)
  pass('Clear cached files empties the compile folder and compiles again')
}
const openTool=async item=>{
  await until('the previous dialog to close',`!document.querySelector('.modal.show')`,10000)
  await clickText('.ide-redesign-toolbar-menu-bar button','Tools')
  await clickText('.dropdown-menu.show .dropdown-item',item)
}
const editorStarts=start=>until(`the editor to start with ${start}`,`${editorText}.startsWith(${JSON.stringify(start)})`,15000)
const noPopup=async()=>{await sleep(1000);assert(!(await js(`document.body.innerText.includes('Document updated externally')`)),'no "updated externally" popup')}
// React keeps a select's value in state: set it the way a user's choice does
const choose=async(select,value)=>{
  await until('journal dropdown rendered',`!!document.querySelector(${JSON.stringify(select)})`,10000)
  return js(`(()=>{const s=document.querySelector(${JSON.stringify(select)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,${JSON.stringify(value)});s.dispatchEvent(new Event('change',{bubbles:true}))})()`)
}

// the file tree marks the main document, the one Recompile uses
const rootDocName=`document.querySelector('.file-tree .file-tree-root-doc .item-name')?.textContent`
const rootDocIs=name=>until(`${name} marked as the main document`,`${rootDocName}===${JSON.stringify(name)}&&!!document.querySelector('.file-tree .file-tree-root-doc .file-tree-root-doc-icon')`,15000)

async function checkTools(){
  const title=await js('document.title')
  // earlier runs leave projects of the same name, so uploads get a " (n)" suffix
  assert.match(title,/^Editor UI check(?: \(\d+\))? - Local Overleaf Desktop$/);assert.equal(win.getTitle(),title)
  pass(`window title: "${title}"`)
  const menus=await js(`[...document.querySelectorAll('.ide-redesign-toolbar-menu-bar button')].map(b=>b.textContent.trim())`)
  assert.deepEqual(menus.slice(menus.indexOf('Format'),menus.indexOf('Format')+3),['Format','Tools','Help'],JSON.stringify(menus))
  pass('the Tools menu sits between Format and Help')
  await rootDocIs('main.tex')
  assert.equal(await js(`getComputedStyle(document.querySelector('.file-tree .file-tree-root-doc .item-name')).fontWeight`),'600')
  pass('the file tree marks main.tex as the main document: semi-bold, with a home icon')

  await openTool('Change template')
  await until('the template dialog',`document.querySelector('#journal-template-modal')?.innerText.includes('main.tex · Preprint (arXiv, ESSOAr)')`,15000)
  await choose('#journal-template-journal','Geophysical Research Letters')
  await until('where the switch writes',`document.querySelector('#journal-template-modal').innerText.includes('Writes main_agu.tex next to main.tex and makes it the main document')`,5000)
  await clickText('#journal-template-modal button','Switch template')
  await until('"Template changed"',`document.querySelector('#journal-template-modal')?.innerText.includes('Template changed')`,30000)
  // this main.tex has no \section, so its text would sit under the inserted summary heading
  assert(await js(`document.querySelector('#journal-template-modal').innerText.includes('no section heading')`),'the heading warning is shown')
  assert(await js(`document.querySelector('#journal-template-modal').innerText.includes('main_agu.tex is now the main document. To go back, right-click main.tex')`),'the dialog says how to go back')
  // the new file opens in the editor and becomes the main document
  await editorStarts('\\documentclass[draft]{agujournal2019}')
  await rootDocIs('main_agu.tex')
  await noPopup()
  await until('agujournal2019.cls in the file tree',`[...document.querySelectorAll('.file-tree *')].some(e=>e.textContent==='agujournal2019.cls')`,15000)
  pass('Tools > Change template > AGU journal (GRL) writes main_agu.tex, opens it and makes it the main document, with no popup')
  await clickText('#journal-template-modal button','Close');await sleep(500)

  await openTool('Publication units (AGU)')
  const units=await until('the PU estimate',`(()=>{const m=document.querySelector('#publication-units-modal');const total=[...(m?.querySelectorAll('tr')??[])].find(r=>r.innerText.startsWith('Total'));return total&&{total:total.innerText,target:m.querySelector('#publication-units-target').value,text:m.innerText}})()`,30000)
  assert.equal(units.target,'grl');assert.match(units.total,/\d+\.\d\d PU/);assert.match(units.text,/Within the 12 PU limit/)
  pass(`Tools > Publication units (AGU): ${units.total.replace(/\s+/g,' ')} for the GRL target of main_agu.tex, within its 12 PU limit`)
  await clickText('#publication-units-modal button','Close');await sleep(500)

  // main.tex, untouched, open in the editor: Recompile still compiles the main document
  let point=await textPoint('.file-tree *','main.tex');mouse(point.x,point.y)
  await until('the original main.tex in the editor',`${editorText}===${JSON.stringify(tex)}`,15000)
  await clickText('button','Recompile')
  await until('the AGU PDF (agujournal2019 prints "Key Points")',`[...document.querySelectorAll('.pdfjs-viewer-inner .textLayer')].some(l=>l.textContent.includes('Key Points'))`,120000)
  pass('with main.tex open, Recompile compiles the main document, main_agu.tex; main.tex is unchanged')

  // main_agu.tex has no \bibliography, so the last compile made no .bbl to write in
  await openTool('Export with inline bibliography')
  await until('the export message',`document.querySelector('.modal.show')?.innerText.includes('Compile the document first')`,15000)
  await clickText('.modal.show button','OK')
  pass('Tools > Export with inline bibliography asks for a compile with a bibliography first')

  // right-click > Set as main document moves the mark back
  point=await textPoint('.file-tree *','main.tex');mouse(point.x,point.y,{button:'right'})
  await clickText('.dropdown-menu.show .dropdown-item','Set as main document')
  await rootDocIs('main.tex')
  pass('right-click main.tex > Set as main document moves the main-document mark')

  // a switch now updates the main_agu.tex it wrote, after a History label
  await openTool('Change template')
  await until('the template dialog',`document.querySelector('#journal-template-modal')?.innerText.includes('main.tex · Preprint (arXiv, ESSOAr)')`,15000)
  await choose('#journal-template-journal','Geophysical Research Letters')
  await until('the update notice',`document.querySelector('#journal-template-modal').innerText.includes('Updates main_agu.tex, written by an earlier switch')`,5000)
  pass('with main_agu.tex already there, the dialog says the switch updates it, revertibly')
  await clickText('#journal-template-modal button','Close')

  for(const journal of ['gmd','acp']){
    await openTool('Change template')
    await until('Copernicus style option',`!!document.querySelector('#journal-template-copernicus')`,15000)
    await clickText('#journal-template-modal label','EGU / Copernicus')
    await choose('#journal-template-copernicus-journal',journal)
    assert(await js(`document.querySelector('#journal-template-modal').innerText.includes(${JSON.stringify(journal==='gmd'?'For GMD, check the model name':'For ACP, keep the abstract to 250 words')})`),'journal guidance is translated')
    assert(await js(`document.querySelector('#journal-template-modal').innerText.includes('Journal submission instructions')`),'guidance link has translated text')
    assert(!(await js(`!!document.querySelector('#journal-template-journal')`)),'AGU dropdown is hidden for Copernicus')
    await clickText('#journal-template-modal button','Switch template')
    await until('Copernicus conversion completed',`document.querySelector('#journal-template-modal')?.innerText.includes('Template changed')`,30000)
    await rootDocIs(`main_${journal}.tex`)
    await editorStarts(`\\documentclass[${journal},manuscript]{copernicus}`)
    await noPopup()
    await clickText('#journal-template-modal button','Close')
    await clickText('button','Recompile')
    await until('Copernicus PDF',`[...document.querySelectorAll('.pdfjs-viewer-inner .textLayer')].some(l=>l.textContent.includes('Competing interests'))`,120000)
    await openTool('Change template')
    await until('current Copernicus journal is selected',`document.querySelector('#journal-template-copernicus-journal')?.value===${JSON.stringify(journal)}`,15000)
    assert(await js(`document.querySelector('#journal-template-copernicus').checked`))
    assert(await js(`document.querySelector('[data-testid="template-current-warnings"]')?.innerText.includes('custom commands')`),'manual-review warnings survive reopening')
    assert(await js(`document.querySelector('#journal-template-modal').innerText.includes('No automatic changes needed')`),'no-op does not claim compliance')
    assert(!(await js(`document.querySelector('#journal-template-modal').innerText.includes('To match AGU')`)))
    await shot(`copernicus-${journal}`)
    await clickText('#journal-template-modal button','Close')
    pass(`EGU / Copernicus > ${journal.toUpperCase()}: switch, file tree, main document, compile and reopening`)
  }
  await openTool('Change template')
  await clickText('#journal-template-modal label','Preprint (arXiv, ESSOAr)')
  await clickText('#journal-template-modal button','Switch template')
  await rootDocIs('main_arxiv.tex')
  await clickText('#journal-template-modal button','Close')
  await openTool('Change template')
  await clickText('#journal-template-modal label','EGU / Copernicus')
  await clickText('#journal-template-modal button','Switch template')
  await rootDocIs('main_gmd.tex')
  await until('Copernicus history label',`[...document.querySelectorAll('#journal-template-modal button')].some(b=>b.textContent.trim()==='Revert')`,15000)
  await clickText('#journal-template-modal button','Revert')
  await clickText('#journal-template-modal button','Revert')
  await until('template revert completed',`document.querySelector('#journal-template-modal')?.innerText.includes('Reverted')`,15000)
  await clickText('#journal-template-modal button','Close')
  pass('Copernicus switch back, overwrite history and UI revert')
}

// Sets an <input type=file>'s files as the user's picker would (a folder for webkitdirectory).
async function setFiles(selector,files){
  const devtools=win.webContents.debugger
  if(!devtools.isAttached())devtools.attach('1.3')
  const {root:document}=await devtools.sendCommand('DOM.getDocument',{depth:-1})
  const {nodeId}=await devtools.sendCommand('DOM.querySelector',{nodeId:document.nodeId,selector})
  assert(nodeId,selector)
  await devtools.sendCommand('DOM.setFileInputFiles',{nodeId,files})
}
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

// The system's folder chooser (desktop.cjs's choose-folder), answering the folder a step sets.
let chosen=null
ipcMain.handle('choose-folder',()=>chosen)
// New project > Existing folder, the chooser answering `folder`.
async function openFolderDialog(folder){
  chosen=folder
  await clickText('button','New project')
  await clickText('.dropdown-item','Existing folder')
}
// The project the page moved to (a dialog opened it).
async function openedProject(){
  for(const deadline=Date.now()+120000;Date.now()<deadline;await sleep(250)){try{const id=await js(`location.pathname.match(/^\\/project\\/([0-9a-f]{24})$/)?.[1]`);if(id)return id}catch{}} // navigating
  throw new Error('no project opened; the dialog shows: '+await js(`document.querySelector('.modal')?.textContent`))
}

// New project → Existing folder: the folder becomes a project of its LaTeX files (not .git, build files).
let folderProject // its folder and id, for checkOpenFolderButton
async function checkOpenFolder(){
  // named once: a project named like a folder is the one Open folder preselects for it
  const folder=path.join(fs.mkdtempSync(path.join(output,'open-folder-')),`Open folder check ${Date.now()}`)
  const files={'main.tex':'\\documentclass{article}\n\\begin{document}\n\\input{sec/a}\n\\end{document}\n','sec/a.tex':'From a folder.\n','main.aux':'\\relax\n','.git/config':'[core]\n'}
  for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(folder,name)),{recursive:true});fs.writeFileSync(path.join(folder,name),text)}
  await openFolderDialog(folder)
  const project=await openedProject() // the dialog opens the folder, then the page moves to the new project
  const paths=await js(`fetch('/project/${project}/entities').then(r=>r.json()).then(b=>b.entities.map(e=>e.path).sort())`)
  assert.deepEqual(paths,['/main.tex','/sec/a.tex'])
  folderProject={folder,id:project}
  pass('New project → Existing folder: the folder became a project, without .git and build files')
}

// File tree order (in the folder project): Auto, the default, puts the main document first, then sec/
// which holds the file it \inputs; Name puts folders first. Chosen from the sort menu with the mouse.
async function checkFileTreeSort(){
  await js(`localStorage.removeItem('file-tree.sort')`);await win.loadURL(await js('location.href'))
  const top=`[...document.querySelectorAll('[data-testid=file-tree-list-root] > .file-tree-folder-list-inner > li[role=treeitem]')].map(li=>li.getAttribute('aria-label')).join(',')`
  await until('the Auto order',`${top}==='main.tex,sec'`,30000)
  pass('the file tree starts in Auto order: main.tex, then sec/ (it holds the file main.tex includes)')
  await shot('sort-button','.file-tree-toolbar')
  const toggle=await js(`(b=>({x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}))(document.querySelector('#file-tree-sort-toggle').getBoundingClientRect())`)
  win.webContents.sendInputEvent({type:'mouseMove',...toggle});await shot('sort-button-hover','.file-tree-toolbar')
  await clickText('#file-tree-sort-toggle','')
  // the file tree panel clips what sticks out of it
  await until('the sort menu, within the file tree panel',`(m=>{if(!m)return false;const r=m.getBoundingClientRect(),p=m.closest('.file-tree-panel').getBoundingClientRect();return r.left>=p.left&&r.right<=p.right})(document.querySelector('.dropdown-menu.show'))`,5000)
  await shot('sort-menu','.dropdown-menu.show')
  await clickText('.dropdown-menu.show .dropdown-item','Name')
  await until('the Name order',`${top}==='sec,main.tex'`,5000)
  await clickText('#file-tree-sort-toggle','')
  await clickText('.dropdown-menu.show .dropdown-item','Auto')
  await until('the Auto order again',`${top}==='main.tex,sec'`,5000)
  pass('the sort menu fits the file tree panel and switches to Name (folders first) and back to Auto')
}

// The main document (in a subfolder, as a paper's can be), however the project is opened (New project >
// Existing folder, the project list, Open folder) and whenever the folder sync re-picks it: the editor
// shows it, and the file tree selects it with its folder expanded and in view. Another document, or one
// since deleted, open last does not stop it; the editor follows the main document from the previous one
// with the page open (that file moved into old/) and closed (deleted).
async function checkMainDocument(){
  const name=`Main document check ${Date.now()}`,dir=path.join(fs.mkdtempSync(path.join(output,'main-doc-')),name)
  const paper=title=>`\\documentclass{article}\n\\title{${title}}\n\\begin{document}\n\\maketitle\n${'Text. '.repeat(500)}\n\\end{document}\n`
  const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),text)}
  write('paper/main.tex',paper('Main'));write('notes.tex','Notes.\n')
  const shows=title=>until(`the editor and the file tree on the main document "${title}"`,`(()=>{
    const item=document.querySelector('.file-tree-root-doc'),li=item?.closest('li[role=treeitem]')
    if(li?.getAttribute('aria-selected')!=='true')return false
    const r=item.getBoundingClientRect(),p=item.closest('.file-tree-panel').getBoundingClientRect()
    return r.top>=p.top&&r.bottom<=p.bottom&&(${editorText}).includes(${JSON.stringify(`\\title{${title}}`)})})()`,30000)
  const fromList=async()=>{await win.loadURL(base+'/project');await clickText('a',name,30000);return openedProject()}
  await win.loadURL(base+'/project');await openFolderDialog(dir)
  const project=await openedProject();await shows('Main')
  pass('New project → Existing folder opens on the main document, paper/main.tex, revealed in the file tree')
  write('draft.tex',paper('Draft')) // a second document, synced while the page is open
  await until('draft.tex in the file tree',`!!document.querySelector('li[role=treeitem][aria-label="draft.tex"]')`,30000)
  await js(`localStorage.setItem('doc.open_id.${project}',JSON.stringify('0123456789abcdef01234567'))`) // a deleted document
  assert.equal(await fromList(),project);await shows('Main')
  pass('opening it from the project list shows the main document, not a deleted one that was open last')
  await clickText('.file-tree li[role=treeitem]','notes.tex');await until('notes.tex open',`(${editorText}).startsWith('Notes.')`,10000)
  await win.loadURL(base+'/project');chosen=dir;await clickText('button','Open folder')
  assert.equal(await openedProject(),project);await shows('Main')
  pass('Open folder on its folder shows the main document, not another one that was open last')
  fs.mkdirSync(path.join(dir,'old'));fs.renameSync(path.join(dir,'paper/main.tex'),path.join(dir,'old/main.tex'))
  await shows('Draft')
  pass('the main document moved into old/ with the page open: the editor and the file tree follow the new one')
  await win.loadURL(base+'/project');fs.rmSync(path.join(dir,'draft.tex'))
  assert.equal(await fromList(),project);await shows('Main')
  pass('the main document deleted while the project was closed: opening it shows the one picked instead')
  // deleted in the editor (no re-pick), with another document open last: the project opens with no main
  // document, so on that one, until a compile picks one (as the folder sync can, after the page opened)
  write('draft.tex',paper('Draft'))
  await until('draft.tex in the file tree',`!!document.querySelector('li[role=treeitem][aria-label="draft.tex"]')`,30000)
  const root=await js(`document.querySelector('.file-tree-root-doc').closest('[data-file-id]').dataset.fileId`)
  await clickText('.file-tree li[role=treeitem]','notes.tex');await until('notes.tex open',`(${editorText}).startsWith('Notes.')`,10000)
  await win.loadURL(base+'/project')
  assert.equal(await js(`fetch('/project/${project}/doc/${root}',{method:'DELETE',headers:{'x-csrf-token':document.querySelector('meta[name="ol-csrfToken"]').content}}).then(r=>r.status)`),204)
  assert.equal(await fromList(),project);await until('notes.tex open',`(${editorText}).startsWith('Notes.')`,30000)
  // the editor compiles nothing without a main document; a compile by the server's route picks one
  await js(`fetch('/project/${project}/compile',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':document.querySelector('meta[name="ol-csrfToken"]').content},body:'{}'})`)
  await shows('Draft')
  pass('a project opened with no main document moves to the one a compile then picks, from the document open last')
}

// Tools > Set up Git (in the folder project) with a remote that has a history of its own: Sync offers
// to merge both histories, the two main.tex clash, and Keep my version settles it (still merging both)
async function checkMergeHistories(){
  const dir=fs.mkdtempSync(path.join(output,'merge-histories-')),bare=path.join(dir,'own.git'),other=path.join(dir,'other')
  git(dir,'init','-q','--bare',bare);git(dir,'clone','-q',bare,other)
  fs.writeFileSync(path.join(other,'main.tex'),'Their own history.\n');git(other,'add','-A');git(other,'commit','-qm','Theirs');git(other,'push','-q','origin','HEAD:main')
  await clickText('.ide-redesign-toolbar-menu-bar button','Tools');await clickText('.dropdown-menu.show .dropdown-item','Set up Git')
  await until('Set up Git',`document.activeElement?.id==='git-setup-url'`,10000);await shot('git-setup','#git-settings-modal .modal-content')
  win.webContents.insertText(pathToFileURL(bare).href)
  await until('the URL typed',`document.querySelector('#git-setup-url').value.startsWith('file:')`,5000)
  await clickText('#git-settings-modal button[type=submit]','Set up Git')
  await until('the toolbar Sync button',`!document.querySelector('#git-settings-modal')&&!!document.querySelector('button[aria-label^="Sync with Git"]')`,30000)
  // the remote's commit is new to the project: once the check finds it, Sync with Git asks by itself
  // (a click on the toolbar button while the dialog opens would land on its backdrop and close it)
  await until('the check for new commits',`!!document.querySelector('#git-sync-modal')||/new commit/.test(document.querySelector('button[aria-label^="Sync with Git"]')?.getAttribute('aria-label'))`,60000)
  await sleep(500)
  if(!(await js(`!!document.querySelector('#git-sync-modal')`)))await clickText('button[aria-label^="Sync with Git"]','')
  await clickText('#git-sync-modal button[type=submit]:not([disabled])','Sync',30000)
  await clickText('#git-sync-modal button','Merge both histories',60000)
  await clickText('#git-sync-modal button','Keep my version',60000)
  await until('the sync result',`/pushed to origin\\/main/.test(document.querySelector('#git-sync-modal')?.textContent)`,60000)
  assert.match(git(bare,'show','main:main.tex'),/\\input\{sec\/a\}/);assert.equal(git(bare,'show','main:sec/a.tex'),'From a folder.')
  await clickText('#git-sync-modal button','Close')
  pass('Set up Git with a remote that has its own history: Merge both histories, then Keep my version settles the clash and pushes')
}

// Git, through the UI: New project > Git repository clones a repository (file://) and opens it; an
// edit shows in Tools > Sync with Git, whose Sync button has the focus (Enter syncs) and pushes it;
// Git settings tests the remote; new commits on the remote ask to sync; the toolbar has a Sync
// button; File has Show project folder and Back to your projects; New project > Existing folder on
// a Git folder offers Open linked.
async function checkGit(){
  // the check's own folders: a new one each run (the previous run's project is still linked to its
  // folder); older ones go once Windows lets go of them (the last window, a virus scan)
  try{fs.rmSync(path.join(output,'git-ui'),{recursive:true,force:true})}catch{}
  const dir=path.join(output,'git-ui',String(Date.now()));fs.mkdirSync(dir,{recursive:true})
  const main='\\documentclass{article}\n\\begin{document}\nA plain check line.\n\\end{document}\n'
  const source=path.join(dir,'source'),bare=path.join(dir,'paper.git')
  fs.mkdirSync(source);fs.writeFileSync(path.join(source,'main.tex'),main);git(source,'init','-q');git(source,'add','-A');git(source,'commit','-qm','Start')
  git(dir,'clone','-q','--bare',source,bare)

  await win.loadURL(base+'/project')
  await clickText('button','New project');await clickText('.dropdown-item','Git repository')
  await until('the clone dialog',`document.activeElement?.id==='git-clone-url'`,10000)
  await shot('git-clone','#git-clone-modal .modal-content')
  win.webContents.insertText(pathToFileURL(bare).href)
  await until('the URL typed',`document.querySelector('#git-clone-url').value.startsWith('file:')`,5000)
  enter()
  const cloned=await openedProject()
  pass('New project → Git repository clones the repository and opens it as a project')

  await until('the toolbar Sync button',`!!document.querySelector('button[aria-label="Sync with Git"]')`,30000)
  // words the spell checker knows: a marked word splits the line's text
  const line=await textPoint('.cm-content *','A plain check line');mouse(line.x,line.y);key('End')
  win.webContents.insertText(' Edited in the UI.')
  // the editor sends its edits a moment later: wait until the server has them
  await until('the edit on the server',`fetch('/project/${cloned}/git?summary=1').then(r=>r.json()).then(i=>i.changes.length===1)`,30000)
  await clickText('.ide-redesign-toolbar-menu-bar button','Tools')
  await until('the Tools menu',`!!document.querySelector('.dropdown-menu.show')`,5000);await shot('menu-tools','.dropdown-menu.show')
  await clickText('.dropdown-menu.show .dropdown-item','Sync with Git')
  await until('the summary',`document.querySelector('#git-sync-modal')?.textContent.includes('main.tex')&&document.activeElement?.matches('#git-sync-modal button[type=submit]')`,30000)
  await shot('git-sync','#git-sync-modal .modal-content')
  assert.equal(await js(`document.querySelector('#git-commit-message').value`),'Edit main.tex')
  enter()
  await until('the sync result',`/Committed 1 file · pushed to origin\\/main/.test(document.querySelector('#git-sync-modal')?.textContent)`,60000)
  assert.match(git(bare,'show','main:main.tex'),/A plain check line\. Edited in the UI\./)
  await shot('git-sync-done','#git-sync-modal .modal-content')
  await clickText('#git-sync-modal button','Close')
  pass('Tools → Sync with Git lists the edit with a commit message; Enter syncs and pushes it')
  // a move staged in the folder (git mv): git add refused its old path, which stopped Sync; and a
  // file staged, then deleted (no change: not listed, and unstaged, else the next merge stops)
  const work=await js(`fetch('/project/${cloned}/git?summary=1').then(r=>r.json()).then(i=>i.folder)`)
  fs.writeFileSync(path.join(work,'figure.tex'),'A figure.\n');git(work,'add','figure.tex');git(work,'commit','-qm','Add figure')
  fs.mkdirSync(path.join(work,'old'));git(work,'mv','figure.tex','old/figure.tex')
  fs.writeFileSync(path.join(work,'new.tex'),'x\n');git(work,'add','new.tex');fs.rmSync(path.join(work,'new.tex'))
  await clickText('.ide-redesign-toolbar-menu-bar button','Tools');await clickText('.dropdown-menu.show .dropdown-item','Sync with Git')
  await until('the move in the summary',`document.querySelector('#git-sync-modal')?.textContent.includes('old/figure.tex')&&document.activeElement?.matches('#git-sync-modal button[type=submit]')`,30000)
  assert.match(git(work,'status','--porcelain'),/^AD new\.tex$/m) // the case is there
  assert(!(await js(`document.querySelector('#git-sync-modal').textContent.includes('new.tex')`)),'new.tex, staged then deleted, is listed')
  enter()
  await until('the sync result',`/Committed 2 files · pushed to origin\\/main/.test(document.querySelector('#git-sync-modal')?.textContent)`,60000)
  assert.deepEqual(git(bare,'ls-tree','-r','--name-only','main').split('\n'),['main.tex','old/figure.tex'])
  assert.equal(git(work,'diff','--cached','--name-only'),'') // nothing left staged to stop a merge
  await clickText('#git-sync-modal button','Close')
  pass('Sync with Git commits a move staged in the folder (git mv) and unstages a file added, then deleted')
  await clickText('.ide-redesign-toolbar-menu-bar button','Tools');await clickText('.dropdown-menu.show .dropdown-item','Git settings')
  await clickText('#git-settings-modal button','Test connection',10000)
  await until('the connection test',`document.querySelector('#git-settings-modal').textContent.includes('Can read')`,30000)
  await shot('git-settings','#git-settings-modal .modal-content')
  await clickText('#git-settings-modal button','Edit')
  await until('the remote URL input',`document.querySelector('#git-settings-modal input')?.value.startsWith('file:')`,5000)
  await shot('git-settings-edit','#git-settings-modal .modal-content')
  key('Escape')
  pass('Tools → Git settings tests the remote; Edit shows its URL in an input')

  // a collaborator's commits: on opening, Sync with Git asks at once; after Not now edits go
  // through; a newer commit holds the next edit back and asks again; Sync then brings both
  const collaborator=path.join(dir,'collaborator');git(dir,'clone','-q',bare,collaborator)
  const push=(text,message)=>{fs.writeFileSync(path.join(collaborator,'notes.tex'),text);git(collaborator,'add','-A');git(collaborator,'commit','-qm',message);git(collaborator,'push','-q','origin','HEAD:main')}
  const asking=count=>`document.querySelector('#git-sync-modal')?.textContent.includes('${count} new commit')&&document.activeElement?.matches('#git-sync-modal button[type=submit]')`
  const edit=async text=>{const at=await textPoint('.cm-content *','A plain check line');mouse(at.x,at.y);key('End');win.webContents.insertText(text)}
  push('Notes.\n','Add notes')
  await win.loadURL(`${base}/project/${cloned}`)
  await until('Sync with Git asking on opening',asking(1),60000)
  await shot('git-incoming','#git-sync-modal .modal-content')
  await clickText('#git-sync-modal button','Not now')
  await until('the dialog closed',`!document.querySelector('#git-sync-modal')`,10000)
  await edit(' Kept.')
  await until('the edit on the server',`fetch('/project/${cloned}/git?summary=1').then(r=>r.json()).then(i=>i.changes.length===1)`,30000)
  push('Notes, more.\n','More notes')
  // closing Sync with Git checks again
  await clickText('.ide-redesign-toolbar-menu-bar button','Tools');await clickText('.dropdown-menu.show .dropdown-item','Sync with Git')
  await clickText('#git-sync-modal button','Not now',10000)
  await until('the toolbar showing the new commits',`document.querySelector('.ide-redesign-toolbar-actions button[aria-label="Sync with Git: 2 new commits"]')&&!document.querySelector('#git-sync-modal')`,60000)
  await shot('git-toolbar-dot','.ide-redesign-toolbar-actions')
  await edit('x')
  await until('Sync with Git asking before the edit',asking(2),10000)
  assert.equal(await js(`document.querySelector('.cm-content').textContent.includes('Kept.x')`),false,'the held-back edit is in the editor')
  enter()
  await until('the sync result',`/pulled 2 commits/.test(document.querySelector('#git-sync-modal')?.textContent)`,60000)
  const synced=git(bare,'show','main:main.tex')
  assert.match(synced,/Kept\./);assert.doesNotMatch(synced,/Kept\.x/);assert.equal(git(bare,'show','main:notes.tex'),'Notes, more.')
  await clickText('#git-sync-modal button','Close')
  await until('nothing new after Sync',`!!document.querySelector('.ide-redesign-toolbar-actions button[aria-label="Sync with Git"]')`,60000)
  pass('new commits on the remote: Sync with Git asks on opening and before the next edit (held back), Not now lets edits through, Sync brings them')

  await clickText('.ide-redesign-toolbar-menu-bar button','File')
  await until('Show project folder in File',`[...document.querySelectorAll('.dropdown-menu.show .dropdown-item')].some(e=>e.textContent.includes('Show project folder'))`,5000)
  await shot('menu-file','.dropdown-menu.show')
  await clickText('.dropdown-menu.show .dropdown-item','Back to your projects')
  const listed=`location.pathname==='/project'&&[...document.querySelectorAll('button')].some(b=>b.textContent.includes('New project'))`
  for(const deadline=Date.now()+30000;;await sleep(250)){
    try{if(await js(listed))break}catch{} // navigating
    if(Date.now()>deadline)throw new Error('File → Back to your projects did not open the project list')
  }
  pass('File → Back to your projects opens the project list')

  const folder=path.join(dir,'Linked thesis')
  fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'main.tex'),main);git(folder,'init','-q');git(folder,'add','-A');git(folder,'commit','-qm','Start')
  await openFolderDialog(folder)
  const linked=await openedProject()
  const info=await js(`fetch('/project/${linked}/git').then(r=>r.json())`)
  assert.equal(info.linked,true);assert.equal(path.resolve(info.folder),path.resolve(folder))
  pass('New project → Existing folder on a Git folder opens it with Git sync on, in that folder')
}

// Open folder (beside New project) on a project's folder opens that project. A folder no project
// uses asks, with the project named like it preselected; that project then takes the folder and
// follows its files. New project > Existing folder on a folder of two papers asks which one is
// the main document.
async function checkOpenFolderButton(){
  await win.loadURL(base+'/project')
  chosen=folderProject.folder
  await clickText('button','Open folder')
  assert.equal(await openedProject(),folderProject.id)
  await win.loadURL(base+'/project')
  const moved=path.join(fs.mkdtempSync(path.join(output,'open-folder-')),path.basename(folderProject.folder))
  fs.mkdirSync(moved);fs.writeFileSync(path.join(moved,'main.tex'),'\\documentclass{article}\n\\begin{document}\nMoved here.\n\\end{document}\n')
  chosen=moved
  await clickText('button','Open folder')
  await until('the project named like the folder, preselected',`document.querySelector('#open-folder-target')?.value===${JSON.stringify(folderProject.id)}`,30000)
  await shot('open-folder-choice','#upload-folder-modal .modal-content')
  await clickText('#upload-folder-modal button','Open folder')
  assert.equal(await openedProject(),folderProject.id)
  const info=await js(`fetch('/project/${folderProject.id}/git').then(r=>r.json())`)
  assert.equal(path.resolve(info.folder),path.resolve(moved))
  assert.deepEqual(await js(`fetch('/project/${folderProject.id}/entities').then(r=>r.json()).then(b=>b.entities.map(e=>e.path))`),['/main.tex'])
  pass('Open folder: a project\'s folder opens it; a folder no project uses asks, preselecting the project named like it, which takes the folder')

  await win.loadURL(base+'/project')
  const papers=path.join(fs.mkdtempSync(path.join(output,'open-folder-')),'Two papers')
  const paper=journal=>`\\documentclass{article}\n\\title{For ${journal}}\n\\begin{document}\n\\maketitle\n\\end{document}\n`
  fs.mkdirSync(papers);fs.writeFileSync(path.join(papers,'paper_gmd.tex'),paper('GMD'));fs.writeFileSync(path.join(papers,'paper_arxiv.tex'),paper('arXiv'))
  await openFolderDialog(papers)
  const main=`document.querySelector('#open-folder-main')`
  await until('the choice of the main document',`!!${main}`,30000)
  assert.equal(await js(`!!document.querySelector('#open-folder-target')`),false) // a new project: no project to pick
  const other=await js(`[...${main}.options].map(o=>o.value).find(v=>v!==${main}.value)`)
  await js(`(s=>{s.value=${JSON.stringify(other)};s.dispatchEvent(new Event('change',{bubbles:true}))})(${main})`)
  await shot('open-folder-main','#upload-folder-modal .modal-content')
  await clickText('#upload-folder-modal button','Open folder')
  await openedProject()
  await rootDocIs(other)
  pass('New project → Existing folder on a folder of two papers asks which is the main document; the project has the one picked')
}

// Insert figure → Upload from computer: "50% growth.png" is saved and inserted as "50_ growth.png",
// since a % would comment out the rest of \includegraphics.
async function checkFigureName(){
  const image=path.join(fs.mkdtempSync(path.join(output,'figure-')),'50% growth.png')
  fs.writeFileSync(image,Buffer.from(png,'base64'))
  // the journal checks leave another document open; the figure goes into main.tex
  const point=await textPoint('.file-tree *','main.tex');mouse(point.x,point.y)
  await until('main.tex in the editor',`${editorText}===${JSON.stringify(tex)}`,15000)
  await clickText('button[aria-label="Insert figure"][aria-haspopup="menu"]','')
  await clickText('#toolbar-figure-menu .list-group-item','Upload from computer')
  await until('the figure upload',`!!document.querySelector('.uppy-Dashboard-input')`,10000)
  await setFiles('.uppy-Dashboard-input',[image])
  await until('the safe name',`document.querySelector('#figure-modal-relocated-file-name')?.value==='50_ growth.png'`,10000)
  await clickText('.modal-footer button','Insert figure')
  await until('the inserted figure',`${editorText}.includes('{50_ growth.png}')`,30000)
  pass('an uploaded figure named "50% growth.png" is inserted as 50_ growth.png')
  // Last modified, from history's per-change times: main.tex (the figure was just inserted into it),
  // then the figure (uploaded a moment before), ..., pages.pdf (untouched since the import). First
  // wait until the server has the editor's last edit, which may still be on its way.
  await until('the server to have the edit',`(async()=>{
    const doc=window.overleaf.unstable.store.get('editor.open_doc_id')
    const {modified}=await (await fetch(location.pathname+'/file-tree-order')).json()
    return Object.entries(modified).every(([id,time])=>id===doc||time<modified[doc])
  })()`,30000)
  const top=`[...document.querySelectorAll('[data-testid=file-tree-list-root] > .file-tree-folder-list-inner > li[role=treeitem]')].map(li=>li.getAttribute('aria-label'))`
  await clickText('#file-tree-sort-toggle','')
  await clickText('.dropdown-menu.show .dropdown-item','Last modified')
  await until('the Last modified order',`(t=>t[0]==='main.tex'&&t[1]==='50_ growth.png'&&t.at(-1)==='pages.pdf')(${top})`,10000)
    .catch(async error=>{throw new Error(`${error.message}; the tree shows ${await js(`${top}.join(', ')`)}`)})
  await clickText('#file-tree-sort-toggle','')
  await clickText('.dropdown-menu.show .dropdown-item','Auto')
  pass('Last modified: main.tex (just edited), then the figure, ..., pages.pdf (untouched) last')
}

// An authblk preprint (invented names): Bob Ross alone is at the Nansen Center.
const authorsTex=String.raw`\documentclass{article}
\usepackage{authblk}
\title{Upwelling check}
\author[1]{Ada Lovelace\thanks{Corresponding author: \texttt{ada@example.org}}}
\author[1,2]{Bob Ross}
\affil[1]{University of Bergen}
\affil[2]{Nansen Center}
\date{}
\begin{document}
\maketitle
\begin{abstract}
Short.
\end{abstract}
\section{Introduction}
Text.
\begin{itemize}
\item One
\end{itemize}
\end{document}
`
const has=text=>`${editorText}.includes(${JSON.stringify(text)})`
// Typing waits for the caret: insertText can overtake the mouse and key events sent before it.
async function typeBeforeBrace(line,text){
  const at=await textPoint('.cm-content *',line);mouse(at.x,at.y);key('End');key('Left')
  await until(`the caret before the last brace of ${line}`,`(()=>{const s=getSelection(),n=s.focusNode,l=(n?.nodeType===3?n.parentElement:n)?.closest?.('.cm-line');if(!l?.textContent.includes(${JSON.stringify(line)}))return false;const r=document.createRange();r.setStart(l,0);r.setEnd(n,s.focusOffset);return r.toString().length===l.textContent.length-1})()`,5000)
  win.webContents.insertText(text)
}
async function typeInto(el,text,what){
  await clickAt(el,what)
  await until(`${what} focused`,`document.activeElement===(${el})`,5000)
  win.webContents.insertText(text)
  await until(`${what} typed`,`(${el}).value===${JSON.stringify(text)}`,5000)
}
async function checkAuthors(){
  const dir=fs.mkdtempSync(path.join(output,'authors-'))
  fs.writeFileSync(path.join(dir,'main.tex'),authorsTex)
  await win.loadURL(`${base}/project/${await upload('Authors UI check',dir,['main.tex'])}`)
  await until('the author block marked in the editor',`!!document.querySelector('.ol-cm-author-block')`,30000)
  await typeBeforeBrace('Upwelling check',' edited')
  await until('typing in the title',has('\\title{Upwelling check edited}'),5000)
  pass('the title is edited by hand')
  let at
  await typeBeforeBrace('Bob Ross','Z')
  await until('the authors dialog',`[...document.querySelectorAll('#authors-modal input')].some(i=>i.value==='Bob Ross')`,15000)
  assert(!(await js(has('RossZ'))),'the letter typed in the author block is dropped')
  pass('typing in the author block opens Authors and affiliations and changes nothing')
  await sleep(500) // the dialog's fade-in
  // a new affiliation with a new author there; Bob Ross goes, and with him the Nansen Center
  const rows=list=>`[...document.querySelectorAll('[data-testid="${list}"] > li')]`
  await clickText('#authors-modal button','Add affiliation')
  await typeInto(`${rows('affiliations-list')}.at(-1).querySelector('input')`,'Geophysical Institute','the new affiliation field')
  await clickText('#authors-modal button','Add author')
  await typeInto(`${rows('authors-list')}.at(-1).querySelector('input')`,'Carl Sagan','the new name field')
  await until('Save off while Carl Sagan has no affiliation',`document.querySelector('[data-testid="authors-problem"]')?.textContent==='Carl Sagan needs an affiliation.'`,5000)
  const box=`[...${rows('authors-list')}.at(-1).querySelectorAll('.form-check')].find(c=>c.textContent.includes('Geophysical Institute'))?.querySelector('input')`
  await clickAt(box,'the new affiliation box')
  await until('Carl Sagan at the Geophysical Institute',`${box}.checked`,5000)
  await clickAt(`${rows('authors-list')}.find(li=>li.querySelector('input').value==='Bob Ross').querySelector('button[aria-label="Remove"]')`,'Remove Bob Ross')
  await until('the Nansen Center marked unused',`${rows('affiliations-list')}.find(li=>li.querySelector('input').value==='Nansen Center')?.innerText.includes('Not used')`,5000)
  await shot('authors','#authors-modal .modal-content')
  await clickText('#authors-modal button','Save')
  const block=String.raw`\author[1]{Ada Lovelace\thanks{Corresponding author: \texttt{ada@example.org}}}
\author[2]{Carl Sagan}
\affil[1]{University of Bergen}
\affil[2]{Geophysical Institute}
\date{}`
  await until('the renumbered block in the editor',has(block),15000)
  await until('the new block marked',`[...document.querySelectorAll('.ol-cm-author-block')].some(e=>e.textContent.includes('Carl Sagan'))`,5000)
  pass('Save writes the block renumbered: the unused Nansen Center goes, the Geophysical Institute is 2')
  // Format (latexindent) on the whole file, with the block locked
  at=await textPoint('.cm-content *','Text.');mouse(at.x,at.y)
  await until('the caret in the body',cursorOn('Text.'),5000)
  key('F',['shift','alt'])
  await until('the list formatted',has('\\begin{itemize}\n    \\item One\n\\end{itemize}'),30000)
  assert(!(await js(`!!document.querySelector('#authors-modal')`))&&(await js(has(block))),'Format leaves the block and the dialog alone')
  pass('Format document works with the author block locked')

  // Format > Line numbers in PDF, then the right-click item: undefined without the item, else checked
  const formatItems='.dropdown-menu.show .dropdown-item',contextItems='.editor-context-menu-container button'
  const numbered=items=>`(b=>b&&b.querySelector('.material-symbols')?.textContent==='check')([...document.querySelectorAll(${JSON.stringify(items)})].find(b=>b.textContent.includes('Line numbers in PDF')))`
  await clickText('.ide-redesign-toolbar-menu-bar button','Format')
  await until('Format > Line numbers in PDF, unchecked',`${numbered(formatItems)}===false`,15000)
  await clickText(formatItems,'Line numbers in PDF')
  await until('\\linenumbers in the editor',has('\\usepackage{lineno}\n\\linenumbers\n\\begin{document}'),15000)
  at=await textPoint('.cm-content *','Text.');mouse(at.x,at.y,{button:'right'})
  await until('the right-click item, checked',`${numbered(contextItems)}===true`,5000)
  await clickText(contextItems,'Line numbers in PDF')
  await until('\\linenumbers removed',`!${has('\\linenumbers')}`,15000)
  pass('Format > Line numbers in PDF and the right-click item turn \\linenumbers on and off')

  // a new main document is guarded before any edit: main_agu.tex from a switch, then main.tex again
  const guarded=async(line,name)=>{
    await until(`the author block marked in ${name}`,`!!document.querySelector('.ol-cm-author-block')`,15000)
    const before=await js(editorText)
    await typeBeforeBrace(line,'Z')
    await until('the authors dialog',`[...document.querySelectorAll('#authors-modal input')].some(i=>i.value===${JSON.stringify(line)})`,15000)
    assert.equal(await js(editorText),before,`the letter typed in the block of ${name} is dropped`)
    await clickText('#authors-modal button','Close')
  }
  await openTool('Change template')
  await choose('#journal-template-journal','Geophysical Research Letters')
  await clickText('#journal-template-modal button','Switch template')
  await rootDocIs('main_agu.tex')
  await clickText('#journal-template-modal button','Close');await sleep(500)
  await editorStarts('\\documentclass[draft]{agujournal2019}')
  await guarded('Carl Sagan','main_agu.tex')
  at=await textPoint('.file-tree *','main.tex');mouse(at.x,at.y)
  await editorStarts('\\documentclass{article}')
  assert(!(await js(`!!document.querySelector('.ol-cm-author-block')`)),'main.tex, no longer the main document, is not guarded')
  at=await textPoint('.file-tree *','main.tex');mouse(at.x,at.y,{button:'right'})
  await clickText('.dropdown-menu.show .dropdown-item','Set as main document')
  await rootDocIs('main.tex')
  await guarded('Carl Sagan','main.tex')
  pass('a switch to AGU and Set as main document guard the new main document at once')
}

// Go to code location in PDF from a word of a paragraph written on one line marks that word, over its
// sentence's 3 typeset lines (SyncTeX alone marks the paragraph's lines).
async function checkSyncWord(){
  const dir=fs.mkdtempSync(path.join(output,'sync-word-'))
  const paragraph='Cold water rises along the coast when winds blow offshore and push the surface layer away. This upwelling brings nutrients from depth into the sunlit layer where plankton grow quickly. Fishermen have known for centuries that the richest grounds lie where the wind is steady. Satellites now measure the cold patches directly, and the MARKERWORD appears in the middle of the third sentence here. The final sentence of the paragraph closes the thought with a few more words to fill the line.'
  fs.writeFileSync(path.join(dir,'main.tex'),`\\documentclass{article}\n\\usepackage{lineno}\n\\linenumbers\n\\begin{document}\n${paragraph}\n\\end{document}\n`)
  await win.loadURL(`${base}/project/${await upload('Sync word UI',dir,['main.tex'])}`)
  await until('the compiled PDF',`[...document.querySelectorAll('.textLayer span')].some(s=>s.textContent.includes('MARKERWORD'))`,120000)
  const at=await textPoint('.cm-content *','MARKERWORD');mouse(at.x,at.y);await sleep(500)
  // the arrow between editor and PDF (right-click offers spellings for MARKERWORD instead)
  await clickAt(`document.querySelector('[aria-label="Go to code location in PDF"]')`,'the Go to code location in PDF arrow')
  await until('the word marked',`!!document.querySelector('.pdfjs-sync-word')`,15000)
  await sleep(700);await shot('sync-word','.pdf-viewer') // faded in
  const marked=await js(`(()=>{
    const span=[...document.querySelectorAll('.textLayer span')].find(s=>s.textContent.includes('MARKERWORD'))
    const node=span.firstChild,i=node.textContent.indexOf('MARKERWORD'),range=document.createRange()
    range.setStart(node,i);range.setEnd(node,i+10)
    const r=range.getBoundingClientRect(),w=document.querySelector('.pdfjs-sync-word').getBoundingClientRect()
    return {covered:(Math.min(r.right,w.right)-Math.max(r.left,w.left))/r.width,width:w.width/r.width,sameLine:Math.min(r.bottom,w.bottom)>Math.max(r.top,w.top),lines:document.querySelectorAll('.pdfjs-sync-highlight').length}
  })()`)
  assert(marked.covered>0.9&&marked.width<1.2&&marked.sameLine&&marked.lines===3,JSON.stringify(marked))
  pass('Go to code location in PDF marks the cursor word and its sentence\'s 3 lines')

  // Reverse direction (PDF -> Code): right-click the 2nd occurrence of "layer" on the one-line paragraph.
  const secondLayer=await js(`(()=>{
    const spans=[...document.querySelectorAll('.textLayer span')].filter(s=>s.textContent.includes('layer'))
    const span=spans[1],n=span.firstChild,i=n.data.indexOf('layer'),r=document.createRange()
    r.setStart(n,i+1);r.setEnd(n,i+2);const b=r.getBoundingClientRect()
    return {x:b.left+b.width/2,y:b.top+b.height/2}
  })()`)
  mouse(secondLayer.x,secondLayer.y,{button:'right'})
  const goToCode=await until('Go to code location menu item',`(()=>{const b=[...document.querySelectorAll('.context-menu button')].find(b=>b.textContent.includes('Go to code location'));if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`,5000)
  mouse(goToCode.x,goToCode.y)
  await until('editor highlights the clicked sentence',`!!document.querySelector('.ol-cm-sync-sentence')`,15000)
  await shot('sync-code','.cm-editor')
  const synced=await js(`(()=>{
    const sel=document.getSelection(),sent=[...document.querySelectorAll('.ol-cm-sync-sentence')].map(e=>e.textContent).join('')
    const word=[...document.querySelectorAll('.ol-cm-sync-word')].map(e=>e.textContent).join('')
    const line=[...document.querySelectorAll('.cm-content .cm-line')].find(l=>l.textContent.includes('MARKERWORD'))
    const r=sel?.rangeCount?sel.getRangeAt(0):null
    const prefix=line&&r?(()=>{const p=document.createRange();p.selectNodeContents(line);p.setEnd(r.startContainer,r.startOffset);return p.toString()})():''
    return {selected:sel?.toString(),word,sent,offset:prefix.length}
  })()`)
  assert.equal(synced.selected,'layer',JSON.stringify(synced))
  assert.equal(synced.word,'layer',JSON.stringify(synced))
  assert.equal(synced.offset,paragraph.lastIndexOf('layer'),JSON.stringify(synced))
  assert.equal(synced.sent,'This upwelling brings nutrients from depth into the sunlit layer where plankton grow quickly.',JSON.stringify(synced))
  await until('editor sync highlight fades away',`!document.querySelector('.ol-cm-sync-sentence')`,5000)
  pass('right-click > Go to code location lands on the 2nd "layer" and flashes its sentence')
}
async function checkInlineExport(){
  const dir=fs.mkdtempSync(path.join(output,'inline-export-'))
  const source=convertDocument(fs.readFileSync(path.join(root,'test/fixtures/copernicus/native-agu.tex'),'utf8'),{template:'agu',journal:'Geophysical Research Letters'}).text
  fs.writeFileSync(path.join(dir,'main.tex'),source)
  fs.copyFileSync(path.join(root,'test/fixtures/references.bib'),path.join(dir,'references.bib'))
  for(const name of ['agujournal2019.cls','trackchanges.sty'])fs.copyFileSync(path.join(root,'upstream/services/web/app/templates/journal-templates/agu',name),path.join(dir,name))
  const projectId=await upload('Inline export UI',dir,['main.tex','references.bib','agujournal2019.cls','trackchanges.sty'])
  await win.loadURL(`${base}/project/${projectId}`)
  const compiled=`!!document.querySelector('.pdfjs-viewer-inner .textLayer') && [...document.querySelectorAll('button')].some(b=>/^Recompile/.test(b.textContent.trim())&&!b.disabled)`
  await until('compiled AGU bibliography',compiled,120000)
  await openTool('Export with inline bibliography')
  await until('successful inline export',`document.querySelector('.modal.show')?.innerText.includes('Wrote main_submit.tex')`,15000)
  await clickText('.modal.show button','OK')
  await openTool('Change template')
  await clickText('#journal-template-modal label','EGU / Copernicus')
  await choose('#journal-template-copernicus-journal','gmd')
  await clickText('#journal-template-modal button','Switch template')
  await rootDocIs('main_gmd.tex')
  await clickText('#journal-template-modal button','Close')
  await openTool('Export with inline bibliography')
  await until('stale bibliography refused',`document.querySelector('.modal.show')?.innerText.includes('Compile the document first')`,15000)
  assert(!(await js(`fetch('/project/${projectId}/entities').then(r=>r.json()).then(b=>b.entities.some(e=>e.path.endsWith('main_gmd_submit.tex')))`)))
  await clickText('.modal.show button','OK')
  await clickText('button','Recompile')
  await until('compiled GMD bibliography',compiled+` && document.querySelector('.pdfjs-viewer-inner')?.textContent.includes('Abstract.')`,120000)
  await openTool('Export with inline bibliography')
  await until('fresh GMD export',`document.querySelector('.modal.show')?.innerText.includes('Wrote main_gmd_submit.tex')`,15000)
  await clickText('.modal.show button','OK')
  pass('inline export refuses a previous main document’s bibliography, then succeeds after recompiling')
}

app.whenReady().then(async()=>{
  let code=0
  try{
    // Looks like the app: its icon, and the native menu bar hidden (Alt shows it).
    win=new BrowserWindow({width:1600,height:1000,show:true,icon:path.join(root,'config/app.ico'),autoHideMenuBar:true,webPreferences:{backgroundThrottling:false,preload:path.join(root,'desktop-preload.cjs')}})
    win.webContents.on('console-message',event=>{if(event.level==='error')console.error('[page] '+event.message)})
    win.webContents.session.webRequest.onCompleted({urls:['*://*/project/*/latexindent']},details=>console.log(`… latexindent request: ${details.statusCode}`))
    win.webContents.session.webRequest.onErrorOccurred({urls:['*://*/project/*/latexindent']},details=>console.log(`… latexindent request failed: ${details.error}`))
    await win.loadURL(base+'/project');console.log('… opened the project list')
    // --only=<step>: that step alone
    const only=process.argv.find(arg=>arg.startsWith('--only='))?.slice(7)
    if(only==='context-menu'){
      const projectId=await upload('Editor UI check',prepareProject(),['main.tex','pages.pdf'])
      await win.loadURL(`${base}/project/${projectId}`)
      const compiled=await js(`new Promise(resolve=>{const t=Date.now();const poll=()=>{if(document.querySelector('.pdfjs-viewer-inner .textLayer'))resolve(true);else if(Date.now()-t>20000)resolve(false);else setTimeout(poll,250)};poll()})`)
      if(!compiled)await js(`[...document.querySelectorAll('button')].find(b=>/^Recompile/.test(b.textContent.trim()))?.click()`)
      await checkContextMenu()
      console.log('All context-menu UI checks passed');app.exit(0);return
    }
    if(only){
      await {authors:checkAuthors,git:checkGit,'inline-export':checkInlineExport,'main-doc':checkMainDocument,'sync-word':checkSyncWord}[only]()
      console.log(`All ${only} UI checks passed`);app.exit(0);return
    }
    const journalOnly=process.argv.includes('--journal-tools-only')
    if(!journalOnly){
      await checkOpenFolder()
      await checkFileTreeSort()
      await checkMergeHistories()
      await checkGit()
      await checkOpenFolderButton()
      await checkMainDocument()
    }
    const projectId=await upload('Editor UI check',prepareProject(),['main.tex','pages.pdf'])
    console.log('… created project '+projectId)
    await win.loadURL(`${base}/project/${projectId}`);console.log('… opened the editor')
    // Compile if the editor did not start one on its own.
    const compiled=await js(`new Promise(resolve=>{const t=Date.now();const poll=()=>{if(document.querySelector('.pdfjs-viewer-inner .textLayer'))resolve(true);else if(Date.now()-t>20000)resolve(false);else setTimeout(poll,250)};poll()})`)
    if(!compiled)await js(`[...document.querySelectorAll('button')].find(b=>/^Recompile/.test(b.textContent.trim()))?.click()`)
    if(!journalOnly){
      await checkContextMenu()
      await checkLatexindent()
      await checkFileView()
      await checkClearCache(projectId)
    }
    // back to main.tex, the file the template tools act on
    const mainTex=await textPoint('.file-tree *','main.tex');mouse(mainTex.x,mainTex.y)
    await checkTools()
    if(!journalOnly)await checkFigureName()
    await checkAuthors()
    await checkInlineExport()
    await checkSyncWord()
    console.log(`All editor UI checks passed (project ${projectId})`)
  }catch(error){
    code=1;console.error('FAIL '+(error.stack||error))
    try{
      console.error('page state: '+await js(`JSON.stringify({viewers:document.querySelectorAll('.pdfjs-viewer-inner').length,pages:document.querySelectorAll('.pdfjs-viewer-inner .page').length,textLayers:document.querySelectorAll('.textLayer').length,iframes:document.querySelectorAll('iframe').length,menus:document.querySelectorAll('.context-menu').length,editorMenu:[...document.querySelectorAll('.editor-context-menu-container button')].map(b=>b.textContent),toasts:window.seenToasts,cursor:${cursorLine},buttons:[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(Boolean).slice(0,40)})`))
      fs.writeFileSync(path.join(output,'editor-ui-failure.png'),(await win.webContents.capturePage()).toPNG())
    }catch(diagnosticError){console.error('(no diagnostics: '+diagnosticError.message+')')}
  }
  app.exit(code)
})
