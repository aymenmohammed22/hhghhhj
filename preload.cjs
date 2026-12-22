// artifacts/pos-system/src/main/preload.js
var { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  platform: process.platform,
  send: (channel, data) => ipcRenderer.send(channel, data),
  on: (channel, func) => ipcRenderer.on(channel, (event, ...args) => func(...args)),
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  savePdf: (options) => ipcRenderer.invoke("save-pdf", options),
  printHtml: (options) => ipcRenderer.invoke("print-html", options),
  openPath: (filePath) => ipcRenderer.invoke("open-path", filePath),
  showItemInFolder: (filePath) => ipcRenderer.invoke("show-item-in-folder", filePath),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  printSilent: (printerName) => ipcRenderer.invoke("print-silent", printerName),
  openPosWindow: (token) => ipcRenderer.invoke("open-pos-window", { token }),
  openWindow: (options) => ipcRenderer.invoke("open-window", options),
  getLanConfig: () => ipcRenderer.invoke("get-lan-config"),
  saveLanConfig: (cfg) => ipcRenderer.invoke("save-lan-config", cfg),
  setAutoStart: (options) => ipcRenderer.invoke("set-auto-start", options),
  getAutoStart: () => ipcRenderer.invoke("get-auto-start"),
  createDesktopShortcut: (options) => ipcRenderer.invoke("create-desktop-shortcut", options),
  quitMasterServer: () => ipcRenderer.invoke("quit-master-server"),
  showMasterWindow: () => ipcRenderer.invoke("show-master-window")
});
