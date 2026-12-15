const { contextBridge, ipcRenderer, webUtils } = require("electron");
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("af", {
  choose: () => invoke("choose"),
  open: (path, typed) => invoke("open", path, typed),
  capture: (scope) => invoke("capture", scope),
  previewZoom: (direction) => invoke("previewZoom", direction),
  previewLocalScripts: () => invoke("previewLocalScripts"),
  pathForFile: (file) => webUtils.getPathForFile(file),
  saveDefaults: () => invoke("saveDefaults"),
  chooseSaveFolder: () => invoke("chooseSaveFolder"),
  opened: (id) => ipcRenderer.send("opened", id),
  save: (project, output, name) => invoke("save", project, output, name),
  dirty: (value) => ipcRenderer.send("dirty", value),
  onPreviewIssue: (fn) => ipcRenderer.on("preview-issue", (_e, message) => fn(message)),
  onCapture: (fn) => ipcRenderer.on("captured", (_e, result) => fn(result)),
  onClosePreview: (fn) => ipcRenderer.on("preview-closed", () => fn()),
});
