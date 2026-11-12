// What the page may ask of Electron: the system's folder chooser (New project ▸ Open folder).
// Nothing else crosses over; the page stays sandboxed.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', { chooseFolder: () => ipcRenderer.invoke('choose-folder') })
