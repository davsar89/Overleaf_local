// A project's folder against the running app (OVERLEAF_CHECK_URL): the folder is changed as
// another editor or an AI agent would, and an editor client types over the WebSocket as the
// browser does. Checks what the project holds; a save on disk reaching the open doc with no popup;
// typing reaching the file; both at once (merged, overlapping parts: the disk's); keystrokes during
// a save; renames keeping the doc; adds and deletes both ways; line endings kept; the compile's PDF
// and log next to the main document; an emptied folder refused; a deleted folder written again.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {request,post,pass,sleep,until,write,job,ok,paths,entity,docText,remove,rename,editor,mongo} from './check-client.mjs'

const work=fs.mkdtempSync(path.join(os.tmpdir(),'overleaf-folder-check-')),folder=path.join(work,'Paper')
const file=name=>fs.readFileSync(path.join(folder,name),'utf8')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64')
write(folder,{
  'main.tex':'\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\input{sec/intro}\n\\includegraphics{fig}\nLine A.\nLine B.\nLine C.\n\\end{document}\n',
  'sec/intro.tex':'Intro.\n','refs.bib':'@book{x}\n','notes.txt':'Notes.\r\nWindows line endings.\r\n','fig.png':png,'table.csv':'a,b\n1,2\n',
  'data.mat':Buffer.alloc(64,7),'main.aux':'\\relax\n','.cache/old.tex':'hidden\n',
})
try{
  // ---- open ----
  const {projectId:p}=await ok('/project/new/open-folder',{path:folder})
  assert.deepEqual(await paths(p),['fig.png','main.tex','notes.txt','refs.bib','sec/intro.tex','table.csv'])
  assert.equal((await entity(p,'main.tex')).id,(await entity(p,'main.tex')).rootDoc)
  assert.equal((await ok('/project/new/open-folder',{path:folder+path.sep})).projectId,p)
  assert.equal((await job('/project/new/open-folder',{path:path.join(folder,'sec')})).error.key,'folder_overlaps_project')
  assert.equal((await job('/project/new/open-folder',{path:path.join(work,'none')})).error.key,'folder_not_found')
  pass('a folder opens as a project of the files LaTeX uses (not data, build or hidden files); again: the same project; a folder inside it is refused')

  // ---- a save on disk and typing in the editor ----
  const app=await editor(p),main=(await entity(p,'main.tex')).id
  assert.equal(await app.join(main),file('main.tex'))
  let start=Date.now()
  fs.writeFileSync(path.join(folder,'main.tex'),file('main.tex').replace('Line A.','Line A, saved by another editor.'))
  const seen=await until(()=>app.events.find(e=>e.name==='otUpdateApplied'&&e.at>=start&&e.args[0].doc===main&&e.args[0].op),'the save in the editor',5000)
  assert.equal(seen.args[0].meta.source,'local-folder') // the editor shows no "changed externally" popup
  assert.equal(await docText(p,'main.tex'),file('main.tex'))
  const toEditor=seen.at-start
  start=Date.now()
  await app.type(main,[{p:0,i:'% typed in the app\n'}])
  await until(()=>file('main.tex').startsWith('% typed in the app\n'),'the typing in the file',8000)
  pass(`a save on disk reaches the open doc in ${toEditor} ms, with no popup; typing reaches the file in ${Date.now()-start} ms`)

  // ---- both at once ----
  let disk=file('main.tex')
  await app.type(main,[{p:0,i:'% app\n'}])
  fs.writeFileSync(path.join(folder,'main.tex'),disk.replace('Line C.','Line C, disk.'))
  let both=await until(async()=>{const text=await docText(p,'main.tex');return text.includes('Line C, disk.')&&text===file('main.tex')&&text},'the merge on both sides')
  assert(both.startsWith('% app\n'),both)
  disk=file('main.tex')
  const at=both.indexOf('Line B.')
  await app.type(main,[{p:at,d:'Line B.'},{p:at,i:'Line B, app.'}])
  fs.writeFileSync(path.join(folder,'main.tex'),disk.replace('Line B.','Line B, disk.'))
  both=await until(async()=>{const text=await docText(p,'main.tex');return text.includes('Line B, disk.')&&text===file('main.tex')&&text},'the clash settled on both sides')
  assert(!both.includes('Line B, app.'),both)
  pass('edits made at once in the app and on disk are merged on both sides; where they overlap, the disk\'s wins')

  // ---- keystrokes during a save ----
  // The other editor saves the file as it is then: a save of an older copy would undo, on line 1,
  // the keystrokes the app had written to it (it does when typing is slow), and the disk's wins.
  for(let i=0;i<40;i++){
    await app.type(main,[{p:0,i:'x'}])
    if(i===10)fs.writeFileSync(path.join(folder,'main.tex'),file('main.tex').replace('\\end{document}','Saved while typing.\n\\end{document}'))
    await sleep(25)
  }
  await until(async()=>{const text=await docText(p,'main.tex');return text.startsWith('x'.repeat(40)+'% app')&&text.includes('Saved while typing.')&&text===file('main.tex')},'the keystrokes and the save on both sides')
  pass('no keystroke typed during a save on disk is lost, nor the save')

  // ---- renames, adds, deletes ----
  const intro=(await entity(p,'sec/intro.tex')).id
  fs.renameSync(path.join(folder,'sec/intro.tex'),path.join(folder,'sec/introduction.tex'))
  await until(async()=>(await entity(p,'sec/introduction.tex'))?.id===intro,'the rename in the project')
  assert.equal(await entity(p,'sec/intro.tex'),undefined)
  await rename(p,'sec/introduction.tex','intro.tex')
  await until(()=>fs.existsSync(path.join(folder,'sec/intro.tex'))&&!fs.existsSync(path.join(folder,'sec/introduction.tex')),'the rename on disk')
  write(folder,{'sec/new.tex':'New section.\n','fig2.png':png});fs.rmSync(path.join(folder,'refs.bib'))
  await until(async()=>{const now=await paths(p);return now.includes('sec/new.tex')&&now.includes('fig2.png')&&!now.includes('refs.bib')},'the adds and delete in the project')
  const added=await (await post(`/project/${p}/doc`,{name:'appendix.tex',parent_folder_id:(await entity(p,'main.tex')).rootFolder})).json()
  await app.join(added._id);await app.type(added._id,[{p:0,i:'Appendix.\n'}])
  await remove(p,'fig.png')
  await until(()=>fs.existsSync(path.join(folder,'appendix.tex'))&&file('appendix.tex')==='Appendix.\n'&&!fs.existsSync(path.join(folder,'fig.png')),'the add and delete on disk')
  assert(fs.existsSync(path.join(folder,'data.mat'))&&fs.existsSync(path.join(folder,'main.aux')))
  pass('renames keep the doc (same id) both ways; files added or deleted on either side follow; data files stay on disk')

  // ---- line endings ----
  const notes=(await entity(p,'notes.txt')).id
  assert.equal(await app.join(notes),'Notes.\nWindows line endings.\n')
  await app.type(notes,[{p:0,i:'Typed.\n'}])
  await until(()=>file('notes.txt')==='Typed.\r\nNotes.\r\nWindows line endings.\r\n','the edit in notes.txt with its line endings',8000)
  pass('a file keeps its Windows line endings when the editor writes it')

  // ---- compile ----
  fs.writeFileSync(path.join(folder,'main.tex'),file('main.tex').replace('\\includegraphics{fig}','\\includegraphics{fig2}'))
  const compiled=await (await post(`/project/${p}/compile`,{})).json() // compiles the save just made
  assert.equal(compiled.status,'success',JSON.stringify(compiled))
  await until(()=>fs.existsSync(path.join(folder,'main.pdf'))&&fs.existsSync(path.join(folder,'main.log')),'main.pdf and main.log')
  assert.equal(fs.readFileSync(path.join(folder,'main.pdf')).subarray(0,5).toString(),'%PDF-')
  assert.match(file('main.log'),/fig2\.png/)
  await sleep(1500);const held=await paths(p);assert(!held.includes('main.pdf')&&!held.includes('main.log'),held.join())
  pass('a compile takes the file just saved, then writes main.pdf and main.log next to main.tex (not into the project)')

  // ---- an emptied folder, a deleted folder ----
  const all=await paths(p)
  fs.renameSync(folder,folder+'.away');fs.mkdirSync(folder)
  await app.type(main,[{p:0,i:'%'}]);await sleep(4000)
  assert.deepEqual(await paths(p),all);assert.deepEqual(fs.readdirSync(folder),[])
  fs.rmdirSync(folder);fs.renameSync(folder+'.away',folder)
  pass('an emptied folder (a drive swapped, a folder replaced) never empties the project')
  app.close();fs.rmSync(folder,{recursive:true})
  await (await request(`/project/${p}`)).body.cancel() // opening the project
  await until(()=>fs.existsSync(path.join(folder,'main.tex'))&&fs.existsSync(path.join(folder,'sec/new.tex')),'the folder written again')
  const again=await editor(p),text=await docText(p,'main.tex');assert.equal(file('main.tex'),text)
  fs.appendFileSync(path.join(folder,'main.tex'),'% after\n')
  await until(async()=>(await docText(p,'main.tex'))===text+'% after\n','a save in the folder written again')
  again.close()
  pass('a deleted folder is written again from the project when it opens, and watched again')
  console.log('All folder checks passed')
  fs.rmSync(work,{recursive:true,force:true}) // kept after a failure, to look at
}finally{await mongo.close()}
