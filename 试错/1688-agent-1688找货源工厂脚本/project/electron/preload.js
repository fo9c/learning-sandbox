const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Tasks
  createTask: (data) => ipcRenderer.invoke('task:create', data),
  listTasks: () => ipcRenderer.invoke('task:list'),
  getTask: (id) => ipcRenderer.invoke('task:detail', id),
  deleteTask: (id) => ipcRenderer.invoke('task:delete', id),
  startTask: (id) => ipcRenderer.invoke('task:start', id),
  cancelTask: () => ipcRenderer.invoke('task:cancel'),
  resumeCaptcha: () => ipcRenderer.invoke('captcha:resume'),

  // Factories
  listFactories: (params) => ipcRenderer.invoke('factory:list', params),
  updateFactory: (id, data) => ipcRenderer.invoke('factory:update', id, data),
  exportFactories: (params) => ipcRenderer.invoke('factory:export', params),

  // Auth
  openLogin: () => ipcRenderer.invoke('auth:login'),
  getAuthStatus: () => ipcRenderer.invoke('auth:status'),
  validateAuth: () => ipcRenderer.invoke('auth:validate'),
  clearAuth: () => ipcRenderer.invoke('auth:clear'),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (data) => ipcRenderer.invoke('settings:update', data),

  // Regions
  listRegions: () => ipcRenderer.invoke('regions:list'),

  // Events
  onTaskProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('task:progress', handler);
    return () => ipcRenderer.removeListener('task:progress', handler);
  },
  onAuthChanged: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('auth:changed', handler);
    return () => ipcRenderer.removeListener('auth:changed', handler);
  },
  onCaptchaRequired: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('captcha:required', handler);
    return () => ipcRenderer.removeListener('captcha:required', handler);
  },
  onCaptchaCleared: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('captcha:cleared', handler);
    return () => ipcRenderer.removeListener('captcha:cleared', handler);
  },
});
