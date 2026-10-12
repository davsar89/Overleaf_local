// What the page may ask of Electron: the path on disk of a file the user chose (New project ▸
// Existing folder: is that folder a Git repository?). Nothing else crosses over; the page stays
// sandboxed.
const { contextBridge, webUtils } = require('electron')
contextBridge.exposeInMainWorld('desktop', { pathForFile: file => webUtils.getPathForFile(file) })
