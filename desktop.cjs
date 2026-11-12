const { app, BrowserWindow, Menu, shell, dialog, session, ipcMain } = require('electron')
const { fork } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
// Linux: XDG's data folder (~/.local/share), as in start.mjs, which is told the folder below.
const profile = process.env.OVERLEAF_DESKTOP_PROFILE || (!app.isPackaged ? path.join(__dirname,'.dev-profile') : process.platform==='win32' ? path.join(process.env.LOCALAPPDATA,'LocalOverleafDesktop') : path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'),'.local/share'),'LocalOverleafDesktop'))
process.env.OVERLEAF_DESKTOP_PROFILE = profile
app.setPath('userData',path.join(profile,'electron'))
fs.mkdirSync(path.join(profile,'logs'),{recursive:true})
const log = message => fs.appendFileSync(path.join(profile,'logs/desktop.log'),new Date().toISOString()+' '+message+'\n')
let server, window, closingWindow, showProgress, root, quitting = false
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => { if (window) { window.show(); window.focus() } })
// Every window, pop-ups too (PDF in a separate tab): the app's pages stay in the app, other sites
// open in the browser, and only the app's pages get the clipboard and full screen (the editor's).
let origin // the app's address, once its services are ready
const own = url => { try { return new URL(url).origin === origin } catch { return false } }
const granted = (permission, url) => ['clipboard-read','clipboard-sanitized-write','fullscreen'].includes(permission) && own(url)
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({url}) => {
    if (own(url)) return {action:'allow'}
    if (/^https?:/.test(url)) shell.openExternal(url)
    return {action:'deny'}
  })
  contents.on('will-navigate',(event,url)=>{ if(!own(url)){ event.preventDefault(); if(/^https?:/.test(url)) shell.openExternal(url) } })
})
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => callback(granted(permission, details.requestingUrl)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => granted(permission, requestingOrigin))
  root = app.isPackaged ? path.join(process.resourcesPath,'server') : __dirname
  // New projects' folders (start.mjs): the system's Documents folder, wherever it is.
  if (app.isPackaged) process.env.OVERLEAF_DESKTOP_PROJECTS ||= path.join(app.getPath('documents'),'Local Overleaf')
  // New project ▸ Open folder: the system's folder chooser, for the app's own pages only.
  ipcMain.handle('choose-folder', async event => {
    if (!own(event.senderFrame.url)) return null
    const chosen = await dialog.showOpenDialog(window, {properties:['openDirectory']})
    return chosen.canceled ? null : chosen.filePaths[0]
  })
  const config = require(path.join(root,'config/runtime.json')), runtime = {...config,...config[process.platform]}
  Menu.setApplicationMenu(null)
  // The editor has its own menu bar; Alt shows this one (browser, logs), and its shortcuts work while hidden.
  window = new BrowserWindow({width:1450,height:980,title:'Local Overleaf Desktop',backgroundColor:'#f4f5f6',autoHideMenuBar:true,icon:path.join(root,process.platform==='win32'?'config/app.ico':'config/app.png'),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,preload:path.join(__dirname,'desktop-preload.cjs')}})
  window.on('close', event => {
    if (!server || server.exitCode !== null) return
    event.preventDefault()
    if (quitting) return
    const answer = dialog.showMessageBoxSync(window, {
      type:'question', title:'Quit Local Overleaf Desktop',
      message:'Are you sure you want to quit?',
      buttons:['Yes','No'], defaultId:1, cancelId:1, noLink:true
    })
    if (answer === 0) app.quit()
  })
  window.webContents.on('did-finish-load',()=>log('Loaded '+window.webContents.getURL()))
  window.webContents.on('did-fail-load',(_event,code,description,url)=>log(`Load failed ${code}: ${description}: ${url}`))
  window.webContents.on('render-process-gone',(_event,details)=>log('Renderer stopped: '+JSON.stringify(details)))
  // Fragment updates keep the splash sandboxed, with no preload or renderer IPC.
  showProgress = message => (closingWindow || window).loadFile(path.join(root,'config/startup.html'),{hash:JSON.stringify(message)}).catch(error=>{if(error.code!=='ERR_ABORTED')log('Status screen: '+error.message)})
  showProgress({step:1,title:'Preparing your workspace',detail:'Checking your local environment.'})
  server = fork(path.join(root,'scripts/start.mjs'), app.isPackaged ? [] : ['--dev',...(process.argv.includes('--watch')?['--watch']:[])], {
    execPath:path.join(root,'runtime',runtime.node), windowsHide:true, stdio:['ignore','pipe','pipe','ipc']
  })
  let diagnostic = ''
  for (const stream of [server.stdout,server.stderr]) stream.on('data', data => { diagnostic=(diagnostic+data).slice(-12000); log(data.toString().trim()) })
  server.on('message', message => {
    if(message.type==='shutdown-error'){
      quitting=false
      closingWindow?.destroy();closingWindow=undefined
      window.show();window.focus()
      dialog.showMessageBox(window,{type:'error',title:'Your workspace is still open',message:'Saving could not be confirmed. Nothing has been force-closed.',detail:message.message,buttons:['Retry','Keep open'],defaultId:1,cancelId:1,noLink:true}).then(({response})=>{if(response===0)app.quit()})
      return
    }
    if (message.type === 'progress') {
      if(message.mode==='shutdown'&&!quitting)showClosing()
      if(!quitting || message.mode==='shutdown')showProgress(message)
      return
    }
    if (quitting) return
    if (message.type !== 'ready') return
    origin = new URL(message.url).origin
    window.loadURL(message.url)
    Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Application',submenu:[{label:'Open in Chrome/browser',click:()=>shell.openExternal(message.url)},{label:'Open logs',click:()=>shell.openPath(message.logs)},{type:'separator'},{role:'quit'}]},{label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},{label:'View',submenu:[{role:'reload'},{role:'toggleDevTools'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'}]}]))
  })
  server.on('exit',(code)=>{if(code)dialog.showErrorBox('Overleaf stopped',diagnostic || `Backend exited with code ${code}`);app.quit()})
}).catch(error=>{dialog.showErrorBox('Unable to start Overleaf',error.stack);app.quit()})
app.on('window-all-closed',()=>app.quit())
function showClosing(){
  quitting=true
  // Keep the editor alive to finish sending changes; the modal prevents new edits.
  // Exactly the status card's size (config/startup.html), so the window is the card.
  closingWindow = new BrowserWindow({parent:window,modal:true,width:480,height:312,frame:false,resizable:false,closable:false,backgroundColor:'#ffffff',webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}})
  closingWindow.setMenu(null)
  closingWindow.on('close',event=>{if(server.exitCode===null)event.preventDefault()})
  showProgress({mode:'shutdown',step:1,title:'Saving your work',detail:'Finishing document and history updates before closing.'})
}
app.on('before-quit',event=>{
  if(quitting || !server || server.exitCode!==null) return
  event.preventDefault();showClosing()
  server.send('shutdown')
})
