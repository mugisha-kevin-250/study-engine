const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studyMonitor", {
  platform: process.platform,
  notify: payload => ipcRenderer.invoke("monitor:notify", payload),
  login: credentials => ipcRenderer.invoke("monitor:login", credentials),
  api: request => ipcRenderer.invoke("monitor:api", request),
  screens: () => ipcRenderer.invoke("monitor:screens"),
  selectScreen: id => ipcRenderer.invoke("monitor:select-screen", id),
  upload: payload => ipcRenderer.invoke("monitor:upload", payload),
  activeApp: () => ipcRenderer.invoke("monitor:active-app"),
  logout: () => ipcRenderer.invoke("monitor:logout"),
  openExternal: url => ipcRenderer.invoke("monitor:open-external", url),
  showOverlay: () => ipcRenderer.invoke("monitor:overlay-show"),
  hideOverlay: () => ipcRenderer.invoke("monitor:overlay-hide"),
  requestStopSubmit: () => ipcRenderer.send("monitor:overlay-stop-submit"),
  onStopSubmit: callback => {
    const listener = () => callback();
    ipcRenderer.on("monitor:stop-submit", listener);
    return () => ipcRenderer.removeListener("monitor:stop-submit", listener);
  }
});