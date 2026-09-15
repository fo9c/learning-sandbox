const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('browserControls', {
  action: (action, url) => ipcRenderer.invoke('inquiry:browserAction', action, url),
  onLocation(callback) { ipcRenderer.on('inquiry:location', (_event, value) => callback(value)); }
});
