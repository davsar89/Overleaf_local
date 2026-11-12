import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import {EventEmitter} from 'node:events'

// desktop.cjs with a fake Electron, and `server` as the launcher it forks
function load(electron, server){
  vm.runInNewContext(fs.readFileSync(new URL('../desktop.cjs',import.meta.url),'utf8'), {
    __dirname:process.cwd(), process:{env:{},argv:[]}, URL,
    require(name){
      if(name==='electron')return electron
      if(name==='node:child_process')return {fork:()=>server}
      if(name==='node:path')return path
      if(name==='node:fs')return {mkdirSync(){},appendFileSync(){}}
      if(name.endsWith('runtime.json'))return {node:'node.exe'}
      throw new Error(name)
    }
  })
}
const session = {defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}}

test('window close: No keeps editing; Yes waits for saved shutdown', async () => {
  const app = new EventEmitter(), server = new EventEmitter()
  let window, closingWindow, answer = 1, prompts = 0, shutdowns = 0, closed = false, failures=0
  const screens = []
  const event = () => ({prevented:false, preventDefault(){this.prevented=true}})
  app.setPath = () => {}; app.requestSingleInstanceLock = () => true
  app.whenReady = () => Promise.resolve()
  app.quit = () => {
    const before = event(); app.emit('before-quit', before)
    if (!before.prevented) {
      const close = event(); window.emit('close', close)
      if (!close.prevented) closed = true
    }
  }
  server.exitCode = null
  server.stdout = new EventEmitter(); server.stderr = new EventEmitter()
  server.send = message => {assert.equal(message,'shutdown'); shutdowns++}
  const electron = {app, BrowserWindow:class extends EventEmitter {
    constructor(options){super();this.webContents=new EventEmitter();if(options.parent){closingWindow=this;assert.equal(options.parent,window);assert.equal(options.modal,true);assert.equal(options.closable,false)}else window=this}
    setMenu(){}
    show(){}
    focus(){}
    destroy(){this.destroyed=true}
    loadURL(){}
    loadFile(file,options){screens.push({file,state:JSON.parse(options.hash)});return Promise.resolve()}
  }, Menu:{setApplicationMenu(){}}, session, shell:{}, ipcMain:{handle(){}}, dialog:{showMessageBoxSync(parent, options){
    assert.equal(parent,window)
    assert.deepEqual([...options.buttons],['Yes','No'])
    assert.equal(options.message,'Are you sure you want to quit?')
    assert.equal(options.defaultId,1); assert.equal(options.cancelId,1)
    prompts++; return answer
  }, async showMessageBox(parent,options){assert.equal(parent,window);assert.deepEqual([...options.buttons],['Retry','Keep open']);assert.equal(options.defaultId,1);failures++;return {response:1}}, showErrorBox(){assert.fail('Unexpected startup error')}}}
  load(electron, server)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(screens[0].state.step,1)
  const progress={type:'progress',step:4,title:'Starting the editor',detail:'Preparing services'}
  server.emit('message',progress)
  assert.deepEqual(screens[1].state,progress)
  assert.equal(screens[1].file,path.join(process.cwd(),'config/startup.html'))
  const no=event(); window.emit('close',no)
  assert(no.prevented); assert.equal(shutdowns,0); assert.equal(closed,false)
  answer=0
  const yes=event(); window.emit('close',yes)
  assert(yes.prevented); assert.equal(shutdowns,1); assert.equal(closed,false)
  assert.equal(screens[2].state.mode,'shutdown')
  const closing=event();closingWindow.emit('close',closing);assert(closing.prevented)
  const again=event(); window.emit('close',again)
  assert(again.prevented); assert.equal(prompts,2); assert.equal(shutdowns,1)
  server.emit('message',progress)
  assert.equal(screens.length,3,'Do not show startup progress while shutting down')
  server.emit('message',{...progress,mode:'shutdown',step:2})
  assert.equal(screens[3].state.step,2)
  server.emit('message',{type:'shutdown-error',message:'Client did not confirm saving'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(failures,1);assert.equal(closed,false);assert.equal(closingWindow.destroyed,true)
  server.emit('message',{...progress,mode:'shutdown',step:1})
  assert.equal(closingWindow.destroyed,undefined,'CLI shutdown also protects the live editor with a modal')
  assert.equal(shutdowns,1,'Do not send the shutdown request back to the supervisor')
  server.emit('message',{type:'shutdown-error',message:'Retry the save'})
  await new Promise(resolve=>setImmediate(resolve))
  app.quit() // Retry after returning to the workspace.
  assert.equal(shutdowns,2);assert.equal(closed,false)
  server.exitCode=0; server.emit('exit',0)
  assert.equal(closed,true); assert.equal(prompts,2)
})

test('every window, pop-ups too, keeps other sites in the browser; only the app gets the clipboard', async () => {
  const app = new EventEmitter(), server = new EventEmitter(), opened = []
  let request, check, chooseFolder
  app.setPath = () => {}; app.requestSingleInstanceLock = () => true; app.whenReady = () => Promise.resolve(); app.quit = () => {}
  server.exitCode = null; server.stdout = new EventEmitter(); server.stderr = new EventEmitter()
  load({app, BrowserWindow:class extends EventEmitter {
    constructor(){super();this.webContents=new EventEmitter()}
    loadURL(){}
    loadFile(){return Promise.resolve()}
  }, Menu:{setApplicationMenu(){},buildFromTemplate(){}}, shell:{openExternal:url=>opened.push(url)},
  ipcMain:{handle:(name,handler)=>{assert.equal(name,'choose-folder');chooseFolder=handler}},
  dialog:{showOpenDialog:async()=>({canceled:false,filePaths:['/home/me/paper']})},
  session:{defaultSession:{setPermissionRequestHandler:handler=>{request=handler},setPermissionCheckHandler:handler=>{check=handler}}}}, server)
  await new Promise(resolve=>setImmediate(resolve))
  server.emit('message',{type:'ready',url:'http://localhost:8785/project'})
  // a pop-up the app opened (PDF in a separate tab)
  const popup = new EventEmitter(); popup.setWindowOpenHandler = handler => {popup.open = handler}
  app.emit('web-contents-created', {}, popup)
  assert.equal(popup.open({url:'http://localhost:8785/project/1/detacher'}).action, 'allow')
  assert.equal(popup.open({url:'https://example.org/'}).action, 'deny')
  const away = {prevented:false, preventDefault(){this.prevented=true}}
  popup.emit('will-navigate', away, 'https://example.org/login')
  assert(away.prevented); assert.deepEqual(opened, ['https://example.org/','https://example.org/login'])
  const granted = (permission, url) => {let answer; request(null, permission, value => {answer = value}, {requestingUrl:url}); return answer}
  assert.equal(granted('clipboard-sanitized-write','http://localhost:8785/project/1'), true)
  assert.equal(granted('fullscreen','http://localhost:8785/project/1'), true)
  assert.equal(granted('media','http://localhost:8785/project/1'), false)
  assert.equal(granted('clipboard-read','https://example.org/'), false)
  assert.equal(check(null,'geolocation','http://localhost:8785'), false)
  assert.equal(check(null,'clipboard-read','http://localhost:8785'), true)
  // the folder chooser (New project > Open folder) answers the app's own pages only
  assert.equal(await chooseFolder({senderFrame:{url:'http://localhost:8785/project'}}), '/home/me/paper')
  assert.equal(await chooseFolder({senderFrame:{url:'https://example.org/'}}), null)
})

test('startup screen renders real completed stages and treats status as text', () => {
  const html=fs.readFileSync(new URL('../config/startup.html',import.meta.url),'utf8')
  const elements=Object.fromEntries(['title','detail','step','progress','activity','stages'].map(id=>[id,{setAttribute(name,value){this[name]=value}}]))
  const stages=Array.from({length:5},()=>({classList:{toggle(){}},setAttribute(name,value){this[name]=value},removeAttribute(name){delete this[name]}}))
  const location={hash:''}; let update
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{
    location,document:{getElementById:id=>elements[id],querySelectorAll:()=>stages},
    addEventListener(event,callback){assert.equal(event,'hashchange');update=callback}
  })
  for(let step=1;step<=5;step++){
    location.hash='#'+encodeURIComponent(JSON.stringify({step,title:'Starting <editor>',detail:'Local tools'}));update()
    assert.equal(elements.progress.value,step-1)
    assert.equal(elements.step.textContent,`Step ${step} of 5`)
    assert.equal(elements.title.textContent,'Starting <editor>')
    assert.equal(stages.filter(s=>s['aria-current']==='step').length,1)
    assert.equal(stages[step-1]['aria-current'],'step')
  }
  for(const bad of ['%broken',JSON.stringify({step:99,title:'bad',detail:'bad'}),'null']){
    location.hash='#'+bad;update();assert.equal(elements.progress.value,4)
  }
  location.hash='#'+encodeURIComponent(JSON.stringify({mode:'shutdown',step:2,title:'Stopping the editor',detail:'Waiting for connections'}));update()
  assert.equal(elements.progress.max,3);assert.equal(elements.progress.value,1)
  assert.equal(elements.step.textContent,'Step 2 of 3')
  assert.equal(elements.activity.textContent,'Closing safely')
  assert.equal(stages.filter(s=>!s.hidden).length,3)
})
