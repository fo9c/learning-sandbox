const { contextBridge, ipcRenderer } = require('electron');
const invoke = (name) => (...args) => ipcRenderer.invoke(`inquiry:${name}`, ...args);
contextBridge.exposeInMainWorld('inquiry', Object.freeze({
  getState: invoke('getState'), openBrowser: invoke('openBrowser'),
  browserAction: invoke('dashboardBrowserAction'),
  checkLogin: invoke('checkLogin'), startTask: invoke('startTask'),
  login: invoke('login'),
  collectCurrentPage: invoke('collectCurrentPage'), openFactorySearch: invoke('openFactorySearch'),
  resolveChatLink: invoke('resolveChatLink'), copyRecordLink: invoke('copyRecordLink'), exportCapture: invoke('exportCapture'),
  pauseTask: invoke('pauseTask'), resumeTask: invoke('resumeTask'), stopTask: invoke('stopTask'),
  saveTemplates: invoke('saveTemplates'), exportRecords: invoke('exportRecords'),
  revealData: invoke('revealData'), openMerchant: invoke('openMerchant'),
  onState(callback) {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('inquiry:state', listener);
    return () => ipcRenderer.removeListener('inquiry:state', listener);
  }
}));
