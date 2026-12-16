const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studyMonitor", {
  platform: process.platform,
  login: credentials => ipcRenderer.invoke("monitor:login", credentials),
  api: request => ipcRenderer.invoke("monitor:api", request),
  screens: () => ipcRenderer.invoke("monitor:screens"),
  selectScreen: id => ipcRenderer.invoke("monitor:select-screen", id),
  upload: payload => ipcRenderer.invoke("monitor:upload", payload),
  activeApp: () => ipcRenderer.invoke("monitor:active-app"),
  logout: () => ipcRenderer.invoke("monitor:logout"),
  openExternal: url => ipcRenderer.invoke("monitor:open-external", url)
});