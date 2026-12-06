const { contextBridge, ipcRenderer, webUtils } = require("electron");
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("af", {
  choose: () => invoke("choose"),
  open: (path) => invoke("open", path),
  capture: () => invoke("capture"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  save: (project, output) => invoke("save", project, output),
  dirty: (value) => ipcRenderer.send("dirty", value),
  onCapture: (fn) => ipcRenderer.on("captured", (_e, result) => fn(result)),
  onClosePreview: (fn) => ipcRenderer.on("preview-closed", () => fn()),
});
