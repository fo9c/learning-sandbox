const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("freeDebate", {
  loadSettings: () => ipcRenderer.invoke("settings:load"),
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),
  chatCompletion: (payload) => ipcRenderer.invoke("llm:chat", payload)
});
