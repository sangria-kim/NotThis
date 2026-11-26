const { contextBridge, ipcRenderer, webUtils } = require("electron");
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("af", {
  choose: (mode) => invoke("choose", mode),
  open: (path) => invoke("open", path),
  capture: () => invoke("capture"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  save: (project) => invoke("save", project),
  exportPNG: (png, width, height, label) =>
    invoke("export", png, width, height, label),
  copy: (text) => invoke("copy", text),
  dirty: (value) => ipcRenderer.send("dirty", value),
  onCapture: (fn) => ipcRenderer.on("captured", (_e, result) => fn(result)),
  onClosePreview: (fn) => ipcRenderer.on("preview-closed", () => fn()),
});
